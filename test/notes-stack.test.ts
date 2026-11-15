import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { NotesStack } from "../lib/notes-stack";

describe("NotesStack", () => {
  const template = Template.fromStack(new NotesStack(new App(), "TestStack"));

  it("creates an on-demand DynamoDB table keyed by id", () => {
    template.hasResourceProperties("AWS::DynamoDB::Table", {
      KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
      BillingMode: "PAY_PER_REQUEST",
    });
  });

  it("creates three Node.js 22 functions wired to the table", () => {
    template.resourcePropertiesCountIs(
      "AWS::Lambda::Function",
      { Runtime: "nodejs22.x", Environment: { Variables: { TABLE_NAME: Match.anyValue() } } },
      3,
    );
  });

  it("exposes exactly the three routes", () => {
    template.resourceCountIs("AWS::ApiGatewayV2::Route", 3);
    for (const routeKey of ["POST /notes", "GET /notes", "GET /notes/{id}"]) {
      template.hasResourceProperties("AWS::ApiGatewayV2::Route", { RouteKey: routeKey });
    }
  });

  it("grants each function only the DynamoDB action it needs", () => {
    for (const action of ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:Scan"]) {
      template.hasResourceProperties("AWS::IAM::Policy", {
        PolicyDocument: { Statement: [Match.objectLike({ Action: action, Effect: "Allow" })] },
      });
    }
  });
});
