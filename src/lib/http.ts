import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyResultV2 } from "aws-lambda";

export const json = (statusCode: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const userIdOf = (e: APIGatewayProxyEventV2WithJWTAuthorizer): string | undefined =>
  e.requestContext?.authorizer?.jwt?.claims?.sub as string | undefined;
