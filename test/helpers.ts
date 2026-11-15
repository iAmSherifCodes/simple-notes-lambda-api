import type { APIGatewayProxyEventV2 } from "aws-lambda";

export const event = (overrides: Partial<APIGatewayProxyEventV2> = {}): APIGatewayProxyEventV2 =>
  ({
    version: "2.0",
    routeKey: "$default",
    rawPath: "/notes",
    rawQueryString: "",
    headers: {},
    isBase64Encoded: false,
    requestContext: {} as APIGatewayProxyEventV2["requestContext"],
    ...overrides,
  }) as APIGatewayProxyEventV2;
