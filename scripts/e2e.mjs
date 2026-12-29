// End-to-end check against a deployed stack. Usage: node scripts/e2e.mjs (reads web/.env.production)
// Needs a confirmed Cognito user: E2E_EMAIL and E2E_PASSWORD.
import { readFileSync } from "node:fs";
import WebSocket from "ws";

const cfg = Object.fromEntries(readFileSync("web/.env.production", "utf8").trim().split("\n").map((l) => l.split("=")));
const { E2E_EMAIL: email, E2E_PASSWORD: password } = process.env;
const step = (s) => console.log(`- ${s}`);

const auth = await fetch(`https://cognito-idp.${cfg.VITE_REGION}.amazonaws.com/`, {
  method: "POST",
  headers: { "Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth" },
  body: JSON.stringify({ ClientId: cfg.VITE_USER_POOL_CLIENT_ID, AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: { USERNAME: email, PASSWORD: password } }),
}).then((r) => r.json());
const token = auth.AuthenticationResult?.IdToken;
if (!token) throw new Error(`sign-in failed: ${JSON.stringify(auth)}`);
step("signed in with Cognito");

const noAuth = await fetch(`${cfg.VITE_API_URL}/jobs`);
step(`GET /jobs without token -> ${noAuth.status} (expect 401)`);

const messages = [];
const ws = new WebSocket(`${cfg.VITE_WS_URL}?token=${encodeURIComponent(token)}`);
await new Promise((ok, fail) => { ws.on("open", ok); ws.on("error", fail); });
ws.on("message", (m) => messages.push(JSON.parse(m.toString())));
step("WebSocket connected");

const content = "hello from the end to end test with nine words";
const create = await fetch(`${cfg.VITE_API_URL}/jobs`, {
  method: "POST",
  headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  body: JSON.stringify({ fileName: "e2e.txt", contentType: "text/plain", size: Buffer.byteLength(content) }),
});
const { jobId, uploadUrl } = await create.json();
step(`POST /jobs -> ${create.status}, job ${jobId}`);

const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": "text/plain" }, body: content });
step(`PUT to S3 pre-signed URL -> ${put.status}`);

const started = Date.now();
while (!messages.some((m) => m.jobId === jobId && m.status === "COMPLETED") && Date.now() - started < 30000) await new Promise((r) => setTimeout(r, 250));
step(`WebSocket messages: ${messages.filter((m) => m.jobId === jobId).map((m) => m.status).join(" -> ") || "none"} (${Date.now() - started} ms after upload)`);
ws.close();

const jobs = await fetch(`${cfg.VITE_API_URL}/jobs`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json());
const job = jobs.jobs.find((j) => j.jobId === jobId);
step(`GET /jobs -> status ${job?.status}, wordCount ${job?.result?.wordCount}, sha256 ${job?.result?.sha256?.slice(0, 12)}`);
if (job?.status !== "COMPLETED" || job.result.wordCount !== 10) { console.log("E2E FAILED"); process.exit(1); }
console.log("E2E PASSED");
