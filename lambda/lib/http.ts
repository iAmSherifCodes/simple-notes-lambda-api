import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";

export type Handler = (
  event: APIGatewayProxyEventV2,
) => Promise<APIGatewayProxyStructuredResultV2>;

export const json = (statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const error = (statusCode: number, message: string) => json(statusCode, { message });

/** Parses the JSON body of an HTTP API (payload v2) event. Returns undefined when missing or invalid. */
export const parseBody = (event: APIGatewayProxyEventV2): unknown => {
  if (!event.body) return undefined;
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

/** Turns unexpected errors into a 500 response instead of a raw API Gateway failure. */
export const withErrorHandling =
  (fn: Handler): Handler =>
  async (event) => {
    try {
      return await fn(event);
    } catch (err) {
      console.error(err);
      return error(500, "Internal server error");
    }
  };
