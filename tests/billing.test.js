import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { startApp } from "./helpers/harness.js";

let app;
before(async () => {
  app = await startApp();
});
after(() => app?.stop());

const line = (ids, extra = {}) => ({
  description: "Design homepage",
  quantity: 1,
  unit_price: 100,
  time_log_ids: ids,
  ...extra,
});

const createInvoice = ({ project, user }, line_items) =>
  app.request("POST", `/api/projects/${project.id}/invoices`, user.id, {
    client_name: "Client",
    client_email: "client@test.local",
    line_items,
  });

async function unbilled({ project, user }) {
  const res = await app.request(
    "GET",
    `/api/projects/${project.id}/time/unbilled`,
    user.id,
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
}

const unbilledIds = async (seed) =>
  (await unbilled(seed)).logs.map((log) => log.id).sort();

test("lists billable hours that are not on an invoice, with their task", async () => {
  const seed = await app.seedProject();
  const log = await seed.logTime(90, { description: "Header" });
  await seed.logTime(30, { billable: false });

  const data = await unbilled(seed);
  assert.equal(data.totalMinutes, 90);
  assert.equal(data.logs.length, 1);
  assert.equal(data.logs[0].id, log.id);
  assert.equal(data.logs[0].task_id, seed.task.id);
  assert.equal(data.logs[0].task_title, "Design homepage");
  assert.equal(data.logs[0].description, "Header");
});

test("a non-member cannot see unbilled hours", async () => {
  const seed = await app.seedProject();
  const other = await app.seedProject();
  const res = await app.request(
    "GET",
    `/api/projects/${seed.project.id}/time/unbilled`,
    other.user.id,
  );
  assert.equal(res.status, 403);
});

test("a draft takes its hours off the list and keeps the link", async () => {
  const seed = await app.seedProject();
  const billed = await seed.logTime(60);
  const left = await seed.logTime(45);

  const res = await createInvoice(seed, [line([billed.id])]);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.line_items[0].time_log_ids, [billed.id]);
  assert.deepEqual(await unbilledIds(seed), [left.id]);
});

test("the same hours cannot go on a second invoice", async () => {
  const seed = await app.seedProject();
  const log = await seed.logTime(60);
  assert.equal((await createInvoice(seed, [line([log.id])])).status, 201);

  const again = await createInvoice(seed, [line([log.id])]);
  assert.equal(again.status, 409);

  const { data } = await app.db
    .from("invoices")
    .select("id")
    .eq("project_id", seed.project.id);
  assert.equal(data.length, 1);
});

test("cancelling an invoice frees its hours", async () => {
  const seed = await app.seedProject();
  const log = await seed.logTime(60);
  const { body } = await createInvoice(seed, [line([log.id])]);
  await app.request("POST", `/api/invoices/${body.data.id}/cancel`, seed.user.id);

  assert.deepEqual(await unbilledIds(seed), [log.id]);
  assert.equal((await createInvoice(seed, [line([log.id])])).status, 201);
});

test("deleting an invoice frees its hours", async () => {
  const seed = await app.seedProject();
  const log = await seed.logTime(60);
  const { body } = await createInvoice(seed, [line([log.id])]);
  await app.request("DELETE", `/api/invoices/${body.data.id}`, seed.user.id);
  assert.deepEqual(await unbilledIds(seed), [log.id]);
});

test("a cancelled invoice cannot be restored once its hours are rebilled", async () => {
  const seed = await app.seedProject();
  const log = await seed.logTime(60);
  const { body } = await createInvoice(seed, [line([log.id])]);
  const path = `/api/invoices/${body.data.id}`;
  await app.request("POST", `${path}/cancel`, seed.user.id);
  await createInvoice(seed, [line([log.id])]);

  const res = await app.request("PATCH", path, seed.user.id, { status: "draft" });
  assert.equal(res.status, 409);
  const { data } = await app.db
    .from("invoices")
    .select("status")
    .eq("id", body.data.id)
    .single();
  assert.equal(data.status, "cancelled");
});

test("editing an invoice may keep its own hours but not take another's", async () => {
  const seed = await app.seedProject();
  const mine = await seed.logTime(60);
  const taken = await seed.logTime(30);
  const { body } = await createInvoice(seed, [line([mine.id])]);
  await createInvoice(seed, [line([taken.id])]);
  const path = `/api/invoices/${body.data.id}`;

  const keep = await app.request("PATCH", path, seed.user.id, {
    line_items: [line([mine.id], { quantity: 2 })],
  });
  assert.equal(keep.status, 200, JSON.stringify(keep.body));

  const steal = await app.request("PATCH", path, seed.user.id, {
    line_items: [line([mine.id, taken.id])],
  });
  assert.equal(steal.status, 409);

  const { data: lines } = await app.db
    .from("invoice_line_items")
    .select("quantity, time_log_ids")
    .eq("invoice_id", body.data.id);
  assert.deepEqual(lines, [{ quantity: 2, time_log_ids: [mine.id] }]);
});

test("rejects hours that cannot be billed on this project", async () => {
  const seed = await app.seedProject();
  const other = await app.seedProject();
  const log = await seed.logTime(60);
  const free = await seed.logTime(60, { billable: false });
  const foreign = await other.logTime(60);

  const cases = {
    "repeated on one line": [line([log.id, log.id])],
    "repeated across lines": [line([log.id]), line([log.id])],
    "non-billable": [line([free.id])],
    "another project's": [line([foreign.id])],
    unknown: [line([randomUUID()])],
    "not a list": [line(log.id)],
  };
  for (const [name, items] of Object.entries(cases)) {
    assert.equal((await createInvoice(seed, items)).status, 400, name);
  }
});

test("typed lines without hours still work", async () => {
  const seed = await app.seedProject();
  for (const ids of [undefined, null, []]) {
    const res = await createInvoice(seed, [line(ids)]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.line_items[0].time_log_ids, null);
  }
});

test("simultaneous requests bill the same hours at most once", async () => {
  const seed = await app.seedProject();
  const log = await seed.logTime(60);
  const results = await Promise.all(
    Array.from({ length: 8 }, () => createInvoice(seed, [line([log.id])])),
  );
  const created = results.filter((r) => r.status === 201).length;
  assert.ok(created <= 1, `${created} invoices were created`);
  assert.ok(results.every((r) => [201, 409].includes(r.status)));

  const { data } = await app.db
    .from("invoices")
    .select("id")
    .eq("project_id", seed.project.id);
  assert.equal(data.length, created, "refused invoices must not be left behind");
});

test("finds hours past the database's 1000-row limit", async () => {
  const seed = await app.seedProject();
  const rows = Array.from({ length: 1200 }, () => ({
    task_id: seed.task.id,
    project_id: seed.project.id,
    user_id: seed.user.id,
    minutes: 1,
  }));
  const { error } = await app.db.from("time_logs").insert(rows);
  assert.equal(error, null);
  const data = await unbilled(seed);
  assert.equal(data.logs.length, 1200);
  assert.equal(data.totalMinutes, 1200);
});
