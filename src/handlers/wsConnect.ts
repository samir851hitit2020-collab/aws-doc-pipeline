import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { ddb, env } from "../lib/clients";

// Browsers can't set headers on WebSocket connects, so the Cognito ID token comes as ?token=...
let verifier: { verify: (t: string) => Promise<{ sub: string }> } | undefined;
const getVerifier = () =>
  (verifier ??= CognitoJwtVerifier.create({
    userPoolId: env("USER_POOL_ID"),
    tokenUse: "id",
    clientId: env("USER_POOL_CLIENT_ID"),
  }) as any);

export const handler = async (event: any) => {
  const token = event.queryStringParameters?.token;
  if (!token) return { statusCode: 401, body: "Unauthorized" };
  let sub: string;
  try {
    sub = (await getVerifier()!.verify(token)).sub;
  } catch {
    return { statusCode: 401, body: "Unauthorized" };
  }
  const ttl = Math.floor(Date.now() / 1000) + 2 * 60 * 60; // DynamoDB TTL cleans stale rows
  await ddb.send(
    new PutCommand({
      TableName: env("CONNECTIONS_TABLE"),
      Item: { userId: sub, connectionId: event.requestContext.connectionId, ttl },
    }),
  );
  return { statusCode: 200, body: "Connected" };
};
