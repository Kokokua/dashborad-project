// Starts the dashboard (port 3000) and the mock game (port 3001) together for the 22 Dec demo, on this laptop only (D-35).
// Run `pnpm build` once first; then `pnpm demo`. Ctrl+C stops both.
// `pnpm demo --keep` keeps the data in .data/ between starts; delete that folder to go back to the sample data.
import { spawn } from "node:child_process";

process.env.DEMO_AUTH = "1"; // sign-in without real accounts, for this laptop only
if (process.argv.includes("--keep")) process.env.DB_DIR ??= ".data/db";

const run = (name, cmd) => {
  const p = spawn(cmd, { shell: true, stdio: ["ignore", "pipe", "pipe"] });
  const tag = (chunk) => chunk.toString().split(/\r?\n/).filter(Boolean).forEach((l) => console.log(`[${name}] ${l}`));
  p.stdout.on("data", tag);
  p.stderr.on("data", tag);
  p.on("exit", (code) => console.log(`[${name}] stopped (${code})`));
  return p;
};

const procs = [
  run("dashboard", "pnpm exec next start -H 127.0.0.1 -p 3000"),
  run("game", "pnpm game"),
];
console.log("dashboard http://localhost:3000 · game http://localhost:3001");

// With shell:true, kill() on Windows only stops cmd.exe; taskkill /T takes the whole tree (next, node) with it.
let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  for (const p of procs) {
    if (p.exitCode != null) continue;
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
    else p.kill();
  }
};
process.on("SIGINT", () => { stop(); setTimeout(() => process.exit(0), 500); });
process.on("SIGTERM", () => { stop(); setTimeout(() => process.exit(0), 500); });
process.on("exit", stop);
