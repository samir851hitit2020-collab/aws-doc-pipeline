import { QueryCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, env } from "../lib/clients";

// The byConnection GSI finds the row for this connectionId.
export const handler = async (event: any) => {
  const connectionId = event.requestContext.connectionId;
  const { Items = [] } = await ddb.send(
    new QueryCommand({
      TableName: env("CONNECTIONS_TABLE"),
      IndexName: "byConnection",
      KeyConditionExpression: "connectionId = :c",
      ExpressionAttributeValues: { ":c": connectionId },
    }),
  );
  await Promise.all(
    Items.map((i) => ddb.send(new DeleteCommand({ TableName: env("CONNECTIONS_TABLE"), Key: { userId: i.userId, connectionId } }))),
  );
  return { statusCode: 200, body: "Disconnected" };
};
