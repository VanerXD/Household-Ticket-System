# Engineering Note

## 1. Overview

I implemented **ticket editing with field-level permissions and audit logging** as the primary feature, plus four targeted bug fixes across the codebase.

**Primary feature — Ticket Editing:**
- `PATCH /api/tickets/:id` endpoint with Zod-validated input
- Domain-layer permission model (`ticketEditPermissions.ts`) that computes which fields each role can edit, based on ticket state and ownership
- `TicketFieldChangeLog` — a dedicated model that records every field-level change with old/new values, actor, and timestamp
- Full audit trail: every edit writes both a `TicketFieldChangeLog` entry per changed field and a summary `TicketAuditLog` entry
- Frontend integration: inline editing in Authority Dashboard with change history panel, 24 unit tests covering all permission scenarios

**Bug fixes (separate branches, merged into `test/all-changes`):**
1. **Structured error handling** — `AppError` class with typed error codes (4001/4010/4003/4004/4221/5001), central `errorHandler` middleware, and consistent `{ success: false, error: { code, message, details? } }` response shape across all routes. Frontend `extractApiError()` utility with bilingual i18n error keys.
2. **Empty state UI** — Contextual empty state messages per filter/tab instead of a generic "no tickets" across both dashboards. Added a seeded `skipped` ticket to demonstrate the state in dev.
3. **Required field asterisks** — Red asterisks on all required form fields in the create ticket modal, matching form validation rules.
4. **Checklist for single tasks** — Extended the checklist feature (previously recurring-only) to one-off tickets. API accepts `checklistItems[]` on `POST /api/tickets`, creates `TicketChecklistItem` records. Existing validation (all items must be checked before `needs_review`) already worked for both ticket types — no changes needed to the state machine.

## 2. Architecture Decisions

### Separate `TicketFieldChangeLog` model vs. extending `TicketAuditLog`

`TicketAuditLog` records state transitions: who moved a ticket from `open` to `in_progress`, and when. It is an append-only log with a specific schema (`fromStatus`, `toStatus`, `note`). Field edits are a fundamentally different event — they track changes to data fields (title, severity, assignedUserId) with old and new values.

Overloading `TicketAuditLog` with JSON blobs of changed fields would have broken its clean schema and made querying either type of event harder. Two models means each has a focused schema: audit logs answer "what happened to this ticket's lifecycle," while field change logs answer "what was changed, by whom, from what to what." Both are queryable independently and both remain append-only.

### Domain-layer pure function `getEditableFields()` instead of hardcoded route logic

The permission rules for who can edit which fields are non-trivial: they depend on role, ticket status, ownership, and whether the ticket has photos. Embedding this logic in Express route handlers would have made it untestable without HTTP integration tests and would have duplicated the logic between the edit endpoint and the "which fields are editable" response.

Instead, `getEditableFields(role, context, actorId)` lives in `packages/domain/src/ticketEditPermissions.ts` as a pure function. It takes role + ticket context and returns an array of editable field names. `validateEdit()` uses the same function to reject unauthorized changes. This gave me 24 unit tests covering every role/state combination without touching Express or Prisma.

### `editableFields` returned inline in `GET /api/tickets/:id`

The alternative was a separate `GET /api/tickets/:id/editable-fields` endpoint. I chose to include `editableFields` directly in the ticket response because:

- The frontend always needs both the ticket data and the permission info at the same time (to render edit controls conditionally)
- A separate endpoint would double the HTTP requests on every ticket detail view
- The computation is cheap — one pure function call, no additional DB queries

The field is computed per-request using the authenticated user's role, so different users see different editable fields for the same ticket.

### Employees can edit `title` and `description` on their own tickets

This was a deliberate choice. Employees create tickets (the system allows it), and they may need to correct typos or add detail to their own submissions. However, this is restricted to tickets in `open` or `in_progress` status only — once a ticket reaches `needs_review`, the employee can no longer modify it. Authority roles (mother/father) can edit all fields on any ticket in any non-terminal state.

