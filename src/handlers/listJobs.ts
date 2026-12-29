import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { ddb, env } from "../lib/clients";
import { json, userIdOf } from "../lib/http";

export const handler = async (event: APIGatewayProxyEventV2WithJWTAuthorizer) => {
  const userId = userIdOf(event);
  if (!userId) return json(401, { message: "Unauthorized" });
  const res = await ddb.send(
    new QueryCommand({
      TableName: env("JOBS_TABLE"),
      KeyConditionExpression: "userId = :u",
      ExpressionAttributeValues: { ":u": userId },
      Limit: 50,
    }),
  );
  return json(200, { jobs: res.Items ?? [] });
};
