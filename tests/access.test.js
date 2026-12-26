import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { io } from "socket.io-client";
import { startApp, tokenFor } from "./helpers/harness.js";

let app;
const sockets = [];
before(async () => {
  app = await startApp();
});
after(async () => {
  sockets.forEach((socket) => socket.disconnect());
  await app?.stop();
});

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function connect(token) {
  const socket = io(app.url, {
    auth: token === undefined ? {} : { token },
    forceNew: true,
    reconnection: false,
  });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
  });
}

// Records every comment event a socket receives
function listen(socket) {
  const events = [];
  socket.on("comment:added", (event) => events.push(event));
  return events;
}

const comment = ({ project, task, user }) =>
  app.request(
    "POST",
    `/api/projects/${project.id}/tasks/${task.id}/comments`,
    user.id,
    { content: "Internal note" },
  );

test("refuses connections without a valid token", async () => {
  const { user } = await app.seedProject();
  const tokens = [undefined, "", "nonsense", tokenFor(user.id, { expiresIn: -10 })];
  for (const token of tokens) {
    await assert.rejects(connect(token), { message: "unauthorized" });
  }
});

test("only project members receive live updates", async () => {
  const seed = await app.seedProject();
  const outsider = await app.seedProject();
  const memberSocket = await connect(tokenFor(seed.user.id));
  const outsiderSocket = await connect(tokenFor(outsider.user.id));
  const memberEvents = listen(memberSocket);
  const outsiderEvents = listen(outsiderSocket);

  memberSocket.emit("join_project", seed.project.id);
  outsiderSocket.emit("join_project", seed.project.id);
  outsiderSocket.emit("join_project", null);
  await pause(400);
  assert.equal((await comment(seed)).status, 201);
  await pause(300);

  assert.equal(memberEvents.length, 1);
  assert.equal(outsiderEvents.length, 0);
});

test("leaving straight after joining stops updates", async () => {
  const seed = await app.seedProject();
  const socket = await connect(tokenFor(seed.user.id));
  const events = listen(socket);
  socket.emit("join_project", seed.project.id);
  socket.emit("leave_project", seed.project.id);
  await pause(400);
  await comment(seed);
  await pause(300);
  assert.equal(events.length, 0);
});

test("a task is only reachable through its own project", async () => {
  const seed = await app.seedProject();
  const outsider = await app.seedProject();
  await comment(seed);
  await seed.logTime(60);

  const base = `/api/projects/${outsider.project.id}/tasks/${seed.task.id}`;
  const attempts = [
    ["GET", "/comments"],
    ["POST", "/comments", { content: "hi" }],
    ["GET", "/time"],
    ["POST", "/time", { minutes: 5 }],
    ["POST", "/attachments", { fileName: "a", fileType: "b", fileData: "Yw==" }],
  ];
  for (const [method, path, body] of attempts) {
    const res = await app.request(method, base + path, outsider.user.id, body);
    assert.equal(res.status, 404, `${method} ${path}`);
  }

  const own = `/api/projects/${seed.project.id}/tasks/${seed.task.id}`;
  const comments = await app.request("GET", `${own}/comments`, seed.user.id);
  const time = await app.request("GET", `${own}/time`, seed.user.id);
  assert.equal(comments.body.data.length, 1);
  assert.equal(time.body.data.length, 1);
});
