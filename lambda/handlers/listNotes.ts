import { ScanCommand } from "@aws-sdk/lib-dynamodb";
import { db, tableName } from "../lib/db";
import { error, json, withErrorHandling } from "../lib/http";

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

const encodeToken = (key: Record<string, unknown>) =>
  Buffer.from(JSON.stringify(key)).toString("base64url");

const decodeToken = (token: string): Record<string, unknown> | undefined => {
  try {
    const key = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    return typeof key === "object" && key !== null && typeof key.id === "string"
      ? { id: key.id }
      : undefined;
  } catch {
    return undefined;
  }
};

/**
 * GET /notes?limit=50&nextToken=...
 * Returns notes one page at a time; pass the returned nextToken to fetch the next page.
 */
export const handler = withErrorHandling(async (event) => {
  const query = event.queryStringParameters ?? {};

  let limit = DEFAULT_LIMIT;
  if (query.limit !== undefined) {
    limit = Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      return error(400, `'limit' must be an integer between 1 and ${MAX_LIMIT}`);
    }
  }

  let startKey: Record<string, unknown> | undefined;
  if (query.nextToken) {
    startKey = decodeToken(query.nextToken);
    if (!startKey) return error(400, "Invalid 'nextToken'");
  }

  const { Items = [], LastEvaluatedKey } = await db.send(
    new ScanCommand({ TableName: tableName(), Limit: limit, ExclusiveStartKey: startKey }),
  );

  return json(200, {
    items: Items,
    nextToken: LastEvaluatedKey ? encodeToken(LastEvaluatedKey) : null,
  });
});
