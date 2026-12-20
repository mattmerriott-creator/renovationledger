# RenovationLedger

Project tracking for real estate investors. Rehabs and new builds, single family and multi family. Budget, transactions, draws, comps, lender-ready reports.

Note: the project folder is still named `buildledger` locally (that was the working name during the build). The app, domain, and all user-facing branding are RenovationLedger — only the folder path is unchanged. Rename the folder yourself later if you want the path to match; nothing in the code depends on the folder's name.

## Run it

```bash
cd ~/buildledger
npm install
npm run dev
```

Open http://localhost:3000. Create an account on the signup page. All data lives in `buildledger.db` (SQLite) in this folder. Back that file up and you have backed up everything.

## Live comps

Zillow retired its public comps API, so live sold comps come from RentCast (same public-record/MLS data, pulled by distance from the project address). Every comp links to its Zillow page for verification.

1. Get a free key at https://app.rentcast.io/app/api (50 lookups a month free)
2. Copy `.env.example` to `.env.local`
3. Set `RENTCAST_API_KEY=your_key`
4. Restart the app

Without a key the comps page shows sample data, clearly labeled. Comps results are cached 24 hours per address to stay inside the free tier.

## Budget calculator

Every project starts from a 19-category default template — delete lines you don't need, add your own (septic, pool, garage, anything). Each line prices two ways: type a flat total, or enter a Qty and Unit cost and it calculates live (1,250 sqft × $4.50, 12 windows × $150). Units: job, sqft, each, lf, sq, sheet, month. Actuals from logged transactions land against each line for budget vs. actual.

## Receipt scanning

Attach a receipt photo or PDF to any transaction. With an `ANTHROPIC_API_KEY` in `.env.local`, the Scan button reads the vendor, date, total, and suggests the budget category (roughly a cent or two per scan, billed to your Anthropic account). Without a key, receipts still attach; you type the fields. Files are stored in `uploads/` and only served to the logged-in owner.

## Photos

Each project has a Photos tab. Tag photos Before / In progress / Finished and caption them. Finished photos are marked for the lender report automatically; toggle any photo in or out.

## Reports

Every project has a Report tab:
- One-page lender report: deal summary, work-completed rundown (your summary plus per-category scope and cost), budget vs. actual, draw schedule, transaction ledger, and property photos. Print or save as PDF from the browser.
- CSV downloads for budget, transactions, and draws.

## API access (paid plans)

Pro accounts can connect an LLM or their own tools under Settings → API access: generate a key (`rl_live_...`, shown once), send it as `Authorization: Bearer <key>` on requests to `/api/v1/...`, revoke it any time. Free accounts see an upgrade notice instead — there's no billing wired up yet, so an admin grants access manually from `/admin/users` (see Paywall below).

Covers projects (list/create/get/update, `POST /api/v1/projects/:id/clone`, `archived: true/false` on update; `arv_source` is `"comps"` or `"manual"`, and sending `arv` alone switches to manual) and, per project, budget items (list/add/update/delete, including renaming via `category`) and transactions (list/add/update — `PATCH /api/v1/projects/:id/transactions/:txId` takes any of `vendor`, `tx_date`, `tx_type`, `payment_method`, plus either `items` to replace the line items or `category` to recategorize them all). Project deletion and photo uploads aren't exposed via the API; those stay UI-only. `lib/api-auth.ts` has the auth/ownership checks shared by every route under `app/api/v1/`.

### Rehab project board API

Each project has a kanban board (`/projects/:id/board`) tied to its budget lines and the 12 rehab phases. The board API is for an agent (e.g. Renovation Rob) and enforces the same rules as the screens (`lib/board.ts`; routes use `lib/board-api.ts`):

- `GET /api/v1/projects/:id/board` — columns with card order, cards (live budgeted/spent per linked line), phases, phase bar, header metrics. `GET /api/v1/boards/portfolio` (`?all=1` adds completed projects).
- `POST /api/v1/projects/:id/board/cards` — create-or-update. Matched by `external_id`, else by `budget_item_id`, so retries never duplicate; 201 created, 200 updated, 409 `duplicate_idempotency_key` if the two point at different cards. Fields: `title`, `phase`, `kind` (work/permit/inspection), `budget_item_id`, `vendor`, `bid_amount`, `start_date`, `due_date`, `waiting_on`, `notes`, `checklist`, `column`.
- `GET/PATCH .../board/cards/:cardId`; `POST .../move` (`column` = id, role such as `in_progress`, or name; optional `position`) returns `warnings` and `invoice_prompt`; `POST .../notes`, `.../photos` (multipart `file`, `kind` before/after, `caption`; or JSON `photo_id`), `.../checklist`, `PATCH .../checklist/:itemId`, `POST/DELETE .../dependencies`, `POST .../transactions` (link an existing transaction).
- `GET/PATCH /api/v1/projects/:id/phases` — `current_phase` (or `null` for automatic), `skip`/`unskip`, `complete`/`reopen`.

API keys can't change budget or invoice amounts (400 `budget_readonly`), turn phase gates on or off or set permit/inspection flags (403 `owner_only`), add permit/inspection cards for a phase the owner hasn't flagged (403 `permit_not_flagged`), or edit columns. Every agent change is logged on the card with the key's name.

### Deal CRM (paid plans)

