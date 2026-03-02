# Household Accountability & Inspection System — Architecture

## 1. Why did you choose this database schema over alternatives?

### Role on User (not a permissions table)
`role` is stored as a Postgres enum directly on `User` (`mother | father | employee`). At household scale (2-6 users), a `roles` join table or a permissions matrix adds indirection with zero benefit. The enum is enforced by Prisma at the ORM level and re-verified server-side on every mutation via `requireRole()` middleware.

### RecurringTemplate.assignedRoles — Native Postgres Array
`assignedRoles` uses a `Role[]` scalar list (native Postgres array column), **not** a join table, a JSON column, or a comma-separated string.

- **Join table alternative rejected**: Requires an extra model (`TemplateRole`), more migrations, and N+1 query patterns when listing templates. Prisma's `include` on a join table returns nested arrays, adding serialization complexity for no gain.
- **JSON column alternative rejected**: Untyped at the DB level, not indexable, no enum enforcement. Prisma's scalar list enforces the `Role` enum at write time and generates native Postgres array operators for filtering (`@> ARRAY['employee']::role[]`).

### AuditLog — No Cascade Delete, No Soft Delete
`TicketAuditLog` has no `onDelete: Cascade` and no `deletedAt` column. Once written, a log entry is immutable forever. If a ticket could cascade-delete its audit entries, the enforcement history would disappear. We considered a separate event-sourced `TicketHistory` store but rejected it as over-engineering: the audit log already captures every state transition with actor + timestamp.

### RevokedToken — DB-Based JWT Invalidation (No Redis)
We use a `RevokedToken` table (`jti UNIQUE`, `expiresAt`) instead of Redis.

- **Redis alternative rejected**: Adds an infrastructure dependency (container, persistent volume, connection management). At household scale (<100 tokens/day) a Postgres lookup on an indexed `jti` column is microseconds. A daily cron (`tokenCleanupCron.ts`) deletes expired rows to keep the table small.
- **Short-lived token alternative rejected**: Short expiry (e.g., 15 minutes) + refresh tokens adds frontend complexity (token refresh interceptors, race conditions). The current 7-day cookie with DB-backed revocation is simpler and fully supports the "logout everywhere" requirement.

