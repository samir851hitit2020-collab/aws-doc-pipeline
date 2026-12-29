import { createHash } from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { SQSEvent, SQSBatchResponse } from "aws-lambda";
import { ddb, s3, env } from "../lib/clients";
import { parseKey } from "../lib/keys";
import { notifyUser } from "../lib/notify";

// Conditional status transition. The condition makes duplicate SQS deliveries harmless.
export const setStatus = async (
  userId: string,
  jobId: string,
  from: string[],
  to: string,
  extra: Record<string, unknown> = {},
) => {
  const names: Record<string, string> = { "#s": "status" };
  const values: Record<string, unknown> = { ":to": to, ":t": new Date().toISOString() };
  const sets = ["#s = :to", "updatedAt = :t"];
  Object.entries(extra).forEach(([k, v], i) => {
    names[`#e${i}`] = k;
    values[`:e${i}`] = v;
    sets.push(`#e${i} = :e${i}`);
  });
  from.forEach((f, i) => (values[`:f${i}`] = f));
  await ddb.send(
    new UpdateCommand({
      TableName: env("JOBS_TABLE"),
      Key: { userId, jobId },
      UpdateExpression: `SET ${sets.join(", ")}`,
      ConditionExpression: `#s IN (${from.map((_, i) => `:f${i}`).join(", ")})`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    }),
  );
};

const isConditionFailure = (e: any) => e?.name === "ConditionalCheckFailedException";

export const analyze = (bytes: Buffer) => ({
  sizeBytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  wordCount: bytes.toString("utf8").split(/\s+/).filter(Boolean).length,
});

export const processRecord = async (bucket: string, key: string) => {
  const parsed = parseKey(key);
  if (!parsed) return; // not an upload key, ignore
  const { userId, jobId } = parsed;

  try {
    await setStatus(userId, jobId, ["PENDING_UPLOAD", "FAILED"], "PROCESSING");
  } catch (e) {
    if (isConditionFailure(e)) return; // duplicate delivery or unknown job
    throw e;
  }
  await notifyUser(userId, { jobId, status: "PROCESSING" });

  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const bytes = Buffer.from(await obj.Body!.transformToByteArray());
    const result = analyze(bytes);
    await setStatus(userId, jobId, ["PROCESSING"], "COMPLETED", { result });
    await notifyUser(userId, { jobId, status: "COMPLETED", result });
  } catch (err) {
    await setStatus(userId, jobId, ["PROCESSING"], "FAILED", { error: String((err as Error).message).slice(0, 200) }).catch(() => {});
    await notifyUser(userId, { jobId, status: "FAILED" });
    throw err; // SQS retries; after maxReceiveCount the message moves to the DLQ
  }
};

// Partial batch response: only failed messages are retried.
export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {
  const batchItemFailures: { itemIdentifier: string }[] = [];
  for (const msg of event.Records) {
    try {
      const body = JSON.parse(msg.body);
      for (const r of body.Records ?? []) {
        await processRecord(r.s3.bucket.name, r.s3.object.key);
      }
    } catch (e) {
      console.error("message failed", msg.messageId, (e as Error).message);
      batchItemFailures.push({ itemIdentifier: msg.messageId });
    }
  }
  return { batchItemFailures };
};
