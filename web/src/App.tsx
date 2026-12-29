import { useCallback, useEffect, useState } from "react";
import { signIn, signUp, confirmSignUp } from "./auth";
import { listJobs, uploadFile, type Job } from "./api";
import { config } from "./config";

function Login({ onToken }: { onToken: (t: string) => void }) {
  const [mode, setMode] = useState<"in" | "up" | "confirm">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    try {
      if (mode === "up") {
        await signUp(email, password);
        setMode("confirm");
        setMsg("Check your email for a verification code.");
      } else if (mode === "confirm") {
        await confirmSignUp(email, code);
        setMode("in");
        setMsg("Verified. Sign in now.");
      } else {
        onToken(await signIn(email, password));
      }
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  return (
    <form onSubmit={submit} className="card">
      <h2>{mode === "up" ? "Create account" : mode === "confirm" ? "Verify email" : "Sign in"}</h2>
      <input placeholder="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      {mode !== "confirm" && (
        <input placeholder="Password (8+ chars, upper, lower, number)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      )}
      {mode === "confirm" && <input placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} required />}
      <button type="submit">{mode === "up" ? "Sign up" : mode === "confirm" ? "Verify" : "Sign in"}</button>
      {mode !== "confirm" && (
        <button type="button" className="link" onClick={() => setMode(mode === "in" ? "up" : "in")}>
          {mode === "in" ? "No account? Sign up" : "Have an account? Sign in"}
        </button>
      )}
      {msg && <p className="msg">{msg}</p>}
    </form>
  );
}

function Dashboard({ token, onLogout }: { token: string; onLogout: () => void }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [msg, setMsg] = useState("");
  const [live, setLive] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const j = await listJobs(token);
      setJobs(j.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    } catch (err) {
      setMsg((err as Error).message);
    }
  }, [token]);

  useEffect(() => {
    refresh();
    const ws = new WebSocket(`${config.wsUrl}?token=${encodeURIComponent(token)}`);
    ws.onopen = () => setLive(true);
    ws.onclose = () => setLive(false);
    ws.onmessage = (e) => {
      const u = JSON.parse(e.data) as Partial<Job> & { jobId: string };
      setJobs((prev) => prev.map((j) => (j.jobId === u.jobId ? { ...j, ...u } : j)));
    };
    return () => ws.close();
  }, [token, refresh]);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setMsg(`Uploading ${file.name}...`);
    try {
      await uploadFile(token, file);
      setMsg("");
      await refresh();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  return (
    <div className="card wide">
      <div className="row">
        <h2>Documents</h2>
        <span className={live ? "dot on" : "dot"}>{live ? "live" : "offline"}</span>
        <button className="link" onClick={onLogout}>Sign out</button>
      </div>
      <label className="upload">
        Upload a file (PDF, TXT, CSV, JSON, max 10 MB)
        <input type="file" accept=".pdf,.txt,.csv,.json" onChange={onFile} />
      </label>
      {msg && <p className="msg">{msg}</p>}
      <table>
        <thead><tr><th>File</th><th>Status</th><th>Words</th><th>Size</th><th>SHA-256</th></tr></thead>
        <tbody>
          {jobs.map((j) => (
            <tr key={j.jobId}>
              <td>{j.fileName}</td>
              <td><span className={`status ${j.status}`}>{j.status}</span></td>
              <td>{j.result?.wordCount ?? "-"}</td>
              <td>{j.result ? `${(j.result.sizeBytes / 1024).toFixed(1)} KB` : "-"}</td>
              <td className="mono">{j.result?.sha256.slice(0, 12) ?? "-"}</td>
            </tr>
          ))}
          {jobs.length === 0 && <tr><td colSpan={5}>No documents yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem("idToken"));
  const save = (t: string | null) => {
    if (t) sessionStorage.setItem("idToken", t);
    else sessionStorage.removeItem("idToken");
    setToken(t);
  };
  return (
    <main>
      <h1>Serverless Document Pipeline</h1>
      {token ? <Dashboard token={token} onLogout={() => save(null)} /> : <Login onToken={save} />}
    </main>
  );
}