### Ticket.isRepeatIssue — Denormalized at Creation Time
`isRepeatIssue: Boolean` and `previousTicketId: String?` are written once at ticket creation by the `repeatIssueDetector` pure function. We do not recompute at read time because:
- Report queries would need to cross-reference every ticket against all closed tickets in a 7-day window — expensive at scale
- The creation-time check is a natural place to capture this: the information is relevant when the ticket is opened, not when it is displayed
- Denormalization is safe here because the flag is immutable after creation (repeat status doesn't change retroactively)

---

## 2. How does the state machine prevent invalid transitions?

The state machine is a **pure function** in `packages/domain/src/ticketStateMachine.ts` with zero imports from Express, Prisma, or any framework. Enforcement is layered:

```
Route Handler (Express)
    │  Zod validates request body shape
    ▼
ticketService.ts
    │  Fetches ticket + photos from DB
    ▼
validateTransition(from, to, actorRole, ticket)   ← pure domain function
    │── THROWS TicketTransitionError if any rule is violated
    │── Returns { isRejection: boolean } on success
    ▼
Photo requirement check (service layer)
    │  needs_review requires ≥1 photo; inspection needs before+after
    ▼
Prisma ticket.update()   ← only reached if no throw
    ▼
TicketAuditLog.create()   ← always written after successful transition
```

### Rules enforced inside validateTransition

| Check | Mechanism |
|---|---|
| Terminal states (`closed`, `skipped`) | Immediate throw before any map lookup |
| Valid transition graph | `VALID_TRANSITIONS` record: `from → allowed[]` |
| Skip only for recurring tickets | Guard: `to === 'skipped' && !ticket.isRecurring` |
| Authority-only transitions | `AUTHORITY_ONLY_TRANSITIONS` list checked against actor role |

### closed Is Truly Terminal

```typescript
if (from === 'closed') {
  throw new TicketTransitionError(
    `Ticket ${ticket.id} is closed. Closed tickets have no outgoing transitions.`
  );
}
```

This runs **before** any transition map lookup. No code path can exit `closed`. If the same issue recurs, a new ticket is created — this is enforced by the domain rule and surfaced as the `isRepeatIssue` flag.

### Error surface

`TicketTransitionError` is caught in the route handler and mapped to **HTTP 422 Unprocessable Entity** with the full descriptive message. Callers always receive a human-readable explanation — never a generic 500.

---

## 3. What tradeoffs did you make in the scoring model?

### Simplified flat-penalty model

The scoring system uses a base score of **100** with flat deductions scaled by a severity multiplier. There are no weighted dimensions (Quality/Consistency/Speed were removed during simplification).

| Event | Points |
|---|---|
| Each rejection (`needs_review → in_progress`) | −10 × severity |
| Each skipped recurring instance | −5 × severity |
| Each day a ticket is submitted late | −3 × severity |
| Perfect period (zero violations) | +5 bonus |

**Severity multipliers:** minor = 1×, needs_fix_today = 2×, immediate_interrupt = 4×

Formula: `total = 100 − Σ(rejections × 10 × sev) − Σ(skips × 5 × sev) − Σ(daysLate × 3 × sev) + bonus`

### Why we simplified from the original weighted model

The original model used four dimensions (Quality 40%, Consistency 30%, Speed 20%, Volume 10%) with severity multipliers (`immediate_interrupt` = 4×). In practice this was opaque — employees couldn't understand why their score was what it was, and managers couldn't explain it either. The flat-penalty model is:

- **Transparent**: every employee can do the math in their head
- **Still enforcement-first**: rejections cost the most (−10 each), skips cost less (−5), lateness is per-day (−3)
- **Auditable**: the weekly report shows each category separately with the deduction amount inline (e.g., "2 rejections (−20)")

### Scores go negative — intentional

A period with 10 rejections scores `100 − 100 = 0`, and further rejections push below zero. We kept a no-floor policy to make chronic underperformance visible — an employee with repeated rejections should show clearly negative, not neutral.

### Perfect bonus instead of positive quality events

Rather than awarding points for individual good actions (which incentivizes gaming), the +5 bonus only applies when the entire period has zero violations. This rewards sustained reliability, not individual transactions.

### Single scoring surface — `computeScore()` is the only formula

Both the employee dashboard score (via `scoringService.ts`) and the weekly report (via `reports.ts`) call `computeScore()` from the domain package. There is one formula. The weekly report's "Score Impact" column is derived as `computeScore().total − 100` — the net change for the period without the base score — so numbers are always comparable across all views.

### Scoring engine is a pure function

`computeScore(ScoringInput): ScoreBreakdown` takes `TicketHistory[]` (pre-fetched by `scoringService.ts`) and returns a score breakdown. Zero side effects. This enables:
- Unit tests that run in milliseconds with no DB connection
- Recomputation at any time with the same inputs
- Full separation between domain logic and persistence

### Auto-computed on every dashboard load

Scores are recomputed live on every `GET /api/scores/:userId` call for the current week and then stored as `ScoreRecord`. This ensures the employee gauge is always fresh without requiring an explicit "compute" action. Historical `ScoreRecord` rows are retained as snapshots for each completed period. We chose live recomputation over storing static scores because the weekly reporting cadence is fast enough that a full-scan per load is acceptable at household scale (~4 employees, ~20 tickets/week).

---

## 4. Photo Storage — Base64 Fallback vs. Cloudinary

### Current approach: base64 data URLs in the database

`photoService.ts` uses a two-path strategy:

```
CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET set?
    ├── YES → upload to Cloudinary, store the CDN URL + public_id
    └── NO  → encode file as base64 data URL, store inline in DB
```

When Cloudinary is **not** configured (env vars empty or absent), the image is encoded as `data:image/jpeg;base64,<bytes>` and stored directly in the `TicketPhoto.url` column. The frontend renders it unchanged — a data URL works anywhere a normal `<img src>` does.

### Why Cloudinary was made optional (not removed)

The original implementation required Cloudinary credentials and had no fallback. With empty env vars the upload silently failed — users saw "Upload failed" with no explanation. Rather than blocking the entire feature behind an external account requirement, the fallback was added so the system works out of the box.

Cloudinary is **still fully supported** and is the recommended path for production. Set the three env vars and every upload goes through Cloudinary:

```env
CLOUDINARY_CLOUD_NAME=your_cloud
CLOUDINARY_API_KEY=your_key
CLOUDINARY_API_SECRET=your_secret
```

### Tradeoffs of the base64 fallback

| Concern | Impact |
|---|---|
| DB size | Each photo adds its full binary size to the `url` column. A 2 MB phone photo = 2.7 MB base64. |
| Query performance | `getTickets` includes `photos`, so every ticket list fetch returns photo bytes. Acceptable at household scale (~4 employees, ~20 active tickets). |
| No CDN | Images are served from the API response, not a CDN edge. Fine for a private household on a local network or low-traffic deployment. |
| Simplicity | Zero infrastructure dependencies for photo upload — works on Railway, locally, or any Node host. |

### Recommended migration path

When the DB starts growing from photos: set the Cloudinary env vars in Railway. New uploads go to Cloudinary. Existing base64 photos continue to render (they're stored as valid data URLs). No migration needed for historical photos.

---

## 5. How would you scale the recurring task generator if this managed 10,000 households?

The current implementation runs a single Node.js cron at 06:00 daily that loops all active templates sequentially. At 10k households with ~10 templates each = 100k iterations in one process. This breaks in three ways: memory pressure, cron timeout, and single-point-of-failure.

### Phase 1: Job queue (100–1,000 households)

Replace the cron loop with a message queue (BullMQ on Redis, or AWS SQS). The cron enqueues one job per household. Worker processes dequeue and call `generateDueInstances(householdId)` concurrently. Benefits: parallelism, automatic retry on failure, backpressure control.

### Phase 2: Partitioned schedule (1,000–10,000 households)

Instead of a single 06:00 burst, spread generation across the day by partitioning households (e.g., by household ID hash mod 24 = generation hour). Each partition runs independently. A single failed hour does not affect others.

### Phase 3: Event-driven scheduling (10,000+ households)

When a recurring template is created or its `frequency` changes, schedule its **next** generation time as a delayed job in the queue — no daily scan needed. The queue becomes the schedule. This eliminates the "scan all active templates" query entirely and scales to any number of households because generation is triggered by events, not time-based polling.

### What stays the same

The `generateDueInstances()` service function does not change — it is called by whatever scheduling mechanism is used. The `isTemplateDueToday()` idempotency check (look for an existing `RecurringInstance` with `generatedAt >= today`) prevents double-generation even if a job is retried.

---

## 6. What would you add first with another week of time?

**In priority order:**

### 1. Server-Sent Events for immediate_interrupt

The employee dashboard currently relies on React Query's poll interval to detect new `immediate_interrupt` tickets. A real SSE stream (`GET /api/sse/alerts`, authenticated) would push alerts to the employee's browser within milliseconds of creation. This is architecturally clean (no Socket.io, stateless HTTP/1.1 or HTTP/2), and the `InterruptAlert` full-screen overlay code is already built — it just needs a real-time trigger instead of polling.

### 2. Migrate photo storage to a dedicated object store

Photos are currently stored as base64 data URLs in the `TicketPhoto.url` column (see Photo Storage section below). This works at household scale but has limits: the DB grows with every photo, and large images slow down the tickets query. Migrating to Cloudinary or S3 would offload binary data to dedicated storage, return CDN-hosted URLs, and keep the DB lean. The `photoService.ts` already has the Cloudinary path ready — it just needs the three env vars set.

### 3. Penalty history timeline on employee dashboard

The `TicketAuditLog` contains all rejection events, but there is no UI showing employees their penalty history over time. A timeline view (rejection → which ticket → score impact) would make the scoring system transparent and give employees actionable feedback rather than just a final number. All the data is already present; this is a pure frontend addition.

### 4. PWA with push notifications

Adding a `manifest.json` and service worker would allow the app to be installed on employees' home screens and receive push notifications for `immediate_interrupt` tickets even when the browser is closed. Combined with SSE, this fully covers the "interrupt" surface for mobile-primary household workers.