`/crm` is a seller-lead pipeline: property facts (address, type, beds/baths/sqft, lot, year built, condition), contact name/phone/email, lead source, asking price and ARV (with the ARV − asking spread worked out). Leads start in **Lead** and move through **Contacted → Property walked → Contract sent → Contract won → Closed**, or **Not interested** from any stage. Drag cards between columns, or open a lead to edit it, move it and add notes.

**Closing hand-off:** when a deal reaches Closed (dragged on the pipeline or moved on the lead page), the app offers *Start rehab → open board*: it creates the project (address, property facts, ARV, asking price as purchase price) or reuses the linked one, sets it Active with today as the start date, sets up its rehab board, and opens it. A won deal can also do *Close deal & start rehab* in one step, or *Create project only* (stays in Planning). Once started, the lead links straight to its board. Free accounts see an upgrade notice; rules live in `lib/crm.ts`, stage names in `lib/crm-stages.ts`.

Everything is readable and writable by an agent, two ways, with the same `rl_live_...` key:

- REST: `GET /api/v1/crm` (stages with counts/totals, every lead), `GET/POST /api/v1/crm/leads` (`?stage=`, `?q=`, `?limit=`; POST is idempotent by `external_id`: 201 created, 200 updated), `GET/PATCH/DELETE /api/v1/crm/leads/:leadId` (PATCH any field; `stage` moves it), `POST .../move` (`stage` key or name, optional 0-based `position`), `POST .../notes` (`body`), `POST .../convert` (creates a linked project; `{"start": true}` also makes it Active), `POST .../start-rehab` (the closing hand-off: marks the lead Closed and pushes it into the renovation workflow, returns `project_id` and `board_url`; safe to repeat). Money fields take numbers or text like `"$185,000"` / `"185k"`.
- MCP: `POST /api/mcp` (Streamable HTTP, stateless JSON, header `Authorization: Bearer rl_live_...`). Tools: `crm_pipeline`, `crm_list_leads`, `crm_get_lead`, `crm_create_lead`, `crm_update_lead`, `crm_move_lead`, `crm_add_note`, `crm_delete_lead`, `crm_start_rehab`, `crm_convert_to_project`. Rule errors come back as tool errors (`isError: true`) the model can read and fix.

Every agent change is written to the lead's activity log under the API key's name.

### Income property analysis (commercial, paid plans)

Mark a project **Commercial (income property)** and its Analysis tab becomes an underwriting model for unit-based properties: self storage, RV / mobile home parks, apartments (5+). Start from a blank template (Self storage, RV / MHP, Apartments, or Blank); every row is a suggestion you can rename, delete or add to.

- **Unit mix:** units, paying today, avg rent paid, street and market rent per type (a restaurant or shop lease can be a 1-unit type).
- **Income by year:** as-is (trailing-12 actual, or from today's paying units), then occupancy % and street/market rents per hold year, rent growth, other income.
- **Expenses:** each line fixed $/yr (grows with expense growth) or % of income; a blank basis carries the as-is figure or ratio forward.
- **Financing (optional):** any number of loans, amortizing or interest-only, with IO months; year-end balances.
- **Investors (optional):** any number, each with a contribution, share of cash flow and share of profit at sale. Whatever they don't fund, the principal does, so no-investor and 100%-investor-funded deals both work.
- **Results:** pro forma by year (NOI, debt service, cash flow, DSCR, break-even occupancy, cash-on-cash, value at cap rate, loan balance), sources and uses, and the sale (capital back first, then the profit split) with each party's profit, equity multiple, IRR and simple average return.

The math lives in `lib/income-model.ts` (pure, runs in the browser too) and is tested against a real storage deal in `tests/fixtures/wagoner.ts`. Saving the analysis also sets the project's purchase price and closing costs. Capex can come from the project's rehab budget.

An **At a glance** panel at the top recalculates as you type. It shows:

- the headline numbers: cash-on-cash (Year 1 and the average over the hold), your IRR and equity multiple, the lowest DSCR, break-even occupancy, equity at sale, and occupancy today
- charts of where the income goes, cash-on-cash by party, occupancy against break-even, equity build-up, and amortization over the full loan term
- in the Sale section, a chart of what each party gets back

Every chart has hover tooltips and a table view.

**Import / export:** the Notes section exports the whole analysis as a `.json` file, and imports one, replacing the current inputs until you Save. A new commercial project's template picker can also start from an imported file. Use it to copy a deal between projects or keep a starting template.

## Going live

1. Push this folder to GitHub
2. Deploy anywhere that runs Node with a persistent disk (Railway, Render, Fly.io, or a $6/mo DigitalOcean droplet). Vercel will NOT work as-is because SQLite needs a disk that persists.
3. Set `SITE_URL=https://yourdomain.com` in the environment so SEO tags and the sitemap use the real domain
4. Submit the sitemap in Google Search Console

## Paywall (when ready)

The pieces are already in place:
- Every user has a `plan` column in the database, currently `'free'`
- API access (above) already gates on `plan !== 'free'` — until Stripe is wired up, an admin flips a user to `pro` from the Plan column on `/admin/users`
- Add Stripe Checkout: on successful subscription webhook, set `plan = 'pro'`
- Gate project creation in `lib/actions.ts` (`createProject`) on the plan

## Stack

Next.js 15 (App Router, server actions), SQLite via better-sqlite3, no other services. Auth is email + password (scrypt-hashed) with 30-day session cookies. Design follows the Spaciaz design system.
