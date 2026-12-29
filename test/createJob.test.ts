import { describe, it, expect, beforeEach } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { handler } from "../src/handlers/createJob";

const ddbMock = mockClient(DynamoDBDocumentClient);
const ev = (body: unknown, sub: string | null = "user-1") =>
  ({
    body: typeof body === "string" ? body : JSON.stringify(body),
    requestContext: sub ? { authorizer: { jwt: { claims: { sub } } } } : {},
  }) as any;

describe("createJob", () => {
  beforeEach(() => ddbMock.reset());

  it("returns 401 without a user", async () => {
    expect((await handler(ev({}, null)) as any).statusCode).toBe(401);
  });
  it("rejects invalid JSON", async () => {
    expect((await handler(ev("{bad")) as any).statusCode).toBe(400);
  });
  it("rejects disallowed content types", async () => {
    const r: any = await handler(ev({ fileName: "a.exe", contentType: "application/x-msdownload", size: 10 }));
    expect(r.statusCode).toBe(400);
  });
  it("rejects files over 10 MB", async () => {
    const r: any = await handler(ev({ fileName: "a.pdf", contentType: "application/pdf", size: 11 * 1024 * 1024 }));
    expect(r.statusCode).toBe(400);
  });
  it("creates a job and returns a pre-signed URL", async () => {
    ddbMock.on(PutCommand).resolves({});
    const r: any = await handler(ev({ fileName: "report.pdf", contentType: "application/pdf", size: 1234 }));
    expect(r.statusCode).toBe(201);
    const body = JSON.parse(r.body);
    expect(body.jobId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.uploadUrl).toContain(`uploads/user-1/${body.jobId}/report.pdf`);
    expect(body.uploadUrl).toContain("X-Amz-Signature");
    const item = ddbMock.commandCalls(PutCommand)[0].args[0].input.Item!;
    expect(item).toMatchObject({ userId: "user-1", status: "PENDING_UPLOAD" });
  });
});
