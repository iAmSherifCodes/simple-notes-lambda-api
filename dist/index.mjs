// lambda/handlers/createNote.ts
import { randomUUID } from "crypto";
import { PutCommand } from "@aws-sdk/lib-dynamodb";

// lambda/lib/db.ts
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
var db = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true }
});
var tableName = () => {
  const name = process.env.TABLE_NAME;
  if (!name) throw new Error("TABLE_NAME environment variable is not set");
  return name;
};

// lambda/lib/http.ts
var json = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body)
});
var error = (statusCode, message) => json(statusCode, { message });
var parseBody = (event) => {
  if (!event.body) return void 0;
  const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  try {
    return JSON.parse(raw);
  } catch {
    return void 0;
  }
};
var withErrorHandling = (fn) => async (event) => {
  try {
    return await fn(event);
  } catch (err) {
    console.error(err);
    return error(500, "Internal server error");
  }
};

// lambda/handlers/createNote.ts
var MAX_TITLE_LENGTH = 200;
var MAX_CONTENT_LENGTH = 1e4;
var validate = (body) => {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return "Request body must be a JSON object";
  }
  const { title, content = "" } = body;
  if (typeof title !== "string" || title.trim() === "") return "'title' is required and must be a non-empty string";
  if (title.length > MAX_TITLE_LENGTH) return `'title' must be at most ${MAX_TITLE_LENGTH} characters`;
  if (typeof content !== "string") return "'content' must be a string";
  if (content.length > MAX_CONTENT_LENGTH) return `'content' must be at most ${MAX_CONTENT_LENGTH} characters`;
  return { title: title.trim(), content };
};
var handler = withErrorHandling(async (event) => {
  const result = validate(parseBody(event));
  if (typeof result === "string") return error(400, result);
  const note = {
    id: randomUUID(),
    title: result.title,
    content: result.content,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  await db.send(
    new PutCommand({
      TableName: tableName(),
      Item: note,
      ConditionExpression: "attribute_not_exists(id)"
    })
  );
  return {
    ...json(201, note),
    headers: { "content-type": "application/json", location: `/notes/${note.id}` }
  };
});
export {
  MAX_CONTENT_LENGTH,
  MAX_TITLE_LENGTH,
  handler
};
