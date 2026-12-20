import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { DEFAULT_BUDGET_TEMPLATE } from "./budget";
import { REHAB_PHASES } from "./phases";

const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), "buildledger.db");

let db: Database.Database;

function getDb(): Database.Database {
  if (!db) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new Database(dbPath);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    migrate(db);
  }
  return db;
}

function migrate(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      plan TEXT NOT NULL DEFAULT 'free',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      zip TEXT NOT NULL,
      property_type TEXT NOT NULL DEFAULT 'single_family',
      strategy TEXT NOT NULL DEFAULT 'rehab',
      status TEXT NOT NULL DEFAULT 'planning',
      purchase_price REAL NOT NULL DEFAULT 0,
      arv REAL NOT NULL DEFAULT 0,
      loan_amount REAL NOT NULL DEFAULT 0,
      lender_name TEXT NOT NULL DEFAULT '',
      units INTEGER NOT NULL DEFAULT 1,
      beds REAL NOT NULL DEFAULT 0,
      baths REAL NOT NULL DEFAULT 0,
      sqft INTEGER NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL DEFAULT '',
      target_end_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS budget_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      sort INTEGER NOT NULL DEFAULT 0,
      parent_id INTEGER
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      tx_date TEXT NOT NULL,
      vendor TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      tx_type TEXT NOT NULL DEFAULT 'expense',
      amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS transaction_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS draws (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      draw_number INTEGER NOT NULL,
      date_requested TEXT NOT NULL DEFAULT '',
      date_funded TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'requested',
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL DEFAULT '',
      caption TEXT NOT NULL DEFAULT '',
      phase TEXT NOT NULL DEFAULT 'progress',
      in_report INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS comps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      address TEXT NOT NULL,
      price REAL NOT NULL DEFAULT 0,
      beds REAL NOT NULL DEFAULT 0,
      baths REAL NOT NULL DEFAULT 0,
      sqft INTEGER NOT NULL DEFAULT 0,
      distance_miles REAL NOT NULL DEFAULT 0,
      sold_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS holding_cost_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      monthly_amount REAL NOT NULL DEFAULT 0,
      sort INTEGER NOT NULL DEFAULT 0
    );

    -- A user-issued credential for the REST API (paid-plan feature). Only
    -- a salted hash of the key is stored; the raw key is shown once, at
    -- creation, and never persisted.
    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT '',
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_photos_project ON photos(project_id);
    CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
    CREATE INDEX IF NOT EXISTS idx_budget_project ON budget_items(project_id);
    CREATE INDEX IF NOT EXISTS idx_tx_project ON transactions(project_id);
    CREATE INDEX IF NOT EXISTS idx_draws_project ON draws(project_id);
    CREATE INDEX IF NOT EXISTS idx_comps_project ON comps(project_id);
    CREATE INDEX IF NOT EXISTS idx_tx_items_tx ON transaction_items(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_holding_project ON holding_cost_items(project_id);
    CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);
  `);

  addColumnIfMissing(db, "transactions", "receipt_file", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "transactions", "receipt_name", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "transactions", "payment_method", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "projects", "completed_summary", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "budget_items", "qty", "REAL NOT NULL DEFAULT 0");
  const unitAdded = addColumnIfMissing(db, "budget_items", "unit", "TEXT NOT NULL DEFAULT 'job'");
  addColumnIfMissing(db, "budget_items", "unit_cost", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "budget_items", "parent_id", "INTEGER");

  // Loan details and exit-strategy fields (flip vs BRRRR), added for the
  // deal-analysis feature. All default to 0/'' so existing projects load fine.
  addColumnIfMissing(db, "projects", "exit_strategy", "TEXT NOT NULL DEFAULT 'flip'");
  addColumnIfMissing(db, "projects", "loan_type", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "projects", "loan_term_months", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "interest_rate", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "points", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "down_payment", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "purchase_closing_costs", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "realtor_fee_pct", "REAL NOT NULL DEFAULT 6");
  addColumnIfMissing(db, "projects", "selling_closing_costs", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "refinance_ltv_pct", "REAL NOT NULL DEFAULT 75");
  addColumnIfMissing(db, "projects", "refinance_closing_costs", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "exit_date", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "projects", "monthly_rent", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "monthly_operating_expenses", "REAL NOT NULL DEFAULT 0");
  // Split out for lender-style DSCR (rent ÷ payment + taxes + insurance + HOA).
  // monthly_operating_expenses then holds everything else (management,
  // upkeep, vacancy). Older projects keep their lump sum there.
  addColumnIfMissing(db, "projects", "monthly_taxes", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "monthly_insurance", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "monthly_hoa", "REAL NOT NULL DEFAULT 0");
  // Archived projects drop off the dashboard and out of portfolio totals but
  // keep their status, so restoring one puts it back exactly as it was.
  addColumnIfMissing(db, "projects", "archived", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "refinance_rate", "REAL NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "refinance_term_months", "INTEGER NOT NULL DEFAULT 360");

  // ARV source: "comps" sets ARV to the comps' average $/sqft × the
  // property's sqft; "manual" uses the number typed in. comps_avg_ppsf is the
  // average saved by the comps page (it's the only place that fetches live
  // comps), so ARV can be worked out without calling the comps API again.
  const arvSourceAdded = addColumnIfMissing(db, "projects", "arv_source", "TEXT NOT NULL DEFAULT 'manual'");
  addColumnIfMissing(db, "projects", "comps_avg_ppsf", "REAL NOT NULL DEFAULT 0");
  if (arvSourceAdded) {
    // Projects that already have an ARV keep it. Ones without switch to comps.
    db.exec("UPDATE projects SET arv_source = 'comps' WHERE arv = 0");
    // Seed the average from hand-entered comps; the comps page refreshes it
    // (including any live comps) the next time it's opened.
    const avgs = db
      .prepare(
        "SELECT project_id, AVG(ROUND(price * 1.0 / sqft)) ppsf FROM comps WHERE sqft > 0 AND price > 0 GROUP BY project_id"
      )
      .all() as { project_id: number; ppsf: number }[];
    const setAvg = db.prepare("UPDATE projects SET comps_avg_ppsf = ? WHERE id = ?");
    for (const a of avgs) setAvg.run(Math.round(a.ppsf), a.project_id);
    db.exec(
      "UPDATE projects SET arv = ROUND(comps_avg_ppsf * sqft) WHERE arv_source = 'comps' AND comps_avg_ppsf > 0 AND sqft > 0"
    );
  }

  // Created after the column migration above — on a pre-existing database the
  // column doesn't exist until addColumnIfMissing runs, so this index can't
  // live in the CREATE TABLE block that runs first.
  db.exec("CREATE INDEX IF NOT EXISTS idx_budget_parent ON budget_items(parent_id)");

  // One-time backfill: rows created before units existed get the template's
  // default unit for their category. Runs only when the column is first added.
  if (unitAdded) {
    const setUnit = db.prepare("UPDATE budget_items SET unit = ? WHERE category = ?");
    for (const t of DEFAULT_BUDGET_TEMPLATE) setUnit.run(t.unit, t.category);
  }

  // One-time rename: transactions logged as "income" become "return" — a
  // return credits back against project spend instead of being tracked as a
  // separate income bucket. Safe to run every startup; a no-op after the first.
  db.exec("UPDATE transactions SET tx_type = 'return' WHERE tx_type = 'income'");

  // One-time backfill: transactions created before line items existed get a
  // single line item mirroring their own category/description/amount, so
  // budget actuals (which now read from transaction_items) don't go to zero
  // for historical data.
  if (!tableHadRows(db, "transaction_items")) {
    const oldTx = db
      .prepare("SELECT id, category, description, amount FROM transactions")
      .all() as { id: number; category: string; description: string; amount: number }[];
    const insertItem = db.prepare(
      "INSERT INTO transaction_items (transaction_id, category, description, amount) VALUES (?, ?, ?, ?)"
    );
    for (const t of oldTx) {
      if (t.amount !== 0 || t.category || t.description) {
        insertItem.run(t.id, t.category, t.description, t.amount);
      }
    }
  }

  migrateBoard(db);
  migrateCrm(db);
  migrateIncome(db);
}

// Income property analysis (commercial, unit-based). One analysis per
// project, stored as a JSON document validated by lib/income-model.ts.
function migrateIncome(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS income_analyses (
      project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

// Deal CRM (paid feature): one row per seller lead, moved through the
// pipeline stages in lib/crm-stages.ts. Additive only — new tables.
function migrateCrm(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS crm_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      stage TEXT NOT NULL DEFAULT 'lead',
      position INTEGER NOT NULL DEFAULT 0,
      address TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT '',
      zip TEXT NOT NULL DEFAULT '',
      property_type TEXT NOT NULL DEFAULT 'single_family',
      beds REAL NOT NULL DEFAULT 0,
      baths REAL NOT NULL DEFAULT 0,
      sqft INTEGER NOT NULL DEFAULT 0,
      lot_size TEXT NOT NULL DEFAULT '',
      year_built INTEGER NOT NULL DEFAULT 0,
      condition TEXT NOT NULL DEFAULT '',
      contact_name TEXT NOT NULL DEFAULT '',
      contact_phone TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL DEFAULT '',
      asking_price REAL NOT NULL DEFAULT 0,
      arv REAL NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      external_id TEXT,
      project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
      stage_changed_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_crm_leads_user ON crm_leads(user_id, stage, position);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_leads_external_id ON crm_leads(user_id, external_id) WHERE external_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS crm_activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER NOT NULL REFERENCES crm_leads(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT 'user',
      actor_label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_crm_activity_lead ON crm_activities(lead_id, id);
  `);
}

