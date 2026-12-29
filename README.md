# Serverless Document Pipeline on AWS

A full-stack, event-driven app: users sign in, upload a document, and watch its processing status update live in the browser.

**Live demo:** https://samir851hitit2020-collab.github.io/aws-doc-pipeline/

**Stack:** React + TypeScript (Vite) · AWS Lambda (Node.js 22, TypeScript) · API Gateway (HTTP + WebSocket) · Amazon S3 · Amazon SQS + DLQ · Amazon DynamoDB · Amazon Cognito · CloudFront · CloudWatch · SNS · AWS SAM / CloudFormation · GitHub Actions

## Architecture

```mermaid
flowchart LR
  U[Browser - React] -->|sign up / sign in| C[Cognito User Pool]
  U -->|HTTPS| CF[CloudFront] --> WB[(S3 web bucket, private via OAC)]
  U -->|POST /jobs, GET /jobs<br/>JWT authorizer| API[API Gateway HTTP API]
  API --> L1[Lambda createJob] --> J[(DynamoDB Jobs)]
  L1 -->|pre-signed PUT URL| U
  U -->|PUT file| UB[(S3 uploads bucket)]
  UB -->|ObjectCreated| Q[SQS queue] -->|batch, partial failures| L2[Lambda processDocument]
  Q -->|after 3 failures| DLQ[SQS DLQ] --> AL[CloudWatch alarm -> SNS email]
  L2 --> J
  L2 -->|PostToConnection| WS[API Gateway WebSocket]
  WS -->|status update| U
  WS --> L3[Lambda wsConnect / wsDisconnect] --> CT[(DynamoDB Connections, TTL)]
```

## How it works

1. The user signs in with Cognito and gets an ID token (JWT).
2. `POST /jobs` (JWT-protected) validates file type and size, writes a job as `PENDING_UPLOAD` to DynamoDB, and returns a 5-minute pre-signed S3 URL. The file size is part of the signature, so S3 rejects an upload of a different size.
3. The browser uploads directly to S3, so the file never passes through Lambda or API Gateway.
4. S3 sends an `ObjectCreated` event to SQS. The processor Lambda reads batches and computes size, SHA-256 and word count.
5. Status changes use DynamoDB **conditional writes** (`PENDING_UPLOAD -> PROCESSING -> COMPLETED/FAILED`), so a duplicate SQS delivery is skipped instead of processed twice.
6. Failures are reported with **partial batch responses**, so only failed messages are retried. After 3 attempts a message moves to the **DLQ**, and a CloudWatch alarm emails the owner.
7. The processor pushes each status change to the user's open WebSocket connections. Stale connections (HTTP 410) are deleted, and a DynamoDB TTL cleans up the rest.

## Design decisions

| Decision | Why |
|---|---|
| Pre-signed S3 uploads | Avoids API Gateway's 10 MB payload limit and Lambda cost for file transfer |
| SQS between S3 and Lambda | Buffers bursts, gives retries and a DLQ, and `MaximumConcurrency: 2` caps Lambda scaling |
| Conditional writes for status | Makes processing idempotent under SQS at-least-once delivery |
| HTTP API + JWT authorizer | Cheaper and simpler than REST API; auth checked before Lambda runs |
| WebSocket token in query string | Browsers can't set headers on WebSocket connects; token is verified with `aws-jwt-verify` |
| Private S3 + CloudFront OAC | No public bucket; only CloudFront can read the site |
| Least-privilege IAM per function | Each Lambda gets only the table/bucket actions it needs |

## Cost guardrails

Built to stay in the AWS free tier at demo traffic: on-demand DynamoDB, arm64 Lambdas, 7-day log retention, uploads auto-expire after 7 days, API throttling (10 req/s), SQS-limited concurrency, a $1 monthly budget alert, and a one-command teardown. No NAT gateways, load balancers, or databases that bill per hour.

## Run it

Prerequisites: Node.js 22, AWS CLI v2, an AWS profile (default name `cv-project`).

```bash
npm ci && (cd web && npm ci)
npm test                                     # unit tests with mocked AWS SDK
ALERT_EMAIL=you@example.com ./scripts/deploy.sh
E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e.mjs   # end-to-end check against the deployed stack
cd web && npm run dev                        # optional: local frontend against the deployed backend
./scripts/teardown.sh                        # delete everything
```

## Hosting

The frontend is published to GitHub Pages by `.github/workflows/pages.yml`. The template can also host it on private S3 + CloudFront (Origin Access Control) with `ENABLE_CLOUDFRONT=true ./scripts/deploy.sh`; this is off by default because new AWS accounts need AWS Support verification before creating CloudFront distributions.

`web/.env.production` is written by the deploy script and holds only public values (API URLs and the Cognito app client ID), which end up in the browser bundle anyway.

## Verified behaviour

The end-to-end script (`scripts/e2e.mjs`) signs in with Cognito, checks that `/jobs` rejects requests without a token (401), opens the WebSocket, uploads a file through a pre-signed URL and waits for the pushed `PROCESSING -> COMPLETED` updates. On the deployed stack the completed status arrived about 2.5 s after upload.

## Project layout

```
src/handlers/   Lambda entry points (createJob, listJobs, processDocument, wsConnect, wsDisconnect)
src/lib/        AWS clients, S3 key helpers, WebSocket notifier
test/           Vitest unit tests (aws-sdk-client-mock)
template.yaml   AWS SAM / CloudFormation infrastructure
web/            React frontend
scripts/        build, deploy, teardown
```
