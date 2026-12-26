import supabase from "./supabase.js";
import { AppError } from "../utils/AppError.js";

// Which logged hours are already on an invoice?
//
// There is no "billed" flag on time_logs. An hour counts as billed when its id
// is in time_log_ids on a line of any invoice that is not cancelled. So drafts
// hold their hours, and cancelling or deleting an invoice frees them.

// Supabase caps how many rows one request returns. Billing must never miss a
// row, so keep asking until a page comes back empty.
const PAGE_SIZE = 1000;

async function fetchAll(buildQuery) {
  const rows = [];
  for (;;) {
    const { data, error } = await buildQuery()
      .order("id")
      .range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw new AppError(error.message, 500);
    if (data.length === 0) return rows;
    rows.push(...data);
  }
}

async function getBilledLogIds(projectId, excludeInvoiceId) {
  const lines = await fetchAll(() => {
    const query = supabase
      .from("invoice_line_items")
      .select("id, time_log_ids, invoice:invoices!inner(id)")
      .eq("invoice.project_id", projectId)
      .neq("invoice.status", "cancelled")
      .not("time_log_ids", "is", null);
    return excludeInvoiceId ? query.neq("invoice_id", excludeInvoiceId) : query;
  });
  return new Set(lines.flatMap((line) => line.time_log_ids));
}

const fetchBillableLogs = (projectId, columns) =>
  fetchAll(() =>
    supabase
      .from("time_logs")
      .select(columns)
      .eq("project_id", projectId)
      .eq("billable", true),
  );

export async function getUnbilledLogs(projectId) {
  const [logs, billed] = await Promise.all([
    fetchBillableLogs(
      projectId,
      "id, task_id, minutes, description, logged_at, task:tasks(title)",
    ),
    getBilledLogIds(projectId),
  ]);

  return logs
    .filter((log) => !billed.has(log.id))
    .map(({ task, ...log }) => ({
      ...log,
      task_title: task?.title ?? "Untitled task",
    }))
    .sort((a, b) => b.logged_at.localeCompare(a.logged_at));
}

// Reads time_log_ids from a submitted line. No hours is stored as null.
export function parseTimeLogIds(value, lineNumber) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) {
    throw new AppError(`Line item ${lineNumber} has invalid time entries`, 400);
  }
  return value.length > 0 ? value : null;
}

export const collectLogIds = (lines) =>
  lines.flatMap((line) => line.time_log_ids ?? []);

export async function assertNotBilled(projectId, ids, excludeInvoiceId) {
  if (ids.length === 0) return;
  const billed = await getBilledLogIds(projectId, excludeInvoiceId);
  if (ids.some((id) => billed.has(id))) {
    throw new AppError(
      "Some of these hours are already on another invoice. Import them again to see what is left.",
      409,
    );
  }
}

export async function assertLogsBillable(projectId, ids, excludeInvoiceId) {
  if (ids.length === 0) return;
  if (new Set(ids).size !== ids.length) {
    throw new AppError("The same time entry is on this invoice twice", 400);
  }
  const logs = await fetchBillableLogs(projectId, "id");
  const billable = new Set(logs.map((log) => log.id));
  if (ids.some((id) => !billable.has(id))) {
    throw new AppError(
      "Some time entries are not billable hours on this project",
      400,
    );
  }
  await assertNotBilled(projectId, ids, excludeInvoiceId);
}
