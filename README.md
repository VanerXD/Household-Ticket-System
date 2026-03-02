# Household Accountability & Inspection System

A production-quality enforcement and accountability system for a private household. Tracks recurring and one-off tasks (tickets), enforces explicit lifecycle transitions, requires photo evidence for completion, and scores domestic employees on a flat-penalty model.

---

## Live Deployment

| Service | URL |
|---|---|
| Frontend | https://household-ticket-system.vercel.app |
| API | https://api-production-36376.up.railway.app |

**Demo logins:**

| Name | Role | Email | Password |
|---|---|---|---|
| Maria | mother (admin) | maria@house.local | maria123 |
| Carlos | father (oversight) | carlos@house.local | carlos123 |
| Rosa | employee (housekeeper) | rosa@house.local | rosa123 |
| Miguel | employee (handyman) | miguel@house.local | miguel123 |
| Luis | employee (cook) | luis@house.local | luis123 |
| Ana | employee (pool) | ana@house.local | ana123 |

---

## Functionality

### Roles

| Role | Capabilities |
|---|---|
| `mother` | Create/close tickets, all reports, full admin |
| `father` | Close tickets, oversight view |
| `employee` | Create tickets, transition to `needs_review`, view own score |

Employees can never close a ticket. RBAC is enforced server-side on every route and service call.

---

### Ticket Lifecycle

```
Open → In Progress → Needs Review → Closed
                   ↗ (Rejected: penalty applied, sent back to In Progress)
Recurring only: Open → Skipped / In Progress → Skipped
```

- **Closed is terminal.** No reopening. If the same issue recurs, a new ticket is created.
- **Rejection** (`needs_review → in_progress`) triggers a quality penalty on the assigned employee.
- **Skipping** requires an authority role and applies a consistency penalty.

---

### Evidence Requirements

- Every ticket completion requires **at least one photo** before transitioning to `needs_review`.
- **Inspection tickets** (`isInspection: true`) require both a `before` photo and an `after` photo.
- The API rejects the transition with a descriptive error if required photos are missing — never a generic 500.

---

### Voice Memos

- Employees can optionally attach a voice recording to any ticket assigned to them.
- Recording is available when creating a new ticket or while a ticket is `in_progress`.
- Audio is stored as a base64 data URL in `Ticket.voiceMemoUrl` (same pattern as the photo fallback — no external service required).
- Managers see an inline audio player in the ticket detail modal.

---

### Severity Levels

| Level | Color | Behavior |
|---|---|---|
| `minor` | Green | Normal flow, 48h deadline |
| `needs_fix_today` | Yellow | Pinned to top of employee dashboard, 8h deadline |
| `immediate_interrupt` | Red | Full-screen overlay + vibration on employee UI, 2h deadline, authority-only assignment |

---

### Scoring Model

Each employee starts at **100** per period. Penalties scale with severity:

| Event | Points |
|---|---|
| Work rejected (needs_review → in_progress) | −10 × severity |
| Recurring task skipped | −5 × severity |
| Task submitted late | −3 × severity per day |
| Perfect period (zero violations) | +5 bonus |

**Severity multipliers:** minor = 1×, needs_fix_today = 2×, immediate_interrupt = 4×

`total = 100 − Σ(rejections × 10 × sev) − Σ(skips × 5 × sev) − Σ(daysLate × 3 × sev) + bonus`

Scores can go negative — no floor. Both the employee dashboard score and the weekly report "Score Impact" column use the same `computeScore()` function from the domain package — one formula, comparable numbers everywhere. The score is recomputed live on every dashboard load. The scoring engine is a pure TypeScript function with zero framework imports — fully unit-tested (52 passing tests).

---

### Recurring Tasks

- Templates define: name, description, frequency (`daily | weekly | monthly | custom`), assigned roles, severity, area, category.
- A daily cron job at 06:00 UTC generates ticket instances automatically.
- Skipping must be explicitly actioned by an authority — unactioned overdue instances surface in the weekly report.
- Templates are managed by authority roles only.

