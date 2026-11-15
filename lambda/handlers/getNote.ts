import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { db, tableName } from "../lib/db";
import { error, json, withErrorHandling } from "../lib/http";

/** GET /notes/{id} */
export const handler = withErrorHandling(async (event) => {
  const id = event.pathParameters?.id;
  if (!id) return error(400, "Note id is required");

  const { Item } = await db.send(new GetCommand({ TableName: tableName(), Key: { id } }));
  if (!Item) return error(404, "Note not found");

  return json(200, Item);
});
