import { describe, it, expect, beforeEach } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { DynamoDBDocumentClient, UpdateCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { handler, analyze } from "../src/handlers/processDocument";

const ddbMock = mockClient(DynamoDBDocumentClient);
const s3Mock = mockClient(S3Client);

const sqsEvent = (key: string, id = "m1") =>
  ({ Records: [{ messageId: id, body: JSON.stringify({ Records: [{ s3: { bucket: { name: "uploads" }, object: { key } } }] }) }] }) as any;
const body = (text: string) => ({ Body: { transformToByteArray: async () => new TextEncoder().encode(text) } }) as any;
const statuses = () => ddbMock.commandCalls(UpdateCommand).map((c) => c.args[0].input.ExpressionAttributeValues![":to"]);

describe("processDocument", () => {
  beforeEach(() => {
    ddbMock.reset();
    s3Mock.reset();
    ddbMock.on(QueryCommand).resolves({ Items: [] });
  });

  it("analyzes content", () => {
    const r = analyze(Buffer.from("hello  world\nagain"));
    expect(r.wordCount).toBe(3);
    expect(r.sizeBytes).toBe(18);
    expect(r.sha256).toHaveLength(64);
  });

  it("moves a job PROCESSING -> COMPLETED", async () => {
    ddbMock.on(UpdateCommand).resolves({});
    s3Mock.on(GetObjectCommand).resolves(body("one two three"));
    const res = await handler(sqsEvent("uploads/u1/j1/a.txt"));
    expect(res.batchItemFailures).toEqual([]);
    expect(statuses()).toEqual(["PROCESSING", "COMPLETED"]);
    const done = ddbMock.commandCalls(UpdateCommand)[1].args[0].input;
    expect(Object.values(done.ExpressionAttributeValues!)).toContainEqual(expect.objectContaining({ wordCount: 3 }));
  });

  it("skips duplicate deliveries without failing the message", async () => {
    ddbMock.on(UpdateCommand).rejects(new ConditionalCheckFailedException({ message: "x", $metadata: {} }));
    const res = await handler(sqsEvent("uploads/u1/j1/a.txt"));
    expect(res.batchItemFailures).toEqual([]);
    expect(s3Mock.commandCalls(GetObjectCommand)).toHaveLength(0);
  });

  it("marks FAILED and reports the message for retry when S3 read fails", async () => {
    ddbMock.on(UpdateCommand).resolves({});
    s3Mock.on(GetObjectCommand).rejects(new Error("boom"));
    const res = await handler(sqsEvent("uploads/u1/j1/a.txt", "m42"));
    expect(res.batchItemFailures).toEqual([{ itemIdentifier: "m42" }]);
    expect(statuses()).toEqual(["PROCESSING", "FAILED"]);
  });

  it("ignores keys outside uploads/", async () => {
    const res = await handler(sqsEvent("other/a.txt"));
    expect(res.batchItemFailures).toEqual([]);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});