---

### Weekly Report (Authority Only)

- Summary: Open / In Progress / Closed / Skipped / Reopened ticket counts
- Per-employee breakdown: completions, rejections (−10 ea), skips (−5 ea), late days (−3/day), bonus, net score impact
- Repeat issues: tickets in the same area + category as one closed within the last 7 days
- Trends & patterns: overdue tickets, employees with zero completions, most penalized employee, problem area hot spots

---

### Bilingual UI (EN / ES)

- All UI copy uses `react-i18next` — no hardcoded English strings in JSX
- Language preference persisted to `localStorage`
- Employee dashboard: large icon cards, color strip per severity, score gauge — no dense tables
- Authority dashboard: sortable table with filters, click-row detail modal (description + photos), team tab, scores tab
- Employee dashboard: flat sorted list (urgency → deadline), "Today only" toggle
- `immediate_interrupt` triggers a full-screen `<InterruptAlert>` overlay with `navigator.vibrate`

---

### AI Chat Interface

Bilingual chat powered by `@anthropic-ai/sdk`. Supports four tools:

| Tool | Roles |
|---|---|
| `create_ticket` | All (employees cannot set `immediate_interrupt`) |
| `update_ticket_status` | Employees: `needs_review` only. Authority: all transitions |
| `get_weekly_report` | Authority only |
| `get_employee_score` | Authority: any user. Employees: own score only |

Each tool re-verifies the caller's role server-side. Responses are brief human summaries, never raw DB records.

---

## Full Stack Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Vercel (SPA)                          │
│  React 18 + TypeScript + Vite + Tailwind CSS                │
│  @tanstack/react-query  react-i18next  react-router-dom     │
│  Axios (withCredentials) → JWT httpOnly cookie              │
└────────────────────────┬────────────────────────────────────┘
                         │ HTTPS (cross-origin, SameSite=None)
┌────────────────────────▼────────────────────────────────────┐
│                    Railway (API)                              │
│  Node.js + Express + TypeScript                             │
│                                                             │
│  Middleware chain:                                          │
│    authenticate() → JWT verify + RevokedToken DB check      │
│    requireRole()  → RBAC factory, 403 on failure           │
│                                                             │
│  Routes (thin — Zod validation only):                       │
│    /api/auth      /api/tickets    /api/photos               │
│    /api/recurring /api/scores     /api/reports  /api/chat   │
│                                                             │
│  Services (business logic):                                 │
│    ticketService   photoService   recurringService          │
│    scoringService  chatService                              │
│                                                             │
│  Domain package (pure functions, zero framework imports):   │
│    ticketStateMachine  scoringEngine  repeatIssueDetector   │
│                                                             │
│  Cron jobs:                                                 │
│    recurringCron (daily 06:00) — generate ticket instances  │
│    tokenCleanupCron (daily 02:00) — purge expired JWTs      │
└────────────┬──────────────────────────┬─────────────────────┘
             │                          │
