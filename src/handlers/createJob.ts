import { randomUUID } from "node:crypto";
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { ddb, s3, env } from "../lib/clients";
import { json, userIdOf } from "../lib/http";
import { buildKey, safeFileName } from "../lib/keys";

export const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = ["application/pdf", "text/plain", "text/csv", "application/json"];

export const handler = async (event: APIGatewayProxyEventV2WithJWTAuthorizer) => {
  const userId = userIdOf(event);
  if (!userId) return json(401, { message: "Unauthorized" });

  let body: { fileName?: string; contentType?: string; size?: number };
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return json(400, { message: "Invalid JSON" });
  }
  if (!body.fileName || !body.contentType) return json(400, { message: "fileName and contentType are required" });
  if (!ALLOWED_TYPES.includes(body.contentType)) return json(400, { message: `contentType must be one of ${ALLOWED_TYPES.join(", ")}` });
  if (typeof body.size !== "number" || body.size <= 0 || body.size > MAX_BYTES)
    return json(400, { message: "size is required and must be at most 10 MB" });

  const jobId = randomUUID();
  const fileName = safeFileName(body.fileName);
  const key = buildKey(userId, jobId, fileName);

  await ddb.send(
    new PutCommand({
      TableName: env("JOBS_TABLE"),
      Item: { userId, jobId, fileName, status: "PENDING_UPLOAD", createdAt: new Date().toISOString() },
      ConditionExpression: "attribute_not_exists(jobId)",
    }),
  );

  // ContentLength is signed, so S3 rejects an upload of a different size.
  const uploadUrl = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: env("UPLOAD_BUCKET"), Key: key, ContentType: body.contentType, ContentLength: body.size }),
    { expiresIn: 300 },
  );
  return json(201, { jobId, uploadUrl });
};
