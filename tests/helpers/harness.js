import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import jwt from "jsonwebtoken";

const SECRET = "test-only-secret";
const serverEntry = fileURLToPath(new URL("../../src/index.js", import.meta.url));

const listen = (server) =>
  new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(server.address().port)),
  );

// supabase-js calls <url>/rest/v1/<table>; PostgREST serves <url>/<table>
function createSupabaseProxy(restUrl) {
  return http.createServer((req, res) => {
    const headers = { ...req.headers };
    delete headers.authorization;
    delete headers.host;
    const upstream = http.request(
      restUrl + req.url.replace("/rest/v1", ""),
      { method: req.method, headers },
      (reply) => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
      },
    );
    upstream.on("error", () => res.writeHead(502).end());
    req.pipe(upstream);
  });
}

async function freePort() {
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

export const tokenFor = (userId, options = { expiresIn: "15m" }) =>
  jwt.sign({ userId }, SECRET, options);

export async function startApp({ port, frontendUrl } = {}) {
  if (!process.env.TEST_REST_URL) {
    throw new Error("Run these through `npm test`, which starts the database");
  }
  const proxy = createSupabaseProxy(process.env.TEST_REST_URL);
  const supabaseUrl = `http://127.0.0.1:${await listen(proxy)}`;
  const appPort = port ?? (await freePort());
  const url = `http://127.0.0.1:${appPort}`;

  let output = "";
  const child = spawn(process.execPath, [serverEntry], {
    env: {
      PATH: process.env.PATH,
      PORT: String(appPort),
      SUPABASE_URL: supabaseUrl,
      SUPABASE_ANON_KEY: "test",
      JWT_ACCESS_SECRET: SECRET,
      ...(frontendUrl && { FRONTEND_URL: frontendUrl }),
    },
  });
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));

  const deadline = Date.now() + 10_000;
  while (!(await fetch(`${url}/api/health`).then((r) => r.ok, () => false))) {
    if (Date.now() > deadline || child.exitCode !== null) {
      child.kill();
      throw new Error(`The server did not start:\n${output}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  const db = createClient(supabaseUrl, "test");

  async function insert(table, row) {
    const { data, error } = await db.from(table).insert(row).select().single();
    if (error) throw new Error(`${table}: ${error.message}`);
    return data;
  }

  return {
    url,
    db,
    insert,

    async request(method, path, userId, body) {
      const res = await fetch(url + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(userId && { Authorization: `Bearer ${tokenFor(userId)}` }),
        },
        body: body && JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() };
    },

    // A user who owns a project with one task
    async seedProject(name = "Website") {
      const user = await insert("users", { email: `${randomUUID()}@test.local` });
      const project = await insert("projects", { name, owner_id: user.id });
      await insert("project_members", {
        project_id: project.id,
        user_id: user.id,
        role: "owner",
      });
      const task = await insert("tasks", {
        project_id: project.id,
        title: "Design homepage",
      });
      const logTime = (minutes, extra = {}) =>
        insert("time_logs", {
          task_id: task.id,
          project_id: project.id,
          user_id: user.id,
          minutes,
          ...extra,
        });
      return { user, project, task, logTime };
    },

    async stop() {
      child.kill();
      proxy.closeAllConnections();
      await new Promise((resolve) => proxy.close(resolve));
    },
  };
}