┌────────────▼────────┐     ┌───────────▼──────────────────────┐
│  PostgreSQL 16       │     │  Photo storage (two modes)        │
│  (Railway managed)   │     │                                   │
│                      │     │  Cloudinary (if env vars set):    │
│  8 models:           │     │    upload_stream → CDN URL stored │
│  User                │     │                                   │
│  Ticket              │     │  Base64 fallback (default):       │
│  TicketPhoto         │     │    data:image/jpeg;base64,...     │
│  TicketAuditLog*     │     │    stored in TicketPhoto.url      │
│  RecurringTemplate   │     └───────────────────────────────────┘
│  RecurringInstance   │
│  ScoreRecord         │     ┌──────────────────────┐
│  RevokedToken        │     │  Anthropic API       │
│                      │     │  claude-sonnet-4-6   │
│  * immutable forever │     │  (chat interface)    │
│    no cascade delete │     └──────────────────────┘
└─────────────────────┘
```

### Key Design Decisions

**Monorepo (pnpm workspaces):** Three packages — `apps/api`, `apps/web`, `packages/domain`. The domain package is framework-free and fully unit-testable in isolation.

**Pure domain logic:** `ticketStateMachine`, `scoringEngine`, and `repeatIssueDetector` have zero imports from Express, Prisma, or any framework. Business rules live here; infrastructure is kept out.

**No Redis:** Token revocation uses a `RevokedToken` Postgres table with a daily cleanup cron. Sufficient for household scale, removes an entire infrastructure dependency.

**No Socket.io:** Real-time `immediate_interrupt` alerts use SSE (Server-Sent Events) — unidirectional server→client push is all that's needed.

**JWT + httpOnly cookie:** Protects against XSS. `SameSite=None; Secure` in production allows cross-origin requests between Vercel and Railway.

**Audit log immutability:** `TicketAuditLog` has no cascade delete and no soft-delete. Every state change is permanently recorded.

---

## Project Structure

```
/
├── apps/
│   ├── api/src/
│   │   ├── config/env.ts          # Zod env validation at startup
│   │   ├── middleware/            # auth.ts, rbac.ts
│   │   ├── routes/                # auth, tickets, photos, recurring, scores, reports, chat
│   │   ├── services/              # ticketService, photoService, scoringService, recurringService, chatService
│   │   ├── jobs/                  # recurringCron.ts, tokenCleanupCron.ts
│   │   └── lib/                   # prisma.ts
│   └── web/src/
│       ├── i18n/                  # en.json, es.json
│       ├── api/client.ts          # Axios instance with JWT interceptor
│       ├── hooks/                 # useTickets, useScore
│       ├── components/            # SeverityBadge, StatusChip, PhotoUpload, InterruptAlert
│       ├── pages/                 # LoginPage, EmployeeDashboard, AuthorityDashboard, WeeklyReport, ChatPage
│       └── contexts/AuthContext.tsx
├── packages/domain/src/
│   ├── ticketStateMachine.ts      # Pure state machine, TicketTransitionError
│   ├── scoringEngine.ts           # Pure scoring function, flat-penalty model
│   ├── repeatIssueDetector.ts     # Pure repeat-issue detection, 7-day window
│   └── __tests__/                 # 52 Vitest unit tests (all passing)
├── prisma/
│   ├── schema.prisma              # 8 models, 5 enums
│   ├── migrations/                # Committed migration files
│   └── seed.ts                    # 6 users, 2 templates, 5 sample tickets
├── docs/
│   ├── architecture.md            # Design decisions, tradeoffs, scaling notes
│   ├── learning.md                # Lessons learned, challenges, UI iteration notes
│   └── META_PROMPT.md             # Claude Code initialization prompt
├── CLAUDE.md                      # Project spec and domain rules
├── railway.json                   # Railway build + deploy config
├── vercel.json                    # Vercel build + SPA rewrites
└── docker-compose.yml             # PostgreSQL 16 + MinIO (local dev)
```

---

## Local Development

```bash
# Prerequisites: Docker Desktop running, Node.js 18+, pnpm

pnpm install

# Start Postgres + MinIO
docker-compose up -d

# Run migrations and seed
pnpm db:migrate
pnpm db:seed

# Start API (:4000) and Web (:5173) with hot reload
pnpm dev

# Run domain unit tests (52 tests)
pnpm test
```

**Environment variables** — copy `.env.example` to `.env` and fill in:
- `DATABASE_URL` — Postgres connection string
- `JWT_SECRET` — 32+ char random string
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` — optional; if set, photos are uploaded to Cloudinary. If absent, photos are stored as base64 data URLs in the database.
- `ANTHROPIC_API_KEY` — from console.anthropic.com (required for chat interface)
