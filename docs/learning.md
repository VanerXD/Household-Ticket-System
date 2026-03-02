# LEARNING.md
## Architecture Decisions, Tradeoffs, Challenges & Reflections

---

## Compliance Audit (February 28, 2026)

A full line-by-line audit was conducted against every requirement in `CLAUDE.md`. All 13 sections passed with no deviations:

| Section | Status |
|---|---|
| User Roles & RBAC | ✅ Server-side enforcement on every mutation and service call |
| Ticket Lifecycle | ✅ All transitions correct, closed is terminal, rejection path tracked |
| Evidence Rules | ✅ Photo validation on needs_review, before+after enforced for inspections |
| Severity Levels | ✅ Color coding, multipliers, deadlines, InterruptAlert overlay |
| Scoring Model | ✅ Pure function with severity multipliers. Both employee dashboard and weekly report call `computeScore()` from the domain package — single source of truth |
| Recurring Tasks | ✅ Templates, daily cron, skip logic, native `Role[]` Postgres array |
| Data Models | ✅ All 8 models, no cascade delete on audit log, specialty display-only |
| Architecture Principles | ✅ Thin routes, TicketTransitionError, audit on every transition |
| Tech Stack | ✅ React/TS/Tailwind, Express/Prisma, JWT+RevokedToken, Vitest |
| Bilingual UI | ✅ EN/ES i18n, icon cards, color coding, InterruptAlert, vibrate |
| Project Structure | ✅ All expected files and directories present |
| Dummy Users | ✅ All 6 users with correct roles and credentials |
| Chat Interface | ✅ 4 tools, role-scoped, bilingual, Haiku model |

52 domain unit tests all pass (ticketStateMachine: 20, scoringEngine: 24, repeatIssueDetector: 8).

---

## Stack Overview & Rationale

### Monorepo — pnpm Workspaces
Three packages: `apps/api`, `apps/web`, `packages/domain`. The domain package is pure TypeScript with zero framework dependencies — it exports the state machine, scoring engine, and repeat-issue detector. This enforces a hard boundary between business logic and infrastructure. Any framework can call it; none can corrupt it.

**Tradeoff:** pnpm monorepos require careful version pinning across environments. We hit multiple deployment failures because `npm install -g pnpm` installs the latest major version, and pnpm v10 has a `URLSearchParams` bug (`ERR_INVALID_THIS`) on certain Node.js versions used by Vercel and Railway. **Solution:** switch to `npx pnpm@8` in all build commands, which is self-contained and bypasses the global install + corepack conflict entirely.

---

### Backend — Express + TypeScript (not Next.js / Fastify)
Express is explicit and low-magic. For a system with strict RBAC middleware chains and an audit log on every mutation, it's easier to reason about request flow than with framework conventions. Fastify would also work but Express has broader ecosystem familiarity.

**Thin routes pattern:** routes validate input with Zod and delegate to services. No business logic in route handlers. Services orchestrate DB calls and domain functions. Domain functions are pure.

---

### Database — PostgreSQL 16 + Prisma ORM
PostgreSQL was chosen for native array columns (`Role[]` on `RecurringTemplate.assignedRoles`) and strong relational integrity. A `Json` field or join table would have worked but a native Postgres array is the cleaner model — Prisma handles it transparently.

Prisma was chosen over raw SQL for its type-safe query builder and migration system. **Key lesson:** migration files must be committed to the repo. If `.gitignore` excludes `prisma/migrations/`, `prisma migrate deploy` in production finds nothing and exits without error — silently leaving the schema unapplied.

---

### Auth — JWT + `RevokedToken` DB Table (no Redis)
JWT is stored in an **httpOnly cookie** (not localStorage) to protect against XSS. On logout, the token's `jti` claim is written to `RevokedToken`. Every authenticated request checks this table.

**No Redis:** Redis adds infrastructure complexity and cost for a small household system. A Postgres table with a daily cleanup cron is sufficient.

**Critical cross-origin issue:** when the frontend (Vercel) and API (Railway) are on different domains, cookies with `SameSite=Lax` are blocked by browsers on cross-origin requests. Every authenticated API call returned 401, which triggered the axios interceptor to clear localStorage and redirect to `/login` — causing the "flicker then logout" bug. **Fix:** `SameSite=None; Secure` in production.

---

### File Storage — Cloudinary with Base64 Fallback
Initially designed for AWS S3 / Cloudflare R2 / MinIO (Docker locally). Switched to Cloudinary on user request. Cloudinary's free tier is sufficient, the SDK is simpler (no presigned URLs, no bucket config), and URLs are public CDN links by default. The `s3Key` field in `TicketPhoto` now stores the Cloudinary `public_id` — the field name is a minor inaccuracy but schema migrations have a cost, so it was left as-is.

