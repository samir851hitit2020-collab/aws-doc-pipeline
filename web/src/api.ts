import { config } from "./config";

export type Job = {
  jobId: string;
  fileName: string;
  status: "PENDING_UPLOAD" | "PROCESSING" | "COMPLETED" | "FAILED";
  createdAt: string;
  result?: { sizeBytes: number; sha256: string; wordCount: number };
};

const req = async (token: string, path: string, init: RequestInit = {}) => {
  const res = await fetch(`${config.apiUrl}${path}`, {
    ...init,
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? `HTTP ${res.status}`);
  return data;
};

export const listJobs = async (token: string): Promise<Job[]> => (await req(token, "/jobs")).jobs;

export const uploadFile = async (token: string, file: File): Promise<string> => {
  const contentType = file.type || "text/plain";
  const { jobId, uploadUrl } = await req(token, "/jobs", {
    method: "POST",
    body: JSON.stringify({ fileName: file.name, contentType, size: file.size }),
  });
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": contentType }, body: file });
  if (!put.ok) throw new Error(`Upload failed: HTTP ${put.status}`);
  return jobId;
};
