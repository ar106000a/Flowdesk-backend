# Bill Logged Time Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Invoice logged hours without double billing, and restrict live updates to project members.

**Architecture:** Billed hours are derived from `invoice_line_items.time_log_ids` on non-cancelled invoices, so the live database does not change. The server checks before and after writing. The browser groups chosen hours into ordinary editable lines. Sockets send the in-memory access token in the handshake.

**Tech Stack:** Express 4, supabase-js 2, socket.io 4, React 19, `node:test`, Docker (Postgres 16 + PostgREST) for tests.

**Spec:** `docs/superpowers/specs/2026-12-26-bill-logged-time-design.md`

## Global Constraints

- Branch `feature/bill-logged-time` in both repos. No push, no deploy.
- Never contact the live servers, including through the Vite proxy or `VITE_SOCKET_URL`.
- No database change required for release.
- Quantity = hours rounded to 2 decimals per line.

## Review Focus

- More than 1000 time logs or lines (the database caps each response): none may be missed. Task 1.
- Access token expires while a tab is open: the socket refreshes and rejoins. Task 3.
- Page refreshed on a project: the room is joined once the socket connects. Task 3.
- Same hours imported twice into one draft: not offered again. Task 4.
- Only line on the invoice is an imported one: it can still be removed. Task 4.

### Task 1: Unbilled time and double-billing checks (backend)

**Files:** Create `src/lib/billing.js`, `tests/run.js`, `tests/db/schema.sql`, `tests/helpers/harness.js`, `tests/billing.test.js`. Modify `timeController.js`, `routes/projectTime.js`, `invoiceController.js`, `package.json`.

**Produces:**
- `getUnbilledLogs(projectId): Promise<{id, task_id, task_title, minutes, description, logged_at}[]>`
- `assertLogsBillable(projectId, ids, excludeInvoiceId?)`: 400 for duplicate, foreign or non-billable ids; 409 when already billed
- `GET /api/projects/:projectId/time/unbilled` -> `{ data: { logs, totalMinutes } }`

- [x] Tests: lists only billable unbilled hours; draft hides hours; cancel and delete free them; rebilling is 409; duplicate, other-project and non-billable ids are 400; simultaneous creates bill at most once; restoring a cancelled invoice whose hours were rebilled is 409; 1200 logs all listed; non-member is 403
- [x] Run, see them fail; implement; run, see them pass; commit

### Task 2: Private live updates and task check (backend)

**Files:** Create `src/lib/projectAccess.js`, `src/middleware/authorizeTask.js`, `tests/access.test.js`. Modify `socket.js`, `authenticate.js`, `authorizeProject.js`, `routes/task.js`.

**Produces:** `verifyAccessToken(token): {id, email}`, `getProjectMember(projectId, userId)`, `authorizeTask`. Handshake `auth: { token }`; rejection message `"unauthorized"`.

- [x] Tests: no, invalid or expired token is refused; signed-in non-member gets no events; member does; join then immediate leave gets none; comments, time and attachments for another project's task are 404
- [x] Run, see them fail; implement; run, see them pass; commit

### Task 3: Socket sign-in (frontend)

**Files:** Modify `lib/api.ts` (`getAccessToken(): string | null`), `lib/socket.ts`, `context/SocketProvider.tsx`.

- [x] Send the token; on `"unauthorized"` refresh once and reconnect; rejoin rooms on every connect
- [x] Typecheck, lint, commit

### Task 4: Import screen and unbilled total (frontend)

**Files:** Create `lib/unbilledTime.ts`, `hooks/useUnbilledTime.ts`, `pages/Invoices/ImportTimePanel.tsx` and `.module.css`, `tests/unbilledTime.test.ts`. Modify `InvoiceBuilder.tsx`, `InvoiceLineItem.tsx`, `ProjectDetail.tsx`, `types/index.ts`, `package.json`.

**Produces:** `groupByTask(logs)`, `toLineItems(logs, rate)`, `minutesToHours(minutes): number`

- [x] Tests: 20 min is 0.33; one line per task carrying its log ids; order kept
- [x] Run, see them fail; implement; pass; typecheck, lint, build; commit

### Task 5: Browser check

- [x] Local stack only: log time, import, create, confirm hours leave the list, cancel, confirm they return; reload and confirm live updates arrive
