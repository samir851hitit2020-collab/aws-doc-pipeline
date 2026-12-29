import { describe, it, expect } from "vitest";
import { buildKey, parseKey, safeFileName } from "../src/lib/keys";

describe("keys", () => {
  it("round-trips a key", () => {
    expect(parseKey(buildKey("u1", "j1", "a.pdf"))).toEqual({ userId: "u1", jobId: "j1", fileName: "a.pdf" });
  });
  it("decodes S3 event encoding", () => {
    expect(parseKey("uploads/u1/j1/my+file%281%29.txt")?.fileName).toBe("my file(1).txt");
  });
  it("rejects foreign keys", () => {
    expect(parseKey("other/thing.txt")).toBeNull();
  });
  it("sanitizes file names", () => {
    expect(safeFileName("../../etc/passwd me.pdf")).toBe(".._.._etc_passwd_me.pdf");
  });
});
