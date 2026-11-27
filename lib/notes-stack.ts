import * as path from "path";
import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from "aws-cdk-lib";
import { HttpApi, HttpMethod } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { Architecture, Runtime } from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, NodejsFunctionProps } from "aws-cdk-lib/aws-lambda-nodejs";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { Construct } from "constructs";
import * as iam from 'aws-cdk-lib/aws-iam';

export class NotesStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // --- DynamoDB --------------------------------------------------------
    const table = new Table(this, "NotesTable", {
      partitionKey: { name: "id", type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      // Keep data if the stack is deleted. Switch to DESTROY for throwaway environments.
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // --- Lambda ----------------------------------------------------------
    const common: NodejsFunctionProps = {
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: {
        TABLE_NAME: table.tableName,
        NODE_OPTIONS: "--enable-source-maps",
      },
      bundling: {
        minify: true,
        sourceMap: true,
        // The AWS SDK v3 ships with the Node.js Lambda runtime.
        externalModules: ["@aws-sdk/*"],
      },
    };

    const makeFunction = (id: string, handlerFile: string) =>
      new NodejsFunction(this, id, {
        ...common,
        entry: path.join(__dirname, "..", "lambda", "handlers", `${handlerFile}.ts`),
        logGroup: new LogGroup(this, `${id}Logs`, {
          retention: RetentionDays.TWO_WEEKS,
          removalPolicy: RemovalPolicy.DESTROY,
        }),
      });

    const createNoteFn = makeFunction("CreateNoteFunction", "createNote");
    const getNoteFn = makeFunction("GetNoteFunction", "getNote");
    const listNotesFn = makeFunction("ListNotesFunction", "listNotes");

    // Least privilege: each function gets only what it needs.
    table.grant(createNoteFn, "dynamodb:PutItem");
    table.grant(getNoteFn, "dynamodb:GetItem");
    table.grant(listNotesFn, "dynamodb:Scan");

    // --- API Gateway (HTTP API) -----------------------------------------
    const api = new HttpApi(this, "NotesApi", {
      description: "Simple Notes API",
    });

    api.addRoutes({
      path: "/notes",
      methods: [HttpMethod.POST],
      integration: new HttpLambdaIntegration("CreateNoteIntegration", createNoteFn),
    });
    api.addRoutes({
      path: "/notes",
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration("ListNotesIntegration", listNotesFn),
    });
    api.addRoutes({
      path: "/notes/{id}",
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration("GetNoteIntegration", getNoteFn),
    });

    // Local emulator only (cdk deploy -c local=true): the emulator invokes with a
    // source ARN that doesn't match the route-specific permission CDK generates,
    // so grant a broader wildcard-path permission for GET /notes/{id}.
    if (this.node.tryGetContext("local") === "true") {
      getNoteFn.addPermission("LocalEmulatorInvoke", {
        principal: new iam.ServicePrincipal("apigateway.amazonaws.com"),
        sourceArn: `arn:aws:execute-api:${this.region}:${this.account}:${api.apiId}/*/*/notes/*`,
      });
    }

    new CfnOutput(this, "ApiUrl", { value: api.apiEndpoint });
    new CfnOutput(this, "NotesTableName", { value: table.tableName });
  }
}
