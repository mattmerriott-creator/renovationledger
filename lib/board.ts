// Rehab project board: status columns, cards, phases, templates and the
// header metrics. Shared by the board screens (through lib/board-actions.ts)
// and the /api/v1 agent routes, so both follow exactly the same rules.
//
// Money is never stored here. Budgeted and spent figures are read live from
// budget_items and transaction_items (the same category match the Budget tab
// uses); cards only link to those rows.

import getDb, { BudgetItem, Project, Transaction, getProjectFinancials } from "./db";
import {
  REHAB_PHASES,
  DEFAULT_COLUMNS,
  DEFAULT_PHASE_TEMPLATE,
  CARD_KINDS,
  CardKind,
  ColumnRole,
  phaseLabel,
  phaseName,
  suggestPhaseForCategory,
  isContingencyCategory,
  needsPermitQuestion,
} from "./phases";

// ---------- Errors and actors ----------

export class BoardError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type Actor = { kind: "user" | "agent"; label: string };
export const USER_ACTOR: Actor = { kind: "user", label: "You" };

// ---------- Row types ----------

export type BoardColumn = {
  id: number;
  project_id: number;
  name: string;
  role: ColumnRole | null;
  position: number;
  archived_at: string | null;
};

export type CardRow = {
  id: number;
  project_id: number;
  column_id: number;
  phase_id: number | null;
  kind: CardKind;
  title: string;
  budget_item_id: number | null;
  vendor_name: string;
  bid_amount: number | null;
  start_date: string;
  due_date: string;
  waiting_on: string;
  notes: string;
  position: number;
  external_id: string | null;
  auto_key: string | null;
  invoice_dismissed_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PhaseStatus = "active" | "skipped" | "completed";

export type ProjectPhase = {
  number: number;
  name: string;
  status: PhaseStatus | null; // null until phases are set for the project
  permit_needed: boolean | null;
  inspection_needed: boolean | null;
};

export type BudgetLine = {
  id: number;
  category: string;
  description: string;
  budgeted: number;
  spent: number;
  is_group: boolean;
};

export type CardView = CardRow & {
  phase_name: string;
  column_role: ColumnRole | null;
  done: boolean;
  overdue: boolean;
  budget_line: BudgetLine | null;
  over_line: boolean;
  blocked_by: { id: number; title: string }[];
  invoice_not_logged: boolean;
  transaction_ids: number[];
  checklist_done: number;
  checklist_total: number;
  photo_count: number;
};

export type PhaseBarItem = {
  number: number;
  name: string;
  state: "current" | "completed" | "skipped" | "upcoming";
  card_count: number;
  open_count: number;
};

export type HeaderMetrics = {
  budget_total: number;
  spent: number;
  remaining: number;
  contingency: {
    budget: number;
    used: number;
    left: number;
    source: "budget_line" | "default_10pct";
  };
  days: { elapsed: number | null; target: number | null; remaining: number | null; start_date: string; target_end_date: string };
  percent_complete: { budget_weighted: number | null; cards: number | null; done_cards: number; total_cards: number };
  overdue_count: number;
  flags: { over_budget: boolean; contingency_in_use: boolean; finish_at_risk: boolean; overdue: boolean };
  health: "on_track" | "contingency_in_use" | "over_budget";
};

// ---------- Small helpers ----------

const db = () => getDb();

export function todayStr(): string {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
}

function getProject(projectId: number): Project {
  const p = db().prepare("SELECT * FROM projects WHERE id = ?").get(projectId) as Project | undefined;
  if (!p) throw new BoardError(404, "not_found", "Project not found.");
  return p;
}

export function logActivity(
  cardId: number,
  projectId: number,
  type: string,
  body: string,
  actor: Actor,
  meta: Record<string, unknown> = {}
) {
  db()
    .prepare(
      "INSERT INTO card_activities (card_id, project_id, type, body, meta, actor, actor_label) VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
    .run(cardId, projectId, type, body, JSON.stringify(meta), actor.kind, actor.label);
}

// ---------- Columns ----------

export function ensureBoard(projectId: number) {
  const d = db();
  const count = (d.prepare("SELECT COUNT(*) c FROM board_columns WHERE project_id = ?").get(projectId) as { c: number }).c;
  if (count > 0) return;
  const ins = d.prepare("INSERT INTO board_columns (project_id, name, role, position) VALUES (?, ?, ?, ?)");
  d.transaction(() => {
    DEFAULT_COLUMNS.forEach((c, i) => ins.run(projectId, c.name, c.role, i));
  })();
}

export function getColumns(projectId: number, includeArchived = false): BoardColumn[] {
  ensureBoard(projectId);
  return db()
    .prepare(
      `SELECT * FROM board_columns WHERE project_id = ? ${includeArchived ? "" : "AND archived_at IS NULL"} ORDER BY position, id`
    )
    .all(projectId) as BoardColumn[];
}

function getColumn(projectId: number, columnId: number): BoardColumn {
  const c = db()
    .prepare("SELECT * FROM board_columns WHERE id = ? AND project_id = ?")
    .get(columnId, projectId) as BoardColumn | undefined;
  if (!c) throw new BoardError(400, "unknown_column", `Column ${columnId} is not a column on this project's board.`);
  if (c.archived_at) throw new BoardError(400, "unknown_column", `Column "${c.name}" is archived.`);
  return c;
}

// Resolves a column from an id, a role ("in_progress") or a name ("In Progress").
export function resolveColumn(projectId: number, ref: unknown): BoardColumn {
  const cols = getColumns(projectId);
  if (typeof ref === "number") return getColumn(projectId, ref);
  if (typeof ref === "string" && ref.trim()) {
    const key = ref.trim().toLowerCase();
    const hit =
      cols.find((c) => c.role === key) ?? cols.find((c) => c.name.toLowerCase() === key);
    if (hit) return hit;
    if (/^\d+$/.test(key)) return getColumn(projectId, Number(key));
  }
  throw new BoardError(400, "unknown_column", `Unknown column ${JSON.stringify(ref)}. Use a column id, role or name.`);
}

function scopeColumn(cols: BoardColumn[]): BoardColumn {
  return cols.find((c) => c.role === "scope") ?? cols[0];
}

function doneColumn(cols: BoardColumn[]): BoardColumn | undefined {
  return cols.find((c) => c.role === "done");
}

// Index of the first column at or after which a card counts as "started":
// the In Progress column's position. Columns added after it count too.
function startedRank(cols: BoardColumn[]): number {
  const i = cols.findIndex((c) => c.role === "in_progress");
  return i === -1 ? 1 : i;
}

// ---------- Budget lines (read-only views of budget_items) ----------

export function getBudgetLines(projectId: number): BudgetLine[] {
  const items = db()
    .prepare("SELECT * FROM budget_items WHERE project_id = ? ORDER BY sort, id")
    .all(projectId) as BudgetItem[];
  const { spentByCategory } = getProjectFinancials(projectId);
  const children = new Map<number, BudgetItem[]>();
  for (const i of items) if (i.parent_id) children.set(i.parent_id, [...(children.get(i.parent_id) ?? []), i]);
  return items.map((i) => {
    const kids = children.get(i.id) ?? [];
    if (kids.length) {
      return {
        id: i.id,
        category: i.category,
        description: i.description,
        budgeted: kids.reduce((s, k) => s + k.amount, 0),
        spent: kids.reduce((s, k) => s + (spentByCategory[k.category] || 0), 0) + (spentByCategory[i.category] || 0),
        is_group: true,
      };
    }
    return {
      id: i.id,
      category: i.category,
      description: i.description,
      budgeted: i.amount,
      spent: spentByCategory[i.category] || 0,
      is_group: false,
    };
  });
}

function topLevelLines(projectId: number): (BudgetLine & { parent_id: number | null })[] {
  const parents = new Map(
    (db().prepare("SELECT id, parent_id FROM budget_items WHERE project_id = ?").all(projectId) as {
      id: number;
      parent_id: number | null;
    }[]).map((r) => [r.id, r.parent_id])
  );
  return getBudgetLines(projectId)
    .map((l) => ({ ...l, parent_id: parents.get(l.id) ?? null }))
    .filter((l) => !l.parent_id);
}

// ---------- Phases ----------

export function phasesAreSet(project: Pick<Project, "phases_set_at">): boolean {
  return !!project.phases_set_at;
}

export function getProjectPhases(projectId: number): ProjectPhase[] {
  const rows = db()
    .prepare("SELECT * FROM project_phases WHERE project_id = ?")
    .all(projectId) as { phase_id: number; status: PhaseStatus; permit_needed: number | null; inspection_needed: number | null }[];
  const byId = new Map(rows.map((r) => [r.phase_id, r]));
  return REHAB_PHASES.map((p) => {
    const r = byId.get(p.number);
    return {
      number: p.number,
      name: p.name,
      status: r ? r.status : null,
      permit_needed: r && r.permit_needed !== null ? !!r.permit_needed : null,
      inspection_needed: r && r.inspection_needed !== null ? !!r.inspection_needed : null,
    };
  });
}

// Which phases the budget's scope points to, and why. Planning and Punch Out
// are always suggested; everything else needs a budget line that maps to it.
export function suggestPhases(projectId: number): { number: number; suggested: boolean; reasons: string[] }[] {
  const lines = topLevelLines(projectId).filter((l) => l.budgeted > 0 || l.spent > 0);
  return REHAB_PHASES.map((p) => {
    const reasons = lines.filter((l) => suggestPhaseForCategory(l.category) === p.number).map((l) => l.category);
    return { number: p.number, suggested: p.number === 1 || p.number === 12 || reasons.length > 0, reasons };
  });
}

// Lines in the scope that should prompt a permit/inspection question,
// grouped by the phase they suggest.
export function permitQuestions(projectId: number): { phase: number; lines: string[] }[] {
  const lines = topLevelLines(projectId).filter((l) => (l.budgeted > 0 || l.spent > 0) && needsPermitQuestion(l.category));
  const out = new Map<number, string[]>();
  for (const l of lines) {
    const p = suggestPhaseForCategory(l.category);
    if (!p) continue;
    out.set(p, [...(out.get(p) ?? []), l.category]);
  }
  return [...out.entries()].sort((a, b) => a[0] - b[0]).map(([phase, ls]) => ({ phase, lines: ls }));
}

// Sets which phases apply. `active` lists the phase numbers that are on;
// every other phase is skipped. Completed phases stay completed if still on.
export function setPhases(projectId: number, active: number[], actor: Actor) {
  const d = db();
  const want = new Set(active.filter((n) => n >= 1 && n <= 12));
  const current = getProjectPhases(projectId);
  const counts = phaseCardCounts(projectId);
  for (const p of current) {
    if (!want.has(p.number) && (counts.get(p.number) ?? 0) > 0 && p.status !== "skipped") {
      throw new BoardError(
        409,
        "phase_has_cards",
        `Phase ${p.number} ${p.name} has ${counts.get(p.number)} card(s). Move them to another phase before skipping it.`
      );
    }
  }
  const upsert = d.prepare(
    `INSERT INTO project_phases (project_id, phase_id, status) VALUES (?, ?, ?)
     ON CONFLICT(project_id, phase_id) DO UPDATE SET status = excluded.status, updated_at = datetime('now')`
  );
  d.transaction(() => {
    for (const p of current) {
      const status: PhaseStatus = want.has(p.number) ? (p.status === "completed" ? "completed" : "active") : "skipped";
      upsert.run(projectId, p.number, status);
    }
    d.prepare("UPDATE projects SET phases_set_at = COALESCE(phases_set_at, datetime('now')) WHERE id = ?").run(projectId);
    const proj = getProject(projectId);
    if (proj.current_phase_id && !want.has(proj.current_phase_id)) {
      d.prepare("UPDATE projects SET current_phase_id = NULL WHERE id = ?").run(projectId);
    }
  })();
  void actor;
}

// Makes sure project_phases rows exist, using the scope suggestions. Used
// when an API call skips/unskips before anyone has reviewed the scope.
export function ensurePhasesSet(projectId: number, actor: Actor) {
  const proj = getProject(projectId);
  if (phasesAreSet(proj)) return;
  setPhases(projectId, suggestPhases(projectId).filter((s) => s.suggested).map((s) => s.number), actor);
}

export function setPhaseSkipped(projectId: number, phase: number, skipped: boolean, actor: Actor) {
  validPhaseNumber(phase);
  ensurePhasesSet(projectId, actor);
  const active = getProjectPhases(projectId)
    .filter((p) => (p.number === phase ? !skipped : p.status !== "skipped"))
    .map((p) => p.number);
  setPhases(projectId, active, actor);
}

export function setPhaseCompleted(projectId: number, phase: number, completed: boolean) {
  validPhaseNumber(phase);
  const p = getProjectPhases(projectId).find((x) => x.number === phase)!;
  if (p.status === "skipped") throw new BoardError(400, "phase_skipped", `Phase ${phase} ${p.name} is skipped. Unskip it first.`);
  db()
    .prepare(
      `INSERT INTO project_phases (project_id, phase_id, status) VALUES (?, ?, ?)
       ON CONFLICT(project_id, phase_id) DO UPDATE SET status = excluded.status, updated_at = datetime('now')`
    )
    .run(projectId, phase, completed ? "completed" : "active");
}

export function setCurrentPhase(projectId: number, phase: number | null, actor: Actor) {
  if (phase !== null) {
    validPhaseNumber(phase);
    const p = getProjectPhases(projectId).find((x) => x.number === phase)!;
    if (p.status === "skipped") {
      throw new BoardError(400, "phase_skipped", `Phase ${phase} ${p.name} is skipped for this project. Unskip it first.`);
    }
  }
  db().prepare("UPDATE projects SET current_phase_id = ? WHERE id = ?").run(phase, projectId);
  void actor;
}

export function setGates(projectId: number, enabled: boolean) {
  db().prepare("UPDATE projects SET phase_gates_enabled = ? WHERE id = ?").run(enabled ? 1 : 0, projectId);
}

// Records the answer to "permit needed? / inspection needed?" for a phase.
// A yes creates the matching card (once); a no or a change of mind never
// deletes a card that already exists.
export function setPermitFlags(
  projectId: number,
  phase: number,
  flags: { permit_needed?: boolean | null; inspection_needed?: boolean | null },
  actor: Actor
) {
  validPhaseNumber(phase);
  ensurePhasesSet(projectId, actor);
  const d = db();
  const p = getProjectPhases(projectId).find((x) => x.number === phase)!;
  if (p.status === "skipped") throw new BoardError(400, "phase_skipped", `Phase ${phase} ${p.name} is skipped. Unskip it first.`);
  const permit = "permit_needed" in flags ? flags.permit_needed : p.permit_needed;
  const inspection = "inspection_needed" in flags ? flags.inspection_needed : p.inspection_needed;
  d.prepare("UPDATE project_phases SET permit_needed = ?, inspection_needed = ?, updated_at = datetime('now') WHERE project_id = ? AND phase_id = ?").run(
    permit === null || permit === undefined ? null : permit ? 1 : 0,
    inspection === null || inspection === undefined ? null : inspection ? 1 : 0,
    projectId,
    phase
  );
  const lines = permitQuestions(projectId).find((q) => q.phase === phase)?.lines ?? [];
  const label = lines.length ? lines.join(" & ") : phaseName(phase);
  if (permit === true) {
    createAutoCard(projectId, `permit:${phase}`, { title: `${label} permit`, phase, kind: "permit" }, actor);
  }
  if (inspection === true) {
    createAutoCard(projectId, `inspection:${phase}`, { title: `${label} inspection`, phase, kind: "inspection" }, actor);
  }
}

function validPhaseNumber(n: unknown): number {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 12) {
    throw new BoardError(400, "unknown_phase", `Unknown phase ${JSON.stringify(n)}. Phases are numbered 1–12.`);
  }
  return n;
}

function phaseCardCounts(projectId: number): Map<number, number> {
  const rows = db()
    .prepare("SELECT phase_id, COUNT(*) c FROM board_cards WHERE project_id = ? AND phase_id IS NOT NULL GROUP BY phase_id")
    .all(projectId) as { phase_id: number; c: number }[];
  return new Map(rows.map((r) => [r.phase_id, r.c]));
}

// ---------- Card views ----------

function cardRows(projectId: number): CardRow[] {
  return db()
    .prepare("SELECT * FROM board_cards WHERE project_id = ? ORDER BY position, id")
    .all(projectId) as CardRow[];
}

function getCardRow(projectId: number, cardId: number): CardRow {
  const c = db()
    .prepare("SELECT * FROM board_cards WHERE id = ? AND project_id = ?")
    .get(cardId, projectId) as CardRow | undefined;
  if (!c) throw new BoardError(404, "card_not_found", "Card not found on this project.");
  return c;
}

export function buildCardViews(projectId: number, opts: { today?: string } = {}): CardView[] {
  const today = opts.today ?? todayStr();
  const d = db();
  const cols = getColumns(projectId, true);
  const colById = new Map(cols.map((c) => [c.id, c]));
  const done = doneColumn(cols.filter((c) => !c.archived_at));
  const rows = cardRows(projectId);
  const lines = new Map(getBudgetLines(projectId).map((l) => [l.id, l]));
  const isDone = (r: CardRow) => !!done && r.column_id === done.id;
  const byId = new Map(rows.map((r) => [r.id, r]));

  const deps = d
    .prepare(
      `SELECT cd.card_id, cd.depends_on_card_id FROM card_dependencies cd
       JOIN board_cards c ON c.id = cd.card_id WHERE c.project_id = ?`
    )
    .all(projectId) as { card_id: number; depends_on_card_id: number }[];
  const txLinks = d
    .prepare(
      `SELECT ct.card_id, ct.transaction_id FROM card_transactions ct
       JOIN board_cards c ON c.id = ct.card_id WHERE c.project_id = ?`
    )
    .all(projectId) as { card_id: number; transaction_id: number }[];
  const checks = d
    .prepare(
      `SELECT ci.card_id, COUNT(*) total, SUM(CASE WHEN ci.completed_at IS NOT NULL THEN 1 ELSE 0 END) done
       FROM card_checklist_items ci JOIN board_cards c ON c.id = ci.card_id WHERE c.project_id = ? GROUP BY ci.card_id`
    )
    .all(projectId) as { card_id: number; total: number; done: number }[];
  const photos = d
    .prepare("SELECT card_id, COUNT(*) c FROM photos WHERE project_id = ? AND card_id IS NOT NULL GROUP BY card_id")
    .all(projectId) as { card_id: number; c: number }[];
  const checkBy = new Map(checks.map((c) => [c.card_id, c]));
  const photoBy = new Map(photos.map((p) => [p.card_id, p.c]));

  return rows.map((r) => {
    const line = r.budget_item_id ? lines.get(r.budget_item_id) ?? null : null;
    const cardDone = isDone(r);
    const tx = txLinks.filter((t) => t.card_id === r.id).map((t) => t.transaction_id);
    const blockedBy = deps
      .filter((x) => x.card_id === r.id)
      .map((x) => byId.get(x.depends_on_card_id))
      .filter((x): x is CardRow => !!x && !isDone(x))
      .map((x) => ({ id: x.id, title: x.title }));
    const ch = checkBy.get(r.id);
    return {
      ...r,
      phase_name: phaseName(r.phase_id),
      column_role: colById.get(r.column_id)?.role ?? null,
      done: cardDone,
      overdue: !cardDone && DATE_RE.test(r.due_date) && r.due_date < today,
      budget_line: line,
      over_line: !!line && line.budgeted > 0 && line.spent > line.budgeted,
      blocked_by: blockedBy,
      invoice_not_logged: cardDone && r.kind === "work" && tx.length === 0,
      transaction_ids: tx,
      checklist_done: ch?.done ?? 0,
      checklist_total: ch?.total ?? 0,
      photo_count: photoBy.get(r.id) ?? 0,
    };
  });
}

// ---------- Current phase, phase bar, header metrics ----------

export function computeCurrentPhase(project: Project, phases: ProjectPhase[], cards: CardView[]): number | null {
  const isOn = (n: number) => phases.find((p) => p.number === n)?.status !== "skipped";
  const phaseDone = (n: number) => {
    const p = phases.find((x) => x.number === n);
    if (p?.status === "completed") return true;
    const inPhase = cards.filter((c) => c.phase_id === n);
    return inPhase.length > 0 && inPhase.every((c) => c.done);
  };
  // An explicit choice sticks until that phase is completed or changed.
  if (project.current_phase_id && isOn(project.current_phase_id) && !phaseDone(project.current_phase_id)) {
    return project.current_phase_id;
  }
  const withOpen = REHAB_PHASES.map((p) => p.number).filter(
    (n) => isOn(n) && phases.find((p) => p.number === n)?.status !== "completed" && cards.some((c) => c.phase_id === n && !c.done)
  );
  if (withOpen.length) return withOpen[0];
  // No open cards: the last phase that has cards, else the first phase that's on.
  const withCards = REHAB_PHASES.map((p) => p.number).filter((n) => isOn(n) && cards.some((c) => c.phase_id === n));
  if (withCards.length) return withCards[withCards.length - 1];
  if (!cards.length && !phasesAreSet(project)) return null;
  return REHAB_PHASES.map((p) => p.number).find(isOn) ?? null;
}

export function buildPhaseBar(phases: ProjectPhase[], cards: CardView[], current: number | null): PhaseBarItem[] {
  return phases.map((p) => {
    const inPhase = cards.filter((c) => c.phase_id === p.number);
    const open = inPhase.filter((c) => !c.done).length;
    let state: PhaseBarItem["state"];
    if (p.status === "skipped") state = "skipped";
    else if (p.number === current) state = "current";
    else if (p.status === "completed" || (inPhase.length > 0 && open === 0)) state = "completed";
    else if (current !== null && p.number < current && open === 0) state = "completed";
    else state = "upcoming";
    return { number: p.number, name: p.name, state, card_count: inPhase.length, open_count: open };
  });
}

export function computeHeaderMetrics(project: Project, cards: CardView[], opts: { today?: string } = {}): HeaderMetrics {
  const today = opts.today ?? todayStr();
  const fin = getProjectFinancials(project.id);
  const lines = topLevelLines(project.id);

  // Contingency: the project's own Contingency line(s), else 10% of budget.
  const contLines = lines.filter((l) => isContingencyCategory(l.category));
  const contingencySource: HeaderMetrics["contingency"]["source"] = contLines.length ? "budget_line" : "default_10pct";
  const contingencyBudget = contLines.length
    ? contLines.reduce((s, l) => s + l.budgeted, 0)
    : Math.round(fin.budgetTotal * 0.1 * 100) / 100;
  // Used = overruns on every other line + spend on categories with no budget
  // line at all + anything logged straight to Contingency.
  const covered = new Set<string>();
  const allItems = db().prepare("SELECT category FROM budget_items WHERE project_id = ?").all(project.id) as { category: string }[];
  for (const i of allItems) covered.add(i.category);
  const overruns = lines
    .filter((l) => !isContingencyCategory(l.category))
    .reduce((s, l) => s + Math.max(0, l.spent - l.budgeted), 0);
  const unbudgeted = Object.entries(fin.spentByCategory)
    .filter(([cat]) => !covered.has(cat))
    .reduce((s, [, v]) => s + Math.max(0, v), 0);
  const directContingency = contLines.reduce((s, l) => s + Math.max(0, l.spent), 0);
  const contingencyUsed = Math.round((overruns + unbudgeted + directContingency) * 100) / 100;

  // Percent complete.
  const total = cards.length;
  const doneCards = cards.filter((c) => c.done).length;
  const denom = fin.budgetTotal - (contLines.length ? contingencyBudget : 0);
  const doneLineDollars = cards
    .filter((c) => c.done && c.budget_line && !isContingencyCategory(c.budget_line.category))
    .reduce((s, c) => s + (c.budget_line?.budgeted ?? 0), 0);

  // Days.
  const start = DATE_RE.test(project.start_date) ? project.start_date : "";
  const end = DATE_RE.test(project.target_end_date) ? project.target_end_date : "";
  const elapsed = start ? Math.max(0, daysBetween(start, today)) : null;
  const target = start && end ? daysBetween(start, end) : null;
  const remaining = end ? daysBetween(today, end) : null;

  const overdue = cards.filter((c) => c.overdue).length;
  const open = cards.filter((c) => !c.done);
  const finishAtRisk =
    overdue > 0 ||
    (!!end && open.some((c) => DATE_RE.test(c.due_date) && c.due_date > end)) ||
    (!!end && end < today && open.length > 0);
  const overBudget = fin.budgetTotal > 0 && fin.spentTotal > fin.budgetTotal;
  const contingencyInUse = contingencyUsed > 0;

  return {
    budget_total: fin.budgetTotal,
    spent: fin.spentTotal,
    remaining: fin.budgetTotal - fin.spentTotal,
    contingency: {
      budget: contingencyBudget,
      used: contingencyUsed,
      left: contingencyBudget - contingencyUsed,
      source: contingencySource,
    },
    days: { elapsed, target, remaining, start_date: start, target_end_date: end },
    percent_complete: {
      budget_weighted: denom > 0 ? Math.round((doneLineDollars / denom) * 1000) / 10 : null,
      cards: total > 0 ? Math.round((doneCards / total) * 1000) / 10 : null,
      done_cards: doneCards,
      total_cards: total,
    },
    overdue_count: overdue,
    flags: { over_budget: overBudget, contingency_in_use: contingencyInUse, finish_at_risk: finishAtRisk, overdue: overdue > 0 },
    health: overBudget ? "over_budget" : contingencyInUse ? "contingency_in_use" : "on_track",
  };
}

// ---------- Board read ----------

export function getBoard(projectId: number, opts: { today?: string } = {}) {
  const project = getProject(projectId);
  const columns = getColumns(projectId);
  const cards = buildCardViews(projectId, opts);
  const phases = getProjectPhases(projectId);
  const current = computeCurrentPhase(project, phases, cards);
  const lines = topLevelLines(projectId);
  const linked = new Set(cards.map((c) => c.budget_item_id).filter(Boolean));
  const seedable = lines.filter((l) => !linked.has(l.id) && !isContingencyCategory(l.category) && (l.budgeted > 0 || l.spent > 0));
  return {
    project: {
      id: project.id,
      name: project.name,
      address: project.address,
      status: project.status,
      start_date: project.start_date,
      target_end_date: project.target_end_date,
      phases_set: phasesAreSet(project),
      phase_gates_enabled: !!project.phase_gates_enabled,
      current_phase_explicit: project.current_phase_id,
    },
    current_phase: current ? { number: current, name: phaseName(current), label: phaseLabel(current) } : null,
    phases,
    phase_bar: buildPhaseBar(phases, cards, current),
    columns: columns.map((c) => ({ ...c, card_ids: cards.filter((x) => x.column_id === c.id).map((x) => x.id) })),
    cards,
    metrics: computeHeaderMetrics(project, cards, opts),
    seed: { cards_exist: cards.length > 0, unlinked_line_count: seedable.length },
  };
}

export type Board = ReturnType<typeof getBoard>;

// ---------- Card detail ----------

export function getCardDetail(projectId: number, cardId: number, opts: { today?: string } = {}) {
  const views = buildCardViews(projectId, opts);
  const card = views.find((c) => c.id === cardId);
  if (!card) throw new BoardError(404, "card_not_found", "Card not found on this project.");
  const d = db();
  const checklist = d
    .prepare("SELECT id, body, position, completed_at FROM card_checklist_items WHERE card_id = ? ORDER BY position, id")
    .all(cardId) as { id: number; body: string; position: number; completed_at: string | null }[];
  const dependsOn = d
    .prepare("SELECT depends_on_card_id id FROM card_dependencies WHERE card_id = ?")
    .all(cardId) as { id: number }[];
  const blocks = d
    .prepare("SELECT card_id id FROM card_dependencies WHERE depends_on_card_id = ?")
    .all(cardId) as { id: number }[];
  const short = (id: number) => {
    const c = views.find((v) => v.id === id)!;
    return { id: c.id, title: c.title, phase_id: c.phase_id, done: c.done, column_id: c.column_id };
  };
  const transactions = d
    .prepare(
      `SELECT t.* FROM card_transactions ct JOIN transactions t ON t.id = ct.transaction_id
       WHERE ct.card_id = ? ORDER BY t.tx_date DESC`
    )
    .all(cardId) as Transaction[];
  const photos = d
    .prepare("SELECT id, filename, original_name, caption, phase, created_at FROM photos WHERE card_id = ? ORDER BY created_at, id")
    .all(cardId) as { id: number; filename: string; original_name: string; caption: string; phase: string; created_at: string }[];
  const activity = d
    .prepare("SELECT id, type, body, meta, actor, actor_label, created_at FROM card_activities WHERE card_id = ? ORDER BY id DESC")
    .all(cardId) as { id: number; type: string; body: string; meta: string; actor: string; actor_label: string; created_at: string }[];
  return {
    card,
    checklist,
    depends_on: dependsOn.map((x) => short(x.id)),
    blocks: blocks.map((x) => short(x.id)),
    transactions,
    photos: photos.map((p) => ({ ...p, kind: p.phase === "after" ? "after" : "before" })),
    activity: activity.map((a) => ({ ...a, meta: safeJson(a.meta) })),
  };
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

// ---------- Card writes ----------

export type CardInput = {
  title?: string;
  column?: unknown; // id, role or name
  phase?: number | null;
  kind?: CardKind;
  budget_item_id?: number | null;
  vendor_name?: string;
  bid_amount?: number | null;
  start_date?: string;
  due_date?: string;
  waiting_on?: string;
  notes?: string;
  external_id?: string | null;
  checklist?: { id?: number; body: string; done?: boolean }[];
};

// Fields that would change budget or invoice money. Cards only link to those
// rows, so any attempt to send them is refused rather than silently ignored.
export const MONEY_FIELDS = [
  "amount",
  "budget_amount",
  "budgeted",
  "spent",
  "qty",
  "unit_cost",
  "budget_total",
  "invoice_total",
  "transaction_amount",
];

export function rejectMoneyFields(body: Record<string, unknown>) {
  const hit = MONEY_FIELDS.filter((f) => f in body);
  if (hit.length) {
    throw new BoardError(
      400,
      "budget_readonly",
      `Budget and invoice amounts can't be changed through the board (${hit.join(", ")}). Cards only link to budget lines and transactions; edit amounts on the Budget or Transactions tab.`
    );
  }
}

// Turns a loose JSON body into a CardInput, validating types.
export function parseCardInput(body: Record<string, unknown>): CardInput {
  rejectMoneyFields(body);
  const out: CardInput = {};
  const str = (k: string) => {
    if (!(k in body)) return undefined;
    const v = body[k];
    if (v === null) return "";
    if (typeof v !== "string") throw new BoardError(400, "invalid_field", `'${k}' must be a string.`);
    return v;
  };
  const date = (k: string) => {
    const v = str(k);
    if (v === undefined) return undefined;
    if (v && !DATE_RE.test(v)) throw new BoardError(400, "invalid_field", `'${k}' must be a YYYY-MM-DD date.`);
    return v;
  };
  if ("title" in body) {
    const t = str("title")!.trim();
    if (!t) throw new BoardError(400, "invalid_field", "'title' can't be empty.");
    out.title = t;
  }
  if ("column_id" in body) out.column = body.column_id;
  else if ("column" in body) out.column = body.column;
  const phaseKey = "phase_id" in body ? "phase_id" : "phase" in body ? "phase" : null;
  if (phaseKey) out.phase = body[phaseKey] === null ? null : validPhaseNumber(body[phaseKey]);
  if ("kind" in body) {
    if (!CARD_KINDS.includes(body.kind as CardKind)) {
      throw new BoardError(400, "invalid_field", "'kind' must be work, permit or inspection.");
    }
    out.kind = body.kind as CardKind;
  }
  if ("budget_item_id" in body) {
    const v = body.budget_item_id;
    if (v !== null && (typeof v !== "number" || !Number.isInteger(v))) {
      throw new BoardError(400, "invalid_field", "'budget_item_id' must be a budget line id or null.");
    }
    out.budget_item_id = v as number | null;
  }
  const vendor = "vendor_name" in body ? str("vendor_name") : str("vendor");
  if (vendor !== undefined) out.vendor_name = vendor.trim();
  if ("bid_amount" in body) {
    const v = body.bid_amount;
    if (v !== null && (typeof v !== "number" || isNaN(v) || v < 0)) {
      throw new BoardError(400, "invalid_field", "'bid_amount' must be a non-negative number or null.");
    }
    out.bid_amount = v as number | null;
  }
  const sd = date("start_date");
  if (sd !== undefined) out.start_date = sd;
  const dd = date("due_date");
  if (dd !== undefined) out.due_date = dd;
  const w = str("waiting_on");
  if (w !== undefined) out.waiting_on = w.trim();
  const n = str("notes");
  if (n !== undefined) out.notes = n;
  if ("external_id" in body) {
    const v = body.external_id;
    if (v !== null && (typeof v !== "string" || !v.trim())) {
      throw new BoardError(400, "invalid_field", "'external_id' must be a non-empty string or null.");
    }
    out.external_id = v === null ? null : (v as string).trim();
  }
  if ("checklist" in body) {
    if (!Array.isArray(body.checklist)) throw new BoardError(400, "invalid_field", "'checklist' must be an array.");
    out.checklist = body.checklist.map((it) => {
      if (typeof it === "string") return { body: it };
      if (it && typeof it === "object" && typeof (it as { body?: unknown }).body === "string") {
        const o = it as { id?: unknown; body: string; done?: unknown };
        return { id: typeof o.id === "number" ? o.id : undefined, body: o.body, done: o.done === true };
      }
      throw new BoardError(400, "invalid_field", "Checklist items must be strings or { body, done } objects.");
    });
  }
  return out;
}

function validateBudgetItem(projectId: number, budgetItemId: number) {
  const row = db().prepare("SELECT id FROM budget_items WHERE id = ? AND project_id = ?").get(budgetItemId, projectId);
  if (!row) throw new BoardError(400, "unknown_budget_item", `Budget line ${budgetItemId} is not on this project.`);
}

// Validates the card's phase against the project's phase settings.
function checkPhase(projectId: number, phase: number | null | undefined, opts: { requireIfSet: boolean }) {
  const project = getProject(projectId);
  if (phase === null || phase === undefined) {
    if (opts.requireIfSet && phasesAreSet(project)) {
      throw new BoardError(400, "phase_required", "This project's phases are set, so every card needs a phase (1–12).");
    }
    return;
  }
  if (phasesAreSet(project)) {
    const p = getProjectPhases(projectId).find((x) => x.number === phase)!;
    if (p.status === "skipped") {
      throw new BoardError(400, "phase_skipped", `Phase ${phase} ${p.name} is skipped for this project. Unskip it first.`);
    }
  }
}

// Agents may only add permit/inspection cards for a phase you've flagged.
function checkKindAllowed(projectId: number, kind: CardKind, phase: number | null | undefined, actor: Actor) {
  if (kind === "work" || actor.kind === "user") return;
  if (!phase) {
    throw new BoardError(400, "phase_required", `A ${kind} card needs a phase.`);
  }
  const p = getProjectPhases(projectId).find((x) => x.number === phase)!;
  const flagged = kind === "permit" ? p.permit_needed : p.inspection_needed;
  if (flagged !== true) {
    throw new BoardError(
      403,
      "permit_not_flagged",
      `A ${kind} isn't marked as needed for Phase ${phase} ${p.name} on this project. Only the owner can mark it needed.`
    );
  }
}

function nextPosition(columnId: number): number {
  const r = db().prepare("SELECT COALESCE(MAX(position), -1) + 1 p FROM board_cards WHERE column_id = ?").get(columnId) as { p: number };
  return r.p;
}

function insertCard(projectId: number, input: CardInput & { auto_key?: string }, actor: Actor): number {
  const d = db();
  const cols = getColumns(projectId);
  const column = input.column !== undefined ? resolveColumn(projectId, input.column) : scopeColumn(cols);
  const res = d
    .prepare(
      `INSERT INTO board_cards (project_id, column_id, phase_id, kind, title, budget_item_id, vendor_name, bid_amount,
        start_date, due_date, waiting_on, notes, position, external_id, auto_key, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      projectId,
      column.id,
      input.phase ?? null,
      input.kind ?? "work",
      input.title!,
      input.budget_item_id ?? null,
      input.vendor_name ?? "",
      input.bid_amount ?? null,
      input.start_date ?? "",
      input.due_date ?? "",
      input.waiting_on ?? "",
      input.notes ?? "",
      nextPosition(column.id),
      input.external_id ?? null,
      input.auto_key ?? null,
      column.role === "done" ? new Date().toISOString() : null
    );
  const id = Number(res.lastInsertRowid);
  if (input.checklist?.length) {
    const ins = d.prepare("INSERT INTO card_checklist_items (card_id, body, position, completed_at) VALUES (?, ?, ?, ?)");
    input.checklist.forEach((c, i) => {
      if (c.body.trim()) ins.run(id, c.body.trim(), i, c.done ? new Date().toISOString() : null);
    });
  }
  const bits = [`Created in ${column.name}`];
  if (input.phase) bits.push(`phase ${phaseLabel(input.phase)}`);
  logActivity(id, projectId, "created", bits.join(", "), actor, { column_id: column.id, phase: input.phase ?? null });
  return id;
}

// Creates a card keyed by auto_key once; later calls with the same key do
// nothing. Used by the permit/inspection answers and phase templates.
function createAutoCard(
  projectId: number,
  autoKey: string,
  input: CardInput,
  actor: Actor
): { id: number; created: boolean } {
  const existing = db()
    .prepare("SELECT id FROM board_cards WHERE project_id = ? AND auto_key = ?")
    .get(projectId, autoKey) as { id: number } | undefined;
  if (existing) return { id: existing.id, created: false };
  return { id: insertCard(projectId, { ...input, auto_key: autoKey }, actor), created: true };
}

// Create-or-update, idempotent. Keyed by external_id when sent, else by
// project + budget line. Never creates a second card for the same line.
export function upsertCard(projectId: number, input: CardInput, actor: Actor): { card: CardView; created: boolean } {
  const d = db();
  return d.transaction(() => {
    let existing: CardRow | undefined;
    if (input.external_id) {
      existing = d
        .prepare("SELECT * FROM board_cards WHERE project_id = ? AND external_id = ?")
        .get(projectId, input.external_id) as CardRow | undefined;
    }
    if (input.budget_item_id) {
      validateBudgetItem(projectId, input.budget_item_id);
      const onLine = d
        .prepare("SELECT * FROM board_cards WHERE project_id = ? AND budget_item_id = ?")
        .get(projectId, input.budget_item_id) as CardRow | undefined;
      if (existing && onLine && onLine.id !== existing.id) {
        throw new BoardError(
          409,
          "duplicate_idempotency_key",
          `external_id "${input.external_id}" belongs to card ${existing.id}, but budget line ${input.budget_item_id} already has card ${onLine.id}.`,
          { external_id_card: existing.id, budget_line_card: onLine.id }
        );
      }
      if (!existing && onLine) {
        if (input.external_id && onLine.external_id && onLine.external_id !== input.external_id) {
          throw new BoardError(
            409,
            "duplicate_idempotency_key",
            `Budget line ${input.budget_item_id} already has card ${onLine.id} with external_id "${onLine.external_id}".`,
            { budget_line_card: onLine.id }
          );
        }
        existing = onLine;
      }
    }
    if (existing) {
      const updated = updateCardInTx(projectId, existing.id, input, actor);
      return { card: updated, created: false };
    }
    if (!input.title) throw new BoardError(400, "invalid_field", "'title' is required to create a card.");
    checkPhase(projectId, input.phase, { requireIfSet: true });
    checkKindAllowed(projectId, input.kind ?? "work", input.phase, actor);
    const id = insertCard(projectId, input, actor);
    return { card: buildCardViews(projectId).find((c) => c.id === id)!, created: true };
  })();
}

export function updateCard(projectId: number, cardId: number, input: CardInput, actor: Actor): CardView {
  return db().transaction(() => updateCardInTx(projectId, cardId, input, actor))();
}

function updateCardInTx(projectId: number, cardId: number, input: CardInput, actor: Actor): CardView {
  const d = db();
  const card = getCardRow(projectId, cardId);
  const sets: string[] = [];
  const vals: unknown[] = [];
  const changes: string[] = [];

  const setField = (col: keyof CardRow, value: unknown, label: string, fmt?: (v: unknown) => string) => {
    if (value === undefined || value === card[col]) return;
    sets.push(`${col} = ?`);
    vals.push(value);
    const show = fmt ?? ((v: unknown) => (v === null || v === "" ? "—" : String(v)));
    changes.push(`${label}: ${show(card[col])} → ${show(value)}`);
  };

  if (input.phase !== undefined && input.phase !== card.phase_id) {
    checkPhase(projectId, input.phase, { requireIfSet: true });
  }
  const kind = input.kind ?? card.kind;
  const phase = input.phase !== undefined ? input.phase : card.phase_id;
  if (input.kind !== undefined || input.phase !== undefined) {
    if (kind !== card.kind || phase !== card.phase_id) checkKindAllowed(projectId, kind, phase, actor);
  }
  if (input.budget_item_id !== undefined && input.budget_item_id !== card.budget_item_id && input.budget_item_id !== null) {
    validateBudgetItem(projectId, input.budget_item_id);
    const other = d
      .prepare("SELECT id FROM board_cards WHERE project_id = ? AND budget_item_id = ? AND id != ?")
      .get(projectId, input.budget_item_id, cardId) as { id: number } | undefined;
    if (other) {
      throw new BoardError(409, "budget_line_taken", `Budget line ${input.budget_item_id} already has card ${other.id}.`, {
        card_id: other.id,
      });
    }
  }
  if (input.external_id !== undefined && input.external_id !== card.external_id && input.external_id !== null) {
    const other = d
      .prepare("SELECT id FROM board_cards WHERE project_id = ? AND external_id = ? AND id != ?")
      .get(projectId, input.external_id, cardId) as { id: number } | undefined;
    if (other) {
      throw new BoardError(409, "duplicate_idempotency_key", `external_id "${input.external_id}" already belongs to card ${other.id}.`);
    }
  }

  setField("title", input.title, "Title");
  setField("kind", input.kind, "Kind");
  setField("vendor_name", input.vendor_name, "Vendor");
  setField("bid_amount", input.bid_amount, "Bid");
  setField("start_date", input.start_date, "Start");
  setField("due_date", input.due_date, "Due");
  setField("waiting_on", input.waiting_on, "Waiting on");
  setField("notes", input.notes, "Notes", () => "edited");
  setField("external_id", input.external_id, "External id");
  setField("budget_item_id", input.budget_item_id, "Budget line", (v) => (v ? lineName(projectId, v as number) : "none"));

  const phaseChanged = input.phase !== undefined && input.phase !== card.phase_id;
  if (phaseChanged) {
    sets.push("phase_id = ?");
    vals.push(input.phase);
  }

  if (sets.length) {
    d.prepare(`UPDATE board_cards SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`).run(...vals, cardId);
  }
  if (changes.length) logActivity(cardId, projectId, "field_change", changes.join("; "), actor);
  if (phaseChanged) {
    logActivity(
      cardId,
      projectId,
      "phase_change",
      `Phase: ${card.phase_id ? phaseLabel(card.phase_id) : "none"} → ${input.phase ? phaseLabel(input.phase) : "none"}`,
      actor,
      { from: card.phase_id, to: input.phase }
    );
  }
  if (input.column !== undefined) {
    const col = resolveColumn(projectId, input.column);
    if (col.id !== card.column_id) moveCardInTx(projectId, cardId, col.id, null, actor);
  }
  if (input.checklist) replaceChecklist(projectId, cardId, input.checklist, actor);
  return buildCardViews(projectId).find((c) => c.id === cardId)!;
}

function lineName(projectId: number, id: number): string {
  const r = db().prepare("SELECT category FROM budget_items WHERE id = ? AND project_id = ?").get(id, projectId) as
    | { category: string }
    | undefined;
  return r?.category ?? `#${id}`;
}

export function deleteCard(projectId: number, cardId: number) {
  getCardRow(projectId, cardId);
  db().transaction(() => {
    db().prepare("UPDATE photos SET card_id = NULL WHERE card_id = ?").run(cardId);
    db().prepare("DELETE FROM board_cards WHERE id = ?").run(cardId);
  })();
}

// ---------- Moves ----------

export type MoveResult = {
  card: CardView;
  warnings: { code: string; message: string; cards?: { id: number; title: string }[] }[];
  invoice_prompt: boolean;
};

export function moveCard(
  projectId: number,
  cardId: number,
  columnRef: unknown,
  position: number | null,
  actor: Actor
): MoveResult {
  return db().transaction(() => {
    const col = resolveColumn(projectId, columnRef);
    return moveCardInTx(projectId, cardId, col.id, position, actor);
  })();
}

function moveCardInTx(projectId: number, cardId: number, columnId: number, position: number | null, actor: Actor): MoveResult {
  const d = db();
  const card = getCardRow(projectId, cardId);
  const project = getProject(projectId);
  const cols = getColumns(projectId);
  const target = getColumn(projectId, columnId);
  const targetRank = cols.findIndex((c) => c.id === target.id);
  const fromCol = cols.find((c) => c.id === card.column_id);
  const entersStartedZone = targetRank >= startedRank(cols);
  const warnings: MoveResult["warnings"] = [];
  const views = buildCardViews(projectId);

  // Phase gates: hard block, only when the owner has turned gates on.
  if (project.phase_gates_enabled && card.phase_id && entersStartedZone && target.id !== card.column_id) {
    const phases = getProjectPhases(projectId);
    const prev = phases
      .filter((p) => p.number < card.phase_id! && p.status !== "skipped")
      .map((p) => p.number)
      .pop();
    if (prev) {
      const open = views.filter(
        (v) => v.phase_id === prev && (v.kind === "work" || v.kind === "inspection") && !v.done
      );
      if (open.length) {
        throw new BoardError(
          409,
          "gate_blocked",
          `Phase gate: Phase ${prev} ${phaseName(prev)} still has ${open.length} open card(s). Finish them before starting Phase ${card.phase_id} work.`,
          { phase: prev, cards: open.map((o) => ({ id: o.id, title: o.title })) }
        );
      }
    }
  }

  // Dependencies: a warning, never a block.
  const view = views.find((v) => v.id === cardId)!;
  if (entersStartedZone && view.blocked_by.length && target.id !== card.column_id) {
    warnings.push({
      code: "blocked",
      message: `Blocked by ${view.blocked_by.map((b) => b.title).join(", ")}.`,
      cards: view.blocked_by,
    });
  }

  // Re-pack the target column with the card at the requested position.
  const others = (d
    .prepare("SELECT id FROM board_cards WHERE column_id = ? AND id != ? ORDER BY position, id")
    .all(target.id, cardId) as { id: number }[]).map((r) => r.id);
  const pos = position === null || position === undefined ? others.length : Math.max(0, Math.min(Math.floor(position), others.length));
  others.splice(pos, 0, cardId);
  const setPos = d.prepare("UPDATE board_cards SET position = ? WHERE id = ?");
  others.forEach((id, i) => setPos.run(i, id));

  const enteringDone = target.role === "done" && fromCol?.role !== "done";
  const leavingDone = fromCol?.role === "done" && target.role !== "done";
  d.prepare(
    `UPDATE board_cards SET column_id = ?, updated_at = datetime('now'),
       completed_at = CASE WHEN ? THEN ? WHEN ? THEN NULL ELSE completed_at END,
       invoice_dismissed_at = CASE WHEN ? THEN NULL ELSE invoice_dismissed_at END
     WHERE id = ?`
  ).run(target.id, enteringDone ? 1 : 0, new Date().toISOString(), leavingDone ? 1 : 0, leavingDone ? 1 : 0, cardId);

  if (target.id !== card.column_id) {
    d.prepare("SELECT id FROM board_cards WHERE column_id = ? ORDER BY position, id")
      .all(card.column_id)
      .forEach((r, i) => setPos.run(i, (r as { id: number }).id));
    logActivity(cardId, projectId, "moved", `Moved ${fromCol?.name ?? "?"} → ${target.name}`, actor, {
      from: card.column_id,
      to: target.id,
      position: pos,
    });
  } else if (pos !== card.position) {
    logActivity(cardId, projectId, "moved", `Reordered in ${target.name}`, actor, { position: pos });
  }

  const updated = buildCardViews(projectId).find((c) => c.id === cardId)!;
  return {
    card: updated,
    warnings,
    invoice_prompt: enteringDone && updated.kind === "work" && updated.transaction_ids.length === 0,
  };
}

export function dismissInvoicePrompt(projectId: number, cardId: number) {
  getCardRow(projectId, cardId);
  db().prepare("UPDATE board_cards SET invoice_dismissed_at = datetime('now') WHERE id = ?").run(cardId);
}

// ---------- Notes, photos, checklist ----------

export function addNote(projectId: number, cardId: number, body: string, actor: Actor) {
  getCardRow(projectId, cardId);
  const text = body.trim();
  if (!text) throw new BoardError(400, "invalid_field", "'body' can't be empty.");
  logActivity(cardId, projectId, "note", text, actor);
  db().prepare("UPDATE board_cards SET updated_at = datetime('now') WHERE id = ?").run(cardId);
}

// Records an uploaded file (already saved by lib/files) as a card photo.
// Card photos live in the existing photos table, so they also show on the
// project's Photos tab.
export function addCardPhoto(
  projectId: number,
  cardId: number,
  file: { filename: string; original_name: string },
  kind: "before" | "after",
  caption: string,
  actor: Actor
): number {
  getCardRow(projectId, cardId);
  const res = db()
    .prepare(
      "INSERT INTO photos (project_id, filename, original_name, caption, phase, in_report, card_id) VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
    .run(projectId, file.filename, file.original_name, caption, kind, kind === "after" ? 1 : 0, cardId);
  const id = Number(res.lastInsertRowid);
  logActivity(cardId, projectId, "photo", `Added ${kind} photo${caption ? `: ${caption}` : ""}`, actor, { photo_id: id, kind });
  return id;
}

// Attaches a photo that's already on the project's Photos tab.
export function attachExistingPhoto(projectId: number, cardId: number, photoId: number, kind: "before" | "after", actor: Actor) {
  getCardRow(projectId, cardId);
  const p = db().prepare("SELECT id FROM photos WHERE id = ? AND project_id = ?").get(photoId, projectId);
  if (!p) throw new BoardError(400, "unknown_photo", `Photo ${photoId} is not on this project.`);
  db().prepare("UPDATE photos SET card_id = ?, phase = ? WHERE id = ?").run(cardId, kind, photoId);
  logActivity(cardId, projectId, "photo", `Attached ${kind} photo`, actor, { photo_id: photoId, kind });
}

function replaceChecklist(projectId: number, cardId: number, items: NonNullable<CardInput["checklist"]>, actor: Actor) {
  const d = db();
  const existing = d.prepare("SELECT id FROM card_checklist_items WHERE card_id = ?").all(cardId) as { id: number }[];
  const keep = new Set(items.filter((i) => i.id).map((i) => i.id!));
  for (const e of existing) if (!keep.has(e.id)) d.prepare("DELETE FROM card_checklist_items WHERE id = ?").run(e.id);
  items.forEach((it, i) => {
    const body = it.body.trim();
    if (!body) return;
    if (it.id && existing.some((e) => e.id === it.id)) {
      d.prepare(
        `UPDATE card_checklist_items SET body = ?, position = ?,
           completed_at = CASE WHEN ? THEN COALESCE(completed_at, datetime('now')) ELSE NULL END WHERE id = ?`
      ).run(body, i, it.done ? 1 : 0, it.id);
    } else {
      d.prepare("INSERT INTO card_checklist_items (card_id, body, position, completed_at) VALUES (?, ?, ?, ?)").run(
        cardId,
        body,
        i,
        it.done ? new Date().toISOString() : null
      );
    }
  });
  logActivity(cardId, projectId, "checklist", "Checklist updated", actor);
}

export function addChecklistItem(projectId: number, cardId: number, body: string, actor: Actor) {
  getCardRow(projectId, cardId);
  const text = body.trim();
  if (!text) throw new BoardError(400, "invalid_field", "Checklist item can't be empty.");
  const pos = (db().prepare("SELECT COALESCE(MAX(position), -1) + 1 p FROM card_checklist_items WHERE card_id = ?").get(cardId) as { p: number }).p;
  db().prepare("INSERT INTO card_checklist_items (card_id, body, position) VALUES (?, ?, ?)").run(cardId, text, pos);
  logActivity(cardId, projectId, "checklist", `Added checklist item “${text}”`, actor);
}

export function setChecklistItemDone(projectId: number, cardId: number, itemId: number, done: boolean, actor: Actor) {
  getCardRow(projectId, cardId);
  const it = db().prepare("SELECT body FROM card_checklist_items WHERE id = ? AND card_id = ?").get(itemId, cardId) as
    | { body: string }
    | undefined;
  if (!it) throw new BoardError(404, "not_found", "Checklist item not found.");
  db()
    .prepare("UPDATE card_checklist_items SET completed_at = ? WHERE id = ?")
    .run(done ? new Date().toISOString() : null, itemId);
  logActivity(cardId, projectId, "checklist", `${done ? "Checked" : "Unchecked"} “${it.body}”`, actor);
}

export function deleteChecklistItem(projectId: number, cardId: number, itemId: number) {
  getCardRow(projectId, cardId);
  db().prepare("DELETE FROM card_checklist_items WHERE id = ? AND card_id = ?").run(itemId, cardId);
}

// ---------- Dependencies ----------

export function addDependency(projectId: number, cardId: number, dependsOnId: number, actor: Actor) {
  const card = getCardRow(projectId, cardId);
  if (cardId === dependsOnId) throw new BoardError(400, "dependency_cycle", "A card can't depend on itself.");
  const dep = db().prepare("SELECT * FROM board_cards WHERE id = ?").get(dependsOnId) as CardRow | undefined;
  if (!dep) throw new BoardError(404, "card_not_found", `Card ${dependsOnId} not found.`);
  if (dep.project_id !== projectId) {
    throw new BoardError(400, "cross_project_dependency", "Dependencies must be between cards on the same project.");
  }
  // Reject cycles: if the new prerequisite already (transitively) depends on this card.
  const edges = db()
    .prepare(
      `SELECT cd.card_id, cd.depends_on_card_id FROM card_dependencies cd JOIN board_cards c ON c.id = cd.card_id WHERE c.project_id = ?`
    )
    .all(projectId) as { card_id: number; depends_on_card_id: number }[];
  const seen = new Set<number>();
  const stack = [dependsOnId];
  while (stack.length) {
    const n = stack.pop()!;
    if (n === cardId) {
      throw new BoardError(400, "dependency_cycle", `That would create a loop: “${dep.title}” already depends on “${card.title}”.`);
    }
    if (seen.has(n)) continue;
    seen.add(n);
    for (const e of edges) if (e.card_id === n) stack.push(e.depends_on_card_id);
  }
  const res = db()
    .prepare("INSERT OR IGNORE INTO card_dependencies (card_id, depends_on_card_id) VALUES (?, ?)")
    .run(cardId, dependsOnId);
  if (res.changes) logActivity(cardId, projectId, "dependency", `Now waits on “${dep.title}”`, actor, { depends_on: dependsOnId });
}

export function removeDependency(projectId: number, cardId: number, dependsOnId: number, actor: Actor) {
  getCardRow(projectId, cardId);
  const res = db()
    .prepare("DELETE FROM card_dependencies WHERE card_id = ? AND depends_on_card_id = ?")
    .run(cardId, dependsOnId);
  if (!res.changes) throw new BoardError(404, "not_found", "That dependency doesn't exist.");
  logActivity(cardId, projectId, "dependency", `Removed dependency on card ${dependsOnId}`, actor, { depends_on: dependsOnId });
}

// ---------- Invoices (transactions) ----------

export function linkTransaction(projectId: number, cardId: number, transactionId: number, actor: Actor) {
  getCardRow(projectId, cardId);
  const tx = db().prepare("SELECT * FROM transactions WHERE id = ? AND project_id = ?").get(transactionId, projectId) as
    | Transaction
    | undefined;
  if (!tx) throw new BoardError(400, "unknown_transaction", `Transaction ${transactionId} is not on this project.`);
  const res = db()
    .prepare("INSERT OR IGNORE INTO card_transactions (card_id, transaction_id) VALUES (?, ?)")
    .run(cardId, transactionId);
  if (res.changes) {
    logActivity(
      cardId,
      projectId,
      "invoice_linked",
      `Linked invoice: ${tx.vendor || "transaction"} · ${tx.tx_date} · $${tx.amount.toLocaleString("en-US")}`,
      actor,
      { transaction_id: transactionId }
    );
  }
}

export function unlinkTransaction(projectId: number, cardId: number, transactionId: number, actor: Actor) {
  getCardRow(projectId, cardId);
  const res = db().prepare("DELETE FROM card_transactions WHERE card_id = ? AND transaction_id = ?").run(cardId, transactionId);
  if (res.changes) logActivity(cardId, projectId, "invoice_linked", `Unlinked transaction ${transactionId}`, actor, { transaction_id: transactionId });
}

// Transactions worth offering in the Done prompt: same category as the
// card's budget line (or its sub-lines), not linked to any card yet.
export function invoiceCandidates(projectId: number, cardId: number): Transaction[] {
  const card = getCardRow(projectId, cardId);
  const d = db();
  const unlinked = d
    .prepare(
      `SELECT t.* FROM transactions t WHERE t.project_id = ? AND t.tx_type = 'expense'
       AND t.id NOT IN (SELECT ct.transaction_id FROM card_transactions ct JOIN board_cards c ON c.id = ct.card_id WHERE c.project_id = ?)
       ORDER BY t.tx_date DESC, t.id DESC`
    )
    .all(projectId, projectId) as Transaction[];
  if (!card.budget_item_id) return unlinked.slice(0, 20);
  const cats = (d
    .prepare("SELECT category FROM budget_items WHERE id = ? OR parent_id = ?")
    .all(card.budget_item_id, card.budget_item_id) as { category: string }[]).map((r) => r.category);
  const matching = new Set(
    (d
      .prepare(
        `SELECT DISTINCT transaction_id FROM transaction_items WHERE category IN (${cats.map(() => "?").join(",") || "''"})`
      )
      .all(...cats) as { transaction_id: number }[]).map((r) => r.transaction_id)
  );
  const first = unlinked.filter((t) => matching.has(t.id));
  const rest = unlinked.filter((t) => !matching.has(t.id));
  return [...first, ...rest].slice(0, 20);
}

// ---------- Seeding from the budget ----------

export function seedPreview(projectId: number) {
  const cards = cardRows(projectId);
  const linked = new Map(cards.filter((c) => c.budget_item_id).map((c) => [c.budget_item_id!, c.id]));
  const phases = getProjectPhases(projectId);
  const set = phasesAreSet(getProject(projectId));
  return topLevelLines(projectId)
    .filter((l) => !isContingencyCategory(l.category))
    .map((l) => {
      let suggested = suggestPhaseForCategory(l.category);
      if (set && suggested && phases.find((p) => p.number === suggested)?.status === "skipped") suggested = null;
      return {
        budget_item_id: l.id,
        title: lineTitle(l),
        category: l.category,
        budgeted: l.budgeted,
        spent: l.spent,
        suggested_phase: suggested,
        existing_card_id: linked.get(l.id) ?? null,
        recommended: !linked.has(l.id) && (l.budgeted > 0 || l.spent > 0),
      };
    });
}

function lineTitle(l: { category: string; description: string }): string {
  return l.description ? `${l.category}: ${l.description}` : l.category;
}

// One card per chosen budget line, in Scope & Bid, tagged with the chosen
// phase. Lines that already have a card are skipped, so it's safe to re-run.
export function seedFromBudget(
  projectId: number,
  picks: { budget_item_id: number; phase: number | null }[],
  actor: Actor
): { created: number; skipped: number } {
  const d = db();
  const lines = new Map(topLevelLines(projectId).map((l) => [l.id, l]));
  let created = 0;
  let skipped = 0;
  d.transaction(() => {
    for (const p of picks) {
      const line = lines.get(p.budget_item_id);
      if (!line) throw new BoardError(400, "unknown_budget_item", `Budget line ${p.budget_item_id} is not a top-level line on this project.`);
      const exists = d.prepare("SELECT id FROM board_cards WHERE project_id = ? AND budget_item_id = ?").get(projectId, line.id);
      if (exists) {
        skipped++;
        continue;
      }
      if (p.phase !== null) validPhaseNumber(p.phase);
      checkPhase(projectId, p.phase, { requireIfSet: true });
      insertCard(projectId, { title: lineTitle(line), budget_item_id: line.id, phase: p.phase }, actor);
      created++;
    }
  })();
  return { created, skipped };
}

// ---------- Phase templates (account level) ----------

export type TemplateItem = { id: number; phase_id: number; title: string; position: number; checklist: { id: number; body: string }[] };

export function ensureUserTemplate(userId: number) {
  const d = db();
  const u = d.prepare("SELECT phase_templates_seeded s FROM users WHERE id = ?").get(userId) as { s: number } | undefined;
  if (!u || u.s) return;
  const insItem = d.prepare("INSERT INTO phase_template_items (user_id, phase_id, title, position) VALUES (?, ?, ?, ?)");
  const insCheck = d.prepare("INSERT INTO phase_template_checklist_items (template_item_id, body, position) VALUES (?, ?, ?)");
  d.transaction(() => {
    DEFAULT_PHASE_TEMPLATE.forEach((t, i) => {
      const id = Number(insItem.run(userId, t.phase, t.title, i).lastInsertRowid);
      t.checklist.forEach((c, j) => insCheck.run(id, c, j));
    });
    d.prepare("UPDATE users SET phase_templates_seeded = 1 WHERE id = ?").run(userId);
  })();
}

export function getTemplate(userId: number): TemplateItem[] {
  ensureUserTemplate(userId);
  const d = db();
  const items = d
    .prepare("SELECT id, phase_id, title, position FROM phase_template_items WHERE user_id = ? ORDER BY phase_id, position, id")
    .all(userId) as Omit<TemplateItem, "checklist">[];
  const checks = d
    .prepare(
      `SELECT c.id, c.template_item_id, c.body FROM phase_template_checklist_items c
       JOIN phase_template_items i ON i.id = c.template_item_id WHERE i.user_id = ? ORDER BY c.position, c.id`
    )
    .all(userId) as { id: number; template_item_id: number; body: string }[];
  return items.map((i) => ({ ...i, checklist: checks.filter((c) => c.template_item_id === i.id).map((c) => ({ id: c.id, body: c.body })) }));
}

export function saveTemplateItem(
  userId: number,
  data: { id?: number; phase: number; title: string; checklist: string[] }
): number {
  validPhaseNumber(data.phase);
  const title = data.title.trim();
  if (!title) throw new BoardError(400, "invalid_field", "Template card title can't be empty.");
  const d = db();
  return d.transaction(() => {
    let id = data.id;
    if (id) {
      const own = d.prepare("SELECT id FROM phase_template_items WHERE id = ? AND user_id = ?").get(id, userId);
      if (!own) throw new BoardError(404, "not_found", "Template card not found.");
      d.prepare("UPDATE phase_template_items SET title = ?, phase_id = ? WHERE id = ?").run(title, data.phase, id);
      d.prepare("DELETE FROM phase_template_checklist_items WHERE template_item_id = ?").run(id);
    } else {
      const pos = (d.prepare("SELECT COALESCE(MAX(position), -1) + 1 p FROM phase_template_items WHERE user_id = ?").get(userId) as { p: number }).p;
      id = Number(d.prepare("INSERT INTO phase_template_items (user_id, phase_id, title, position) VALUES (?, ?, ?, ?)").run(userId, data.phase, title, pos).lastInsertRowid);
    }
    const ins = d.prepare("INSERT INTO phase_template_checklist_items (template_item_id, body, position) VALUES (?, ?, ?)");
    data.checklist.map((c) => c.trim()).filter(Boolean).forEach((c, i) => ins.run(id, c, i));
    return id!;
  })();
}

export function deleteTemplateItem(userId: number, id: number) {
  db().prepare("DELETE FROM phase_template_items WHERE id = ? AND user_id = ?").run(id, userId);
}

// Adds the template's cards for every phase that's on. Idempotent: a card is
// keyed to its template item, and a card with the same title already in that
// phase also counts as existing.
export function applyTemplate(projectId: number, userId: number, actor: Actor): { created: number; skipped: number } {
  const project = getProject(projectId);
  if (!phasesAreSet(project)) {
    throw new BoardError(400, "phases_not_set", "Set which phases apply to this project before applying the template.");
  }
  const on = new Set(getProjectPhases(projectId).filter((p) => p.status !== "skipped").map((p) => p.number));
  const cards = cardRows(projectId);
  let created = 0;
  let skipped = 0;
  db().transaction(() => {
    for (const t of getTemplate(userId)) {
      if (!on.has(t.phase_id)) continue;
      const sameTitle = cards.some((c) => c.phase_id === t.phase_id && c.title.trim().toLowerCase() === t.title.trim().toLowerCase());
      if (sameTitle) {
        skipped++;
        continue;
      }
      const r = createAutoCard(
        projectId,
        `tpl:${t.id}`,
        { title: t.title, phase: t.phase_id, checklist: t.checklist.map((c) => ({ body: c.body })) },
        actor
      );
      if (r.created) created++;
      else skipped++;
    }
  })();
  return { created, skipped };
}

// ---------- Column settings ----------

export function addColumn(projectId: number, name: string) {
  const n = name.trim();
  if (!n) throw new BoardError(400, "invalid_field", "Column name can't be empty.");
  const cols = getColumns(projectId);
  // New columns go just before Done, so Done stays last.
  const doneIdx = cols.findIndex((c) => c.role === "done");
  const at = doneIdx === -1 ? cols.length : doneIdx;
  const d = db();
  d.transaction(() => {
    cols.forEach((c, i) => d.prepare("UPDATE board_columns SET position = ? WHERE id = ?").run(i >= at ? i + 1 : i, c.id));
    d.prepare("INSERT INTO board_columns (project_id, name, position) VALUES (?, ?, ?)").run(projectId, n, at);
  })();
}

export function renameColumn(projectId: number, columnId: number, name: string) {
  getColumn(projectId, columnId);
  const n = name.trim();
  if (!n) throw new BoardError(400, "invalid_field", "Column name can't be empty.");
  db().prepare("UPDATE board_columns SET name = ? WHERE id = ?").run(n, columnId);
}

export function shiftColumn(projectId: number, columnId: number, dir: -1 | 1) {
  const cols = getColumns(projectId);
  const i = cols.findIndex((c) => c.id === columnId);
  if (i === -1) throw new BoardError(400, "unknown_column", "Unknown column.");
  const j = i + dir;
  if (j < 0 || j >= cols.length) return;
  [cols[i], cols[j]] = [cols[j], cols[i]];
  const d = db();
  d.transaction(() => cols.forEach((c, k) => d.prepare("UPDATE board_columns SET position = ? WHERE id = ?").run(k, c.id)))();
}

export function archiveColumn(projectId: number, columnId: number) {
  const col = getColumn(projectId, columnId);
  if (col.role === "done" || col.role === "in_progress" || col.role === "scope") {
    throw new BoardError(400, "column_required", `“${col.name}” is used by the board's rules (start, in progress, done) and can't be archived. Rename it instead.`);
  }
  const n = (db().prepare("SELECT COUNT(*) c FROM board_cards WHERE column_id = ?").get(columnId) as { c: number }).c;
  if (n) throw new BoardError(409, "column_not_empty", `Move the ${n} card(s) out of “${col.name}” before archiving it.`);
  db().prepare("UPDATE board_columns SET archived_at = datetime('now') WHERE id = ?").run(columnId);
}

export function restoreColumn(projectId: number, columnId: number) {
  const c = db().prepare("SELECT id FROM board_columns WHERE id = ? AND project_id = ?").get(columnId, projectId);
  if (!c) throw new BoardError(400, "unknown_column", "Unknown column.");
  const pos = (db().prepare("SELECT COALESCE(MAX(position), -1) + 1 p FROM board_columns WHERE project_id = ? AND archived_at IS NULL").get(projectId) as { p: number }).p;
  db().prepare("UPDATE board_columns SET archived_at = NULL, position = ? WHERE id = ?").run(pos, columnId);
}

// ---------- Portfolio ----------

export type PortfolioRow = {
  project_id: number;
  name: string;
  address: string;
  status: string;
  current_phase: { number: number; name: string; label: string } | null;
  phases_set: boolean;
  active_phase_count: number;
  percent_complete: HeaderMetrics["percent_complete"];
  health: HeaderMetrics["health"] | "complete";
  days: HeaderMetrics["days"];
  overdue_count: number;
  spent: number;
  budget_total: number;
  phase_bar: PhaseBarItem[];
};

export function getPortfolio(userId: number, opts: { includeCompleted?: boolean; today?: string } = {}): PortfolioRow[] {
  const statuses = opts.includeCompleted ? ["planning", "active", "complete", "sold"] : ["planning", "active"];
  const projects = db()
    .prepare(
      `SELECT * FROM projects WHERE user_id = ? AND archived = 0 AND status IN (${statuses.map(() => "?").join(",")})
       ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'planning' THEN 1 ELSE 2 END, created_at DESC`
    )
    .all(userId, ...statuses) as Project[];
  return projects.map((p) => {
    const b = getBoard(p.id, opts);
    const complete = p.status === "complete" || p.status === "sold";
    return {
      project_id: p.id,
      name: p.name,
      address: p.address,
      status: p.status,
      current_phase: complete ? null : b.current_phase,
      phases_set: b.project.phases_set,
      active_phase_count: b.phases.filter((x) => x.status !== "skipped").length,
      percent_complete: b.metrics.percent_complete,
      health: complete ? "complete" : b.metrics.health,
      days: b.metrics.days,
      overdue_count: b.metrics.overdue_count,
      spent: b.metrics.spent,
      budget_total: b.metrics.budget_total,
      phase_bar: b.phase_bar,
    };
  });
}

