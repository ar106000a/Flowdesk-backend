# Bill logged time, and private live updates

Status: approved in conversation on 2026-12-26 ("Build both").
Covers two repos: `Flowdesk-backend` and `Flowdesk-Frontend`.

## Why

The landing page promises "Build an invoice from your time logs", but every
invoice line is typed by hand. `invoice_line_items.time_log_ids` exists and is
never filled in.

Separately, live updates should follow the same sign-in and membership rules as
the rest of the API.

## What gets built

1. **Import hours.** "Import unbilled time" in the invoice builder lists
   billable, not-yet-invoiced hours grouped by task. The user ticks entries,
   sets an hourly rate, and gets one editable line per task.
2. **No double billing.** Hours on a non-cancelled invoice are not offered and
   are refused by the server. Cancelling or deleting the invoice frees them.
3. **Unbilled total** in the project header.
4. **Private live updates.** A socket needs a valid access token to connect,
   and project membership to join that project's room.
5. **Task check.** Comment, time and attachment routes confirm the task in the
   URL belongs to the project the user was authorized for.
6. **Tests** for billing and access.

## Rules

- Unbilled = `billable`, and not listed in `time_log_ids` on any line of an
  invoice in that project whose status is not `cancelled`. Drafts count as
  billed, so the same hours cannot go on two drafts.
- Quantity is hours rounded to 2 decimals per line (20 min = 0.33 h).
- Restoring a cancelled invoice re-checks its hours.
- Two simultaneous requests must not both bill the same hours: check before
  creating, then check again after the lines are saved and undo on conflict.

## Approaches considered

- **Work it out from `time_log_ids` (picked).** No change to the live database,
  and cancelling or deleting frees hours with no extra bookkeeping.
- **Add `invoice_id` to `time_logs`.** Simpler queries, but needs a change to a
  live database whose schema is not in the repo.
- **Create lines on the server from a rate.** Less work in the browser, but the
  user could not edit lines before saving.

## Constraints

- Local branches only. No push, no deploy, no contact with the live servers.
- The project tables are not defined in the repo. The test schema is
  reconstructed from the code and must not be treated as the real one.

## Not included

Overdue handling, dashboard totals, invoice editing screens, team invites,
online payment, saved hourly rates.
