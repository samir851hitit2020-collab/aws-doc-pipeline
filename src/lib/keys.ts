// S3 key layout: uploads/{userId}/{jobId}/{fileName}
export const buildKey = (userId: string, jobId: string, fileName: string) =>
  `uploads/${userId}/${jobId}/${fileName}`;

// S3 event keys are URL-encoded with '+' for spaces.
export const parseKey = (key: string): { userId: string; jobId: string; fileName: string } | null => {
  const m = /^uploads\/([^/]+)\/([^/]+)\/(.+)$/.exec(decodeURIComponent(key.replace(/\+/g, " ")));
  return m ? { userId: m[1], jobId: m[2], fileName: m[3] } : null;
};

export const safeFileName = (name: string) => name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 100);
