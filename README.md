# Simple Notes API

A small serverless notes API on AWS, defined with **AWS CDK** (TypeScript).

```
Client ──► API Gateway (HTTP API) ──► Lambda (Node.js 22) ──► DynamoDB
```

## Endpoints

| Method | Path          | Lambda          | Description                    |
| ------ | ------------- | --------------- | ------------------------------ |
| POST   | `/notes`      | `createNote`    | Create a note                  |
| GET    | `/notes/{id}` | `getNote`       | Get a single note by id        |
| GET    | `/notes`      | `listNotes`     | List all notes (paginated)     |

### POST /notes

```json
{ "title": "Groceries", "content": "Milk, eggs" }
```

- `title`: required, non-empty string, at most 200 characters.
- `content`: optional string, at most 10,000 characters (defaults to `""`).

Response `201 Created` (with a `Location: /notes/{id}` header):

```json
{ "id": "6f1c…", "title": "Groceries", "content": "Milk, eggs", "createdAt": "2026-11-15T12:00:00.000Z" }
```

### GET /notes/{id}

`200` with the note, or `404 {"message": "Note not found"}`.

### GET /notes

Query parameters: `limit` (1–100, default 50) and `nextToken`.

```json
{ "items": [ { "id": "…", "title": "…", "content": "…", "createdAt": "…" } ], "nextToken": "eyJpZCI6Ij…" }
```

When `nextToken` is not `null`, pass it back as `?nextToken=…` to get the next page.

Errors always look like `{ "message": "..." }`: `400` for invalid input and `500` for unexpected failures.

## Project layout

```
bin/app.ts              CDK app entry point
lib/notes-stack.ts      Stack: DynamoDB table, 3 Lambdas, HTTP API + routes
lambda/handlers/        One handler per endpoint
lambda/lib/             Shared DynamoDB client and HTTP helpers
test/                   Jest tests (handlers with mocked DynamoDB + stack assertions)
```

## Getting started

Prerequisites: Node.js 22+, AWS credentials configured (`aws configure` or SSO).

```bash
npm install
npm test            # unit + infrastructure tests
npx cdk bootstrap   # once per account/region
npm run deploy      # prints ApiUrl when done
```

Try it:

```bash
API=https://xxxx.execute-api.us-east-1.amazonaws.com

curl -s -X POST "$API/notes" -H 'content-type: application/json' \
  -d '{"title":"Hello","content":"My first note"}'

curl -s "$API/notes"
curl -s "$API/notes/<id>"
```

Remove the stack with `npm run destroy`. The DynamoDB table uses `RemovalPolicy.RETAIN`, so it (and your data)
is kept. Delete it manually, or change the policy to `DESTROY` in `lib/notes-stack.ts` for throwaway environments.

## Design notes

- **HTTP API** (API Gateway v2): cheaper and lower-latency than REST APIs, and enough for this use case.
- **One function per endpoint** with least-privilege IAM: `PutItem`, `GetItem`, or `Scan` only.
- **DynamoDB on-demand** with `id` (UUID) as the partition key.
- **Listing uses `Scan`** with pagination. That is fine for a simple app, but at large scale you would add a
  GSI (for example on `createdAt`) or partition notes by user and `Query` instead.
- The AWS SDK v3 is provided by the Lambda runtime and excluded from the bundle (esbuild via `NodejsFunction`).
- The API has **no authentication**. Add a JWT/Cognito authorizer to the HTTP API before using it for real data.