### `AppError` class with error codes instead of plain strings

Before the fix, error handling was inconsistent: some routes returned `{ error: "message" }`, others returned Zod's flattened output, and the generic catch-all swallowed everything into a 500. The frontend had to guess the error shape.

`AppError` defines six error codes that map to HTTP status codes (4001 → 400, 4010 → 401, 4003 → 403, 4004 → 404, 4221 → 422, 5001 → 500). The central `errorHandler` middleware catches `AppError` instances and returns a consistent shape. The frontend `extractApiError()` utility maps error codes to i18n keys, making bilingual error display straightforward. Domain errors (`TicketTransitionError`, `TicketEditError`) are caught in route handlers and re-thrown as `AppError` with the appropriate code.

## 3. Tradeoffs and Known Limitations

**`prisma as any` casts for `TicketFieldChangeLog`.** Prisma Client's generated types did not pick up the new model cleanly after the migration in some IDE/build contexts. Rather than fighting the type generation pipeline during the assignment, I cast to `any` for the three call sites (`create`, `createMany`, `findMany`). In production, I would regenerate the client in CI and remove the casts.

**Change history shows raw `assignedUserId` instead of user name.** The `TicketFieldChangeLog` stores old/new values as strings. For `assignedUserId`, this means the UI shows a CUID rather than "Rosa" or "Miguel." A proper fix would join against the `User` table when rendering changes for relation fields, or store a denormalized display value alongside the raw value.

**Employee edits modify the original ticket rather than appending comments.** An alternative design would let employees add contextual notes (comments) rather than overwriting `title`/`description`. This would preserve the original submission as-is. I chose direct editing because the system explicitly has "no collaborative comments or discussion threads" as a non-goal (per CLAUDE.md), and the field change log preserves the full edit history anyway.

**Full content translation (P1) was not implemented.** The UI is fully bilingual via `react-i18next` (en/es), and the chat interface supports language-aware system prompts. However, dynamic content translation (ticket titles, descriptions, checklist items) would require either a translation API with latency/cost implications, or dual-language storage fields with schema changes. Given the low-literacy target audience already uses the system visually (icons, colors, severity badges), I judged this lower priority than enforcement features.

**Task communication/threading was not implemented.** This was explicitly listed as a non-goal in the project specification: "No collaborative comments or discussion threads." The system is an enforcement tool, not a collaboration platform. Existing mechanisms (audit logs with notes, voice memos, rejection notes, AI chat) provide contextual communication without enabling discussion that could undermine authority-employee dynamics.

## 4. Observations on the Existing Codebase

**Scoring model diverges from specification.** CLAUDE.md describes a 4-dimension weighted model: Quality (40%), Consistency (30%), Speed (20%), Volume (10%), each starting at a base of 100 with specific penalty formulas. The actual `scoringEngine.ts` implementation uses a flat-penalty system: base 100, with fixed per-event deductions (−10 per rejection, −5 per skip, −3 per day late) multiplied by severity, plus a +5 bonus for zero violations. The weights and dimension-level scoring described in the spec are not present in the code. I preserved the existing implementation rather than rewriting it, as scoring changes would require re-validation of all historical score data.

**Photo storage differs from documentation.** The architecture documentation specifies MinIO locally (Docker Compose) and AWS S3/Cloudflare R2 in production, with `apps/api/src/lib/s3.ts` as the integration point. The actual implementation uses Cloudinary via its SDK, with a base64 data URL fallback when Cloudinary credentials are not configured. The `s3.ts` file exists but is empty. This is functional but diverges from the documented architecture.

**State machine correctly enforces all transitions.** The domain-layer `ticketStateMachine.ts` accurately implements the transition table from CLAUDE.md, including the `closed` terminal state (no outgoing transitions), recurring-only skip paths, and authority-only restrictions on `needs_review → closed` and `needs_review → in_progress` (rejection). The `TicketTransitionError` class provides clear, descriptive messages for every invalid transition attempt. This was the strongest part of the existing codebase — clean separation, full test coverage, and correct behavior.
