// Starts a throwaway database in Docker, runs a command against it, removes it.
//   npm test                          run every test
//   npm test -- tests/access.test.js  run one file
//   node tests/run.js --exec <cmd>    run any command with TEST_REST_URL set
import { execFileSync, spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const name = `flowdesk-test-${process.pid}`;
const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();

let cleaned = false;
function cleanUp() {
  if (cleaned) return;
  cleaned = true;
  for (const args of [
    ["rm", "-f", `${name}-rest`, `${name}-db`],
    ["network", "rm", name],
  ]) {
    try {
      execFileSync("docker", args, { stdio: "ignore" });
    } catch {
      // Already gone
    }
  }
}

process.on("exit", cleanUp);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(1));
}

async function startDatabase() {
  docker("network", "create", name);
  docker(
    ...["run", "-d", "--name", `${name}-db`, "--network", name],
    ...["--tmpfs", "/var/lib/postgresql/data"],
    ...["-e", "POSTGRES_PASSWORD=test"],
    ...["-v", `${join(here, "db", "schema.sql")}:/docker-entrypoint-initdb.d/schema.sql:ro`],
    ...["postgres:16-alpine", "-c", "fsync=off"],
  );
  docker(
    ...["run", "-d", "--name", `${name}-rest`, "--network", name],
    ...["-p", "127.0.0.1::3000"],
    ...["-e", `PGRST_DB_URI=postgres://postgres:test@${name}-db:5432/postgres`],
    ...["-e", "PGRST_DB_ANON_ROLE=anon"],
    // Supabase returns at most 1000 rows per request, so the tests should too
    ...["-e", "PGRST_DB_MAX_ROWS=1000"],
    "postgrest/postgrest:v12.2.3",
  );

  const url = `http://${docker("port", `${name}-rest`, "3000").split("\n")[0]}`;
  for (let i = 0; i < 150; i++) {
    const ready = await fetch(`${url}/projects?limit=1`).then(
      (res) => res.ok,
      () => false,
    );
    if (ready) return url;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("The test database did not start within 30 seconds");
}

const args = process.argv.slice(2);
const files = args.length
  ? args
  : readdirSync(here)
      .filter((f) => f.endsWith(".test.js"))
      .map((f) => join(here, f));
const [command, ...rest] =
  args[0] === "--exec" ? args.slice(1) : [process.execPath, "--test", ...files];

const url = await startDatabase();
const child = spawn(command, rest, {
  stdio: "inherit",
  env: { ...process.env, TEST_REST_URL: url },
});
child.on("exit", (code) => process.exit(code ?? 1));
