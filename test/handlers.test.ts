import { mockClient } from "aws-sdk-client-mock";
import { DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { handler as createNote } from "../lambda/handlers/createNote";
import { handler as getNote } from "../lambda/handlers/getNote";
import { handler as listNotes } from "../lambda/handlers/listNotes";
import { event } from "./helpers";

const ddb = mockClient(DynamoDBDocumentClient);
const body = (res: { body?: string }) => JSON.parse(res.body ?? "null");

beforeEach(() => {
  ddb.reset();
  process.env.TABLE_NAME = "notes-test";
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("POST /notes", () => {
  it("creates a note", async () => {
    ddb.on(PutCommand).resolves({});
    const res = await createNote(event({ body: JSON.stringify({ title: "  Hello ", content: "World" }) }));

    expect(res.statusCode).toBe(201);
    const note = body(res);
    expect(note).toMatchObject({ title: "Hello", content: "World" });
    expect(note.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers?.location).toBe(`/notes/${note.id}`);

    const put = ddb.commandCalls(PutCommand)[0].args[0].input;
    expect(put.TableName).toBe("notes-test");
    expect(put.Item).toEqual(note);
  });

  it("accepts a base64-encoded body and defaults content to empty", async () => {
    ddb.on(PutCommand).resolves({});
    const res = await createNote(
      event({ body: Buffer.from(JSON.stringify({ title: "T" })).toString("base64"), isBase64Encoded: true }),
    );
    expect(res.statusCode).toBe(201);
    expect(body(res).content).toBe("");
  });

  it.each([
    ["missing body", undefined],
    ["invalid JSON", "{nope"],
    ["array body", "[]"],
    ["missing title", JSON.stringify({ content: "x" })],
    ["blank title", JSON.stringify({ title: "   " })],
    ["non-string content", JSON.stringify({ title: "t", content: 5 })],
    ["title too long", JSON.stringify({ title: "a".repeat(201) })],
    ["content too long", JSON.stringify({ title: "t", content: "a".repeat(10_001) })],
  ])("rejects %s with 400", async (_name, payload) => {
    const res = await createNote(event({ body: payload }));
    expect(res.statusCode).toBe(400);
    expect(ddb.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("returns 500 when DynamoDB fails", async () => {
    ddb.on(PutCommand).rejects(new Error("boom"));
    const res = await createNote(event({ body: JSON.stringify({ title: "t" }) }));
    expect(res.statusCode).toBe(500);
    expect(body(res)).toEqual({ message: "Internal server error" });
  });
});

describe("GET /notes/{id}", () => {
  it("returns the note", async () => {
    const note = { id: "abc", title: "t", content: "c", createdAt: "2026-01-01T00:00:00.000Z" };
    ddb.on(GetCommand, { TableName: "notes-test", Key: { id: "abc" } }).resolves({ Item: note });
    const res = await getNote(event({ pathParameters: { id: "abc" } }));
    expect(res.statusCode).toBe(200);
    expect(body(res)).toEqual(note);
  });

  it("returns 404 when missing", async () => {
    ddb.on(GetCommand).resolves({});
    const res = await getNote(event({ pathParameters: { id: "nope" } }));
    expect(res.statusCode).toBe(404);
  });

  it("returns 400 without an id", async () => {
    const res = await getNote(event());
    expect(res.statusCode).toBe(400);
  });
});

describe("GET /notes", () => {
  it("returns a page of notes with a nextToken", async () => {
    ddb.on(ScanCommand).resolves({ Items: [{ id: "1" }, { id: "2" }], LastEvaluatedKey: { id: "2" } });
    const res = await listNotes(event({ queryStringParameters: { limit: "2" } }));

    expect(res.statusCode).toBe(200);
    const page = body(res);
    expect(page.items).toHaveLength(2);
    expect(page.nextToken).toEqual(expect.any(String));
    expect(ddb.commandCalls(ScanCommand)[0].args[0].input).toMatchObject({ Limit: 2, ExclusiveStartKey: undefined });

    // Feeding the token back resumes the scan from the last key.
    ddb.reset();
    ddb.on(ScanCommand).resolves({ Items: [{ id: "3" }] });
    const next = await listNotes(event({ queryStringParameters: { nextToken: page.nextToken } }));
    expect(body(next)).toEqual({ items: [{ id: "3" }], nextToken: null });
    expect(ddb.commandCalls(ScanCommand)[0].args[0].input).toMatchObject({ Limit: 50, ExclusiveStartKey: { id: "2" } });
  });

  it("returns an empty list when there are no notes", async () => {
    ddb.on(ScanCommand).resolves({});
    const res = await listNotes(event());
    expect(body(res)).toEqual({ items: [], nextToken: null });
  });

  it.each(["0", "101", "abc", "1.5"])("rejects limit=%s", async (limit) => {
    const res = await listNotes(event({ queryStringParameters: { limit } }));
    expect(res.statusCode).toBe(400);
  });

  it("rejects a malformed nextToken", async () => {
    const res = await listNotes(event({ queryStringParameters: { nextToken: "garbage" } }));
    expect(res.statusCode).toBe(400);
  });
});