A fallback was added: when `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are all empty, photos are base64-encoded and stored as `data:image/jpeg;base64,...` directly in the `TicketPhoto.url` column. The frontend renders data URLs identically to CDN URLs. This removes the hard dependency on an external service for local dev and bare deployments.

**Critical bug fixed:** `PhotoUpload.tsx` was manually setting `Content-Type: multipart/form-data` on the Axios request. This stripped the `boundary` parameter that multer requires to parse the multipart body (`multipart/form-data; boundary=----XYZ`). The result was multer receiving a malformed request and rejecting every upload silently. Fix: remove the manual header entirely — Axios sets the correct Content-Type with boundary automatically when passed a `FormData` object.

---

### Frontend — React + Vite (not Next.js)
This is a pure SPA — no server-side rendering needed. Vite gives fast HMR in development. `@tanstack/react-query` handles server state (caching, invalidation, loading states). `react-i18next` with `LanguageDetector` handles EN/ES switching with localStorage persistence.

**SPA routing on Vercel:** Vercel serves `index.html` for all routes via the `rewrites` rule in `vercel.json`. Without this, direct navigation to `/report` returns a 404.

---

### Real-time — SSE (not Socket.io)
`immediate_interrupt` tickets trigger a full-screen overlay on the employee dashboard. SSE (Server-Sent Events) is unidirectional server→client, which is all we need. Socket.io is bidirectional and adds a dependency. Per the spec: no Socket.io.

---

### Deployment — Railway (API) + Vercel (Frontend)

**Railway** runs the Express API and a managed PostgreSQL instance. The `railway.json` `startCommand` runs `prisma migrate deploy` before starting the server — this ensures schema is always up to date on deploy without a manual step.

**Vercel** hosts the React SPA. `VITE_API_URL` must be set in Vercel environment variables and must include the full `https://` prefix — without it, axios treats the value as a relative path and prepends the Vercel domain.

**Watch paths on Railway:** by default Railway only watched `apps/api/**`. Changes to `package.json` or `railway.json` at the repo root did not trigger redeploys. Setting watch path to `**` fixes this.

---

## Challenges & Lessons Learned

| Challenge | Root Cause | Fix |
|---|---|---|
| pnpm `ERR_INVALID_THIS` on Vercel/Railway | pnpm v10 bug with Node.js `URLSearchParams` | Use `npx pnpm@8` in build commands |
| `packageManager` field conflicts with build | Corepack intercepts `pnpm` command, overrides global install | Remove `packageManager` field; let npx handle it |
| Seed data duplicating on every restart | Templates and tickets used `create` not `upsert` | Added `count()` guard — skip if already seeded |
| Login succeeds then immediately logs out | `SameSite=Lax` blocks cross-origin cookies | Changed to `SameSite=None; Secure` in production |
| `VITE_API_URL` treated as relative path | Missing `https://` prefix in Vercel env var | Add protocol to env var value |
| Prisma migrations not found in production | `prisma/migrations/` was in `.gitignore` | Removed from `.gitignore`, committed migration files |
| `bcryptjs` not available at seed runtime | Listed as `devDependency`, excluded in production | Moved to `dependencies` |
| `tsx` not available at seed runtime | Same as above | Moved to `dependencies` |
| API env vars missing on Railway | Postgres plugin not linked to API service | Linked plugin via Railway Variables tab |
| Railway not auto-deploying on push | Watch paths set to `apps/api/**` only | Changed to `**` |
| dotenv not finding `.env` in monorepo | CWD when `tsx` runs from `apps/api` is not repo root | Copied `.env` to `apps/api/.env` |
| Railway deploys taking 4+ minutes | `npx prisma db seed` in start command ran bcrypt on every deploy | Removed seed from start command; seed is a one-time manual step |
| Photo upload silently failing | `Content-Type: multipart/form-data` set manually, stripping the boundary parameter multer needs | Removed manual header; Axios sets it correctly with boundary when passed FormData |
| Employee couldn't see tickets created for them | Ticket created without `assignedUserId` (unassigned) — employees only see tickets assigned to their ID | Employee dashboard simplified to show all assigned tickets in a flat list; unassigned tickets remain authority-visible only |
| Prisma client relations unknown on Railway at runtime | New schema relations (e.g. `ChecklistItem`, `TicketChecklistItem`) exist in `schema.prisma` and migrations run, but `prisma generate` is not called on Railway unless explicitly added to the build command — so the deployed client silently lacks the relation and throws at runtime | Added `npx prisma generate` to `railway.json` `buildCommand`; also refactored `generateTicketForTemplate` to accept data directly instead of re-fetching with `include: { checklistItems }` |
| Employee "Submit Report" error showing raw i18n key | `description: z.string().min(1)` rejected empty string (employees skip optional notes); error message used `t('ticket.createError') \|\| fallback` but `t()` always returns a truthy string (the key itself) so the fallback never ran | Changed Zod schema to `z.string().default('')`; replaced broken i18n fallback with a plain string error message |
| Chatbot required user ID for employee score lookup | `get_employee_score` tool expected a `userId` parameter; managers naturally type names ("What's Rosa's score?") not internal IDs | Added `userName` parameter; tool resolves name → ID via `prisma.user.findFirst({ where: { name: { contains: ..., mode: 'insensitive' } } })` |
| Deleted recurring task remained visible in Recurring tab | `getTemplates()` fetched all templates regardless of `isActive`; soft-delete (`isActive: false`) was set but not filtered | Added `where: { isActive: true }` to `getTemplates()`; DELETE ticket route now also deactivates template when `recurringTemplateId` is set; `useDeleteTicket` invalidates both `tickets` and `templates` cache keys |
| Employee score gauge always empty | `GET /api/scores/:userId` only returned stored `ScoreRecord`; nothing wrote one unless `POST /api/scores/compute` was explicitly called | Modified the GET endpoint to call `computeAndSaveScore()` for the current week before returning — score is now always up to date on dashboard load |
| Voice memo not visible in manager ticket popup | `AuthorityDashboard.tsx` rendered photos but had no audio player element; `voiceMemoUrl` was present on the ticket object but never rendered | Added `<audio src={selectedTicket.voiceMemoUrl} controls />` after the photo grid in the ticket detail modal |