// Rehab project board: status columns, cards, phases, templates. Everything
// here is additive — new tables, plus nullable/defaulted columns on projects,
// photos and users. Nothing touches existing budget, transaction or photo rows.
function migrateBoard(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rehab_phases (
      id INTEGER PRIMARY KEY,
      number INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS phase_template_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      phase_id INTEGER NOT NULL REFERENCES rehab_phases(id),
      title TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      trade_hint TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS phase_template_checklist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      template_item_id INTEGER NOT NULL REFERENCES phase_template_items(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS project_phases (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      phase_id INTEGER NOT NULL REFERENCES rehab_phases(id),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','skipped','completed')),
      permit_needed INTEGER,
      inspection_needed INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (project_id, phase_id)
    );

    CREATE TABLE IF NOT EXISTS board_columns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      role TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS board_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      column_id INTEGER NOT NULL REFERENCES board_columns(id),
      phase_id INTEGER REFERENCES rehab_phases(id),
      kind TEXT NOT NULL DEFAULT 'work' CHECK (kind IN ('work','permit','inspection')),
      title TEXT NOT NULL,
      budget_item_id INTEGER REFERENCES budget_items(id) ON DELETE SET NULL,
      vendor_name TEXT NOT NULL DEFAULT '',
      bid_amount REAL,
      start_date TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      waiting_on TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      external_id TEXT,
      auto_key TEXT,
      invoice_dismissed_at TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_cards_project ON board_cards(project_id);
    CREATE INDEX IF NOT EXISTS idx_cards_column ON board_cards(column_id, position);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_cards_budget_item ON board_cards(project_id, budget_item_id) WHERE budget_item_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_cards_external_id ON board_cards(project_id, external_id) WHERE external_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_cards_auto_key ON board_cards(project_id, auto_key) WHERE auto_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_columns_project ON board_columns(project_id, position);

    CREATE TABLE IF NOT EXISTS card_checklist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id INTEGER NOT NULL REFERENCES board_cards(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_checklist_card ON card_checklist_items(card_id, position);

    CREATE TABLE IF NOT EXISTS card_dependencies (
      card_id INTEGER NOT NULL REFERENCES board_cards(id) ON DELETE CASCADE,
      depends_on_card_id INTEGER NOT NULL REFERENCES board_cards(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (card_id, depends_on_card_id)
    );

    CREATE TABLE IF NOT EXISTS card_transactions (
      card_id INTEGER NOT NULL REFERENCES board_cards(id) ON DELETE CASCADE,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (card_id, transaction_id)
    );

    CREATE TABLE IF NOT EXISTS card_activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id INTEGER NOT NULL REFERENCES board_cards(id) ON DELETE CASCADE,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      meta TEXT NOT NULL DEFAULT '{}',
      actor TEXT NOT NULL DEFAULT 'user',
      actor_label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_activity_card ON card_activities(card_id, id);
  `);

  addColumnIfMissing(db, "projects", "current_phase_id", "INTEGER");
  addColumnIfMissing(db, "projects", "phase_gates_enabled", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "projects", "phases_set_at", "TEXT");
  addColumnIfMissing(db, "projects", "scope_summary", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "photos", "card_id", "INTEGER REFERENCES board_cards(id) ON DELETE SET NULL");
  addColumnIfMissing(db, "users", "phase_templates_seeded", "INTEGER NOT NULL DEFAULT 0");
  db.exec("CREATE INDEX IF NOT EXISTS idx_photos_card ON photos(card_id)");

  const insertPhase = db.prepare(
    "INSERT OR IGNORE INTO rehab_phases (id, number, name, description) VALUES (?, ?, ?, ?)"
  );
  for (const p of REHAB_PHASES) insertPhase.run(p.number, p.number, p.name, p.description);
}

function tableHadRows(db: Database.Database, table: string): boolean {
  const row = db.prepare(`SELECT COUNT(*) c FROM ${table}`).get() as { c: number };
  return row.c > 0;
}

function addColumnIfMissing(db: Database.Database, table: string, column: string, def: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
    return true;
  }
  return false;
}

export default getDb;

// ---- Types ----

export type User = {
  id: number;
  email: string;
  name: string;
  password_hash: string;
  plan: string;
  created_at: string;
};

export type Project = {
  id: number;
  user_id: number;
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  property_type: "single_family" | "multi_family" | "commercial";
  strategy: "rehab" | "new_build";
  status: "planning" | "active" | "complete" | "sold";
  purchase_price: number;
  arv: number;
  arv_source: "comps" | "manual";
  comps_avg_ppsf: number;
  loan_amount: number;
  lender_name: string;
  units: number;
  beds: number;
  baths: number;
  sqft: number;
  start_date: string;
  target_end_date: string;
  notes: string;
  completed_summary: string;
  created_at: string;
  exit_strategy: "flip" | "brrrr";
  loan_type: string;
  loan_term_months: number;
  interest_rate: number;
  points: number;
  down_payment: number;
  purchase_closing_costs: number;
  realtor_fee_pct: number;
  selling_closing_costs: number;
  refinance_ltv_pct: number;
  refinance_closing_costs: number;
  exit_date: string;
  monthly_rent: number;
  monthly_operating_expenses: number; // other expenses: management, upkeep, vacancy
  monthly_taxes: number;
  monthly_insurance: number;
  monthly_hoa: number;
  archived: number; // 0 or 1
  refinance_rate: number;
  refinance_term_months: number;
  current_phase_id: number | null;
  phase_gates_enabled: number; // 0 or 1
  phases_set_at: string | null;
  scope_summary: string;
};

export type HoldingCostItem = {
  id: number;
  project_id: number;
  name: string;
  monthly_amount: number;
  sort: number;
};

export type BudgetItem = {
  id: number;
  project_id: number;
  category: string;
  description: string;
  amount: number;
  sort: number;
  qty: number;
  unit: string;
  unit_cost: number;
  parent_id: number | null;
};

export type Transaction = {
  id: number;
  project_id: number;
  tx_date: string;
  vendor: string;
  category: string;
  description: string;
  tx_type: "expense" | "return";
  amount: number;
  payment_method: string;
  receipt_file: string;
  receipt_name: string;
};

export type TransactionItem = {
  id: number;
  transaction_id: number;
  category: string;
  description: string;
  amount: number;
};

export type Photo = {
  id: number;
  project_id: number;
  filename: string;
  original_name: string;
  caption: string;
  phase: "before" | "progress" | "after";
  in_report: number;
  created_at: string;
  card_id: number | null;
};

export type Draw = {
  id: number;
  project_id: number;
  draw_number: number;
  date_requested: string;
  date_funded: string;
  amount: number;
  status: "requested" | "approved" | "funded";
  notes: string;
};

// key_hash is deliberately left off this type — it's never read back out
// of the database into application code, only matched against on lookup.
export type ApiKey = {
  id: number;
  user_id: number;
  name: string;
  key_prefix: string;
  created_at: string;
  last_used_at: string | null;
};

export type ManualComp = {
  id: number;
  project_id: number;
  address: string;
  price: number;
  beds: number;
  baths: number;
  sqft: number;
  distance_miles: number;
  sold_date: string;
  notes: string;
  created_at: string;
};

// Budget units and the default category template live in lib/budget.ts
// (kept separate so client components can import them without pulling in SQLite).

// ---- Project financial rollup ----

export type ProjectFinancials = {
  budgetTotal: number;
  spentTotal: number;
  returnsTotal: number;
  drawsFunded: number;
  drawsRequested: number;
  allIn: number; // purchase + spent
  allInPctOfArv: number | null;
  budgetRemaining: number;
  spentByCategory: Record<string, number>;
};

export function getProjectFinancials(projectId: number): ProjectFinancials {
  const d = getDb();
  const project = d.prepare("SELECT * FROM projects WHERE id = ?").get(projectId) as Project;
  // Sum only leaf items (rows that are not a group header for other rows) so a
  // group's own stale amount never double-counts alongside its sub-items.
  const budgetTotal = (d.prepare(
    `SELECT COALESCE(SUM(amount),0) t FROM budget_items
     WHERE project_id = ? AND id NOT IN (
       SELECT DISTINCT parent_id FROM budget_items WHERE parent_id IS NOT NULL AND project_id = ?
     )`
  ).get(projectId, projectId) as { t: number }).t;
  // A return credits back against spend, so it's netted out of spentTotal
  // rather than tracked as separate income.
  const spentTotal = (d.prepare(
    `SELECT COALESCE(SUM(CASE WHEN tx_type = 'return' THEN -amount ELSE amount END),0) t
     FROM transactions WHERE project_id = ? AND tx_type IN ('expense','return')`
  ).get(projectId) as { t: number }).t;
  const returnsTotal = (d.prepare(
    "SELECT COALESCE(SUM(amount),0) t FROM transactions WHERE project_id = ? AND tx_type = 'return'"
  ).get(projectId) as { t: number }).t;
  const drawsFunded = (d.prepare(
    "SELECT COALESCE(SUM(amount),0) t FROM draws WHERE project_id = ? AND status = 'funded'"
  ).get(projectId) as { t: number }).t;
  const drawsRequested = (d.prepare(
    "SELECT COALESCE(SUM(amount),0) t FROM draws WHERE project_id = ? AND status != 'funded'"
  ).get(projectId) as { t: number }).t;
  // Actuals are attributed at the line-item level, not the parent transaction —
  // a single receipt can split across several budget categories. A return's
  // line items subtract back out of the category they were returned against.
  const rows = d.prepare(
    `SELECT ti.category, COALESCE(SUM(CASE WHEN tr.tx_type = 'return' THEN -ti.amount ELSE ti.amount END),0) t
     FROM transaction_items ti
     JOIN transactions tr ON tr.id = ti.transaction_id
     WHERE tr.project_id = ? AND tr.tx_type IN ('expense','return')
     GROUP BY ti.category`
  ).all(projectId) as { category: string; t: number }[];
  const spentByCategory: Record<string, number> = {};
  for (const r of rows) spentByCategory[r.category] = r.t;

  const allIn = (project?.purchase_price || 0) + spentTotal;
  return {
    budgetTotal,
    spentTotal,
    returnsTotal,
    drawsFunded,
    drawsRequested,
    allIn,
    allInPctOfArv: project?.arv ? (allIn / project.arv) * 100 : null,
    budgetRemaining: budgetTotal - spentTotal,
    spentByCategory,
  };
}
