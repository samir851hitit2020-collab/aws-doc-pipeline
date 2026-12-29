import { QueryCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from "@aws-sdk/client-apigatewaymanagementapi";
import { ddb, env } from "./clients";

let api: ApiGatewayManagementApiClient | undefined;

// Push a message to every open WebSocket connection of a user. Never throws.
export const notifyUser = async (userId: string, payload: unknown): Promise<void> => {
  try {
    api ??= new ApiGatewayManagementApiClient({ endpoint: env("WS_ENDPOINT") });
    const { Items = [] } = await ddb.send(
      new QueryCommand({
        TableName: env("CONNECTIONS_TABLE"),
        KeyConditionExpression: "userId = :u",
        ExpressionAttributeValues: { ":u": userId },
      }),
    );
    await Promise.all(
      Items.map(async ({ connectionId }) => {
        try {
          await api!.send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: Buffer.from(JSON.stringify(payload)) }));
        } catch (err: any) {
          if (err?.$metadata?.httpStatusCode === 410 || err?.name === "GoneException") {
            await ddb.send(new DeleteCommand({ TableName: env("CONNECTIONS_TABLE"), Key: { userId, connectionId } }));
          } else {
            console.warn("notify failed", connectionId, err?.name);
          }
        }
      }),
    );
  } catch (err: any) {
    // A notification failure must not fail the job.
    console.warn("notifyUser error", err?.name ?? err);
  }
};
