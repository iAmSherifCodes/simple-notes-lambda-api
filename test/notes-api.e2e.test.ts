/**
 * End-to-end tests for the three Lambda functions, called through the local
 * emulator's API Gateway endpoint.
 *
 *   npm run test:e2e
 *
 * Override the endpoint with NOTES_API_URL (the URL of the /notes resource).
 * The emulator uses a self-signed certificate; the npm script trusts it via
 * NODE_EXTRA_CA_CERTS=~/.aws/emulator/9297/ca.pem.
 */

const NOTES_URL = (
  process.env.NOTES_API_URL ?? "https://127.0.0.1:9297/_aws/execute-api/mp67t4dbd4/notes"
).replace(/\/+$/, "");

interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

interface Page {
  items: Note[];
  nextToken: string | null;
}

const request = async (path = "", init: RequestInit = {}) => {
  const res = await fetch(`${NOTES_URL}${path}`, init);
  const text = await res.text();
  let body: any;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
};

const postNote = (payload: unknown) =>
  request("", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });

/** Walks every page of GET /notes and returns all items. */
const listAll = async (limit = 100): Promise<Note[]> => {
  const all: Note[] = [];
  let token: string | null = null;
  do {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (token) qs.set("nextToken", token);
    const res = await request(`?${qs}`);
    expect(res.status).toBe(200);
    const page = res.body as Page;
    all.push(...page.items);
    token = page.nextToken;
  } while (token);
  return all;
};

const runId = `e2e-${Date.now()}`;

beforeAll(async () => {
  try {
    await fetch(NOTES_URL);
  } catch (err) {
    throw new Error(
      `Cannot reach ${NOTES_URL}. Is the emulator running and the stack deployed? ` +
        `(${(err as Error & { cause?: Error }).cause?.message ?? (err as Error).message})`,
    );
  }
});

describe("CreateNoteFunction — POST /notes", () => {
  it("creates a note and returns 201 with the stored note", async () => {
    const res = await postNote({ title: `  ${runId} create  `, content: "hello" });

    expect(res.status).toBe(201);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.body).toMatchObject({ title: `${runId} create`, content: "hello" });
    expect(res.body.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(new Date(res.body.createdAt).toISOString()).toBe(res.body.createdAt);
    expect(res.headers.get("location")).toBe(`/notes/${res.body.id}`);
  });

  it("defaults content to an empty string", async () => {
    const res = await postNote({ title: `${runId} no-content` });
    expect(res.status).toBe(201);
    expect(res.body.content).toBe("");
  });

  it("gives every note a unique id", async () => {
    const [a, b] = await Promise.all([
      postNote({ title: `${runId} unique-a` }),
      postNote({ title: `${runId} unique-b` }),
    ]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.id).not.toBe(b.body.id);
  });

  it.each([
    ["invalid JSON", "not json", "Request body must be a JSON object"],
    ["a JSON array", [], "Request body must be a JSON object"],
    ["a missing title", { content: "x" }, "'title' is required and must be a non-empty string"],
    ["a blank title", { title: "   " }, "'title' is required and must be a non-empty string"],
    ["a non-string title", { title: 42 }, "'title' is required and must be a non-empty string"],
    ["a title over 200 chars", { title: "a".repeat(201) }, "'title' must be at most 200 characters"],
    ["non-string content", { title: "t", content: 1 }, "'content' must be a string"],
    ["content over 10000 chars", { title: "t", content: "a".repeat(10_001) }, "'content' must be at most 10000 characters"],
  ])("returns 400 for %s", async (_label, payload, message) => {
    const res = await postNote(payload);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message });
  });

  it("returns 400 when the body is missing", async () => {
    const res = await request("", { method: "POST" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Request body must be a JSON object" });
  });

  it("accepts a title and content at the maximum lengths", async () => {
    const res = await postNote({ title: "t".repeat(200), content: "c".repeat(10_000) });
    expect(res.status).toBe(201);
    expect(res.body.title).toHaveLength(200);
    expect(res.body.content).toHaveLength(10_000);
  });
});

describe("GetNoteFunction — GET /notes/{id}", () => {
  let created: Note;

  beforeAll(async () => {
    const res = await postNote({ title: `${runId} get`, content: "fetch me" });
    expect(res.status).toBe(201);
    created = res.body;
  });

  it("returns 200 with the note that was created", async () => {
    const res = await request(`/${created.id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.body).toEqual(created);
  });

  it("returns 404 for an id that does not exist", async () => {
    const res = await request(`/does-not-exist-${runId}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Note not found" });
  });

  it("returns 404 for a well-formed UUID that was never created", async () => {
    const res = await request("/00000000-0000-4000-8000-000000000000");
    expect(res.status).toBe(404);
  });
});

describe("ListNotesFunction — GET /notes", () => {
  const ids: string[] = [];

  beforeAll(async () => {
    for (let i = 0; i < 3; i++) {
      const res = await postNote({ title: `${runId} list ${i}` });
      expect(res.status).toBe(201);
      ids.push(res.body.id);
    }
  });

  it("returns 200 with an items array and a nextToken field", async () => {
    const res = await request();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body).toHaveProperty("nextToken");
  });

  it("includes the notes that were just created", async () => {
    const all = await listAll();
    const found = all.map((n) => n.id);
    for (const id of ids) expect(found).toContain(id);
  });

  it("respects limit and pages through results with nextToken", async () => {
    const first = await request("?limit=1");
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(1);
    expect(typeof first.body.nextToken).toBe("string");

    const second = await request(`?limit=1&nextToken=${encodeURIComponent(first.body.nextToken)}`);
    expect(second.status).toBe(200);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.items[0].id).not.toBe(first.body.items[0].id);

    // Paging one at a time must visit every note exactly once.
    const paged = await listAll(1);
    const ids1 = paged.map((n) => n.id);
    expect(new Set(ids1).size).toBe(ids1.length);
    for (const id of ids) expect(ids1).toContain(id);
  });

  it.each(["0", "101", "abc", "1.5", "-1"])("returns 400 for limit=%s", async (limit) => {
    const res = await request(`?limit=${limit}`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "'limit' must be an integer between 1 and 100" });
  });

  it("returns 400 for an invalid nextToken", async () => {
    const res = await request("?nextToken=not-a-valid-token");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Invalid 'nextToken'" });
  });
});
