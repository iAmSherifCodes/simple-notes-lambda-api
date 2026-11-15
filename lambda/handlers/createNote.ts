import { randomUUID } from "crypto";
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { db, Note, tableName } from "../lib/db";
import { error, json, parseBody, withErrorHandling } from "../lib/http";

export const MAX_TITLE_LENGTH = 200;
export const MAX_CONTENT_LENGTH = 10_000;

const validate = (body: unknown): { title: string; content: string } | string => {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return "Request body must be a JSON object";
  }
  const { title, content = "" } = body as Record<string, unknown>;
  if (typeof title !== "string" || title.trim() === "") return "'title' is required and must be a non-empty string";
  if (title.length > MAX_TITLE_LENGTH) return `'title' must be at most ${MAX_TITLE_LENGTH} characters`;
  if (typeof content !== "string") return "'content' must be a string";
  if (content.length > MAX_CONTENT_LENGTH) return `'content' must be at most ${MAX_CONTENT_LENGTH} characters`;
  return { title: title.trim(), content };
};

/** POST /notes */
export const handler = withErrorHandling(async (event) => {
  const result = validate(parseBody(event));
  if (typeof result === "string") return error(400, result);

  const note: Note = {
    id: randomUUID(),
    title: result.title,
    content: result.content,
    createdAt: new Date().toISOString(),
  };

  await db.send(
    new PutCommand({
      TableName: tableName(),
      Item: note,
      ConditionExpression: "attribute_not_exists(id)",
    }),
  );

  return {
    ...json(201, note),
    headers: { "content-type": "application/json", location: `/notes/${note.id}` },
  };
});