---

## Scoring Model Reflections

The original 40/30/20/10 weighting (Quality → Consistency → Speed → Volume) was correct in intent but opaque in practice — employees couldn't understand why their score was what it was, and managers couldn't explain it either. The model was simplified to a flat-penalty system: base 100, −10 per rejection, −5 per skip, −3 per late day, +5 perfect bonus. The scoring engine remained a pure function and test count grew from 47 to 52. The key lesson: a scoring model that no one understands provides no behavioral incentive — transparency matters more than mathematical sophistication at this scale.

### Scoring Formula — Unified via `computeScore()`

An audit revealed that `reports.ts` had duplicated the scoring logic with its own inline formula. Both surfaces now call `computeScore()` from the domain package — one formula, one place to change. The weekly report's "Score Impact" column is `computeScore().total − 100` (net change for the period). `dueAt` support was added to `TicketHistory` so the engine respects explicit due dates when computing lateness, rather than always using `createdAt + DEADLINE_MS[severity]`.

---

## UI Iteration Notes

### Employee Dashboard — Simplified to Flat List
The original employee dashboard grouped tasks into frequency columns (daily, weekly, monthly, one-time). This added visual complexity that didn't help low-literacy users. Replaced with a single flat list sorted by urgency (immediate_interrupt → needs_fix_today → minor) then nearest deadline. A "Today only" toggle filters to tasks due today or urgent severity. Simpler = faster to scan on a phone.

### Authority Dashboard — Click-to-Detail Modal
The ticket table previously required navigating to a separate page to see full ticket info and photos. Added an inline modal: clicking any row opens a panel with the full description, all metadata, photo grid with type labels (before/after/completion), and action buttons (Close/Reject/Delete). Action buttons in the table itself use `stopPropagation` so they still work without opening the modal.

### Weekly Report — Simplified Penalty Columns
The employee breakdown table previously showed "Quality Pen.", "Consist. Pen.", "Total Pen." columns tied to the old scoring model. Updated to show Rejected, Skipped, Late Days, Bonus, and Score Impact — each count shows the deduction inline (e.g. "2 (−20)") so the connection between events and points is immediate.

### Voice Memos — Browser MediaRecorder API
Employees can attach an optional voice recording to any ticket. Recording uses the browser-native `MediaRecorder` API (`navigator.mediaDevices.getUserMedia({ audio: true })`), which requires no SDK and works on all modern mobile browsers — important for low-literacy household workers who may find typing difficult. The voice blob is uploaded as a separate step after the ticket is created (to get the ticket ID first), then stored as a base64 data URL in `Ticket.voiceMemoUrl`. Managers see an inline `<audio>` player in the ticket detail modal. The same recording UI is available both when creating a new ticket and while a ticket is `in_progress`, so employees can add context before submitting for review.

---

## What Would Change at Larger Scale

- **Redis** for token revocation (DB lookup on every request doesn't scale to thousands of concurrent users)
- **Job queue** (BullMQ) instead of node-cron for recurring task generation — cron is unreliable across multiple server instances
- **Signed Cloudinary URLs** for private photos instead of public CDN links
- **Pagination** on ticket list endpoints — currently returns all tickets
- **Separate read models** for reports instead of ad-hoc aggregation queries
- **Object store for voice memos** (S3/Cloudflare R2) — currently stored as base64 data URLs in the `Ticket.voiceMemoUrl` column; a 1-minute recording at 128 kbps ≈ 1 MB base64, which adds up quickly in a busy household
