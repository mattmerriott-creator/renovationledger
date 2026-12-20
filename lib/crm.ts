// Deal CRM: seller leads moved through a fixed pipeline (Lead → Contacted →
// Property walked → Contract sent → Contract won → Closed, or Not interested).
// Shared by the CRM screens (through lib/crm-actions.ts), the /api/v1/crm
// routes and the MCP endpoint, so all three follow the same rules.
//
// Every lead belongs to one user. Every function takes that user's id and
// only ever touches their rows — a lead id from another account reads as
// "not found".

import getDb from "./db";
import { createProjectRecord } from "./projects";
import { ensureBoard, todayStr } from "./board";
import { CRM_STAGES, CrmStage, CRM_PROPERTY_TYPES, normalizeStage, stageName } from "./crm-stages";

export class CrmError extends Error {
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

export type CrmActor = { kind: "user" | "agent"; label: string };
export const CRM_USER_ACTOR: CrmActor = { kind: "user", label: "You" };

export type LeadRow = {
  id: number;
  user_id: number;
  stage: CrmStage;
  position: number;
  address: string;
  city: string;
  state: string;
  zip: string;
  property_type: string;
  beds: number;
  baths: number;
  sqft: number;
  lot_size: string;
  year_built: number;
  condition: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  asking_price: number;
  arv: number;
  source: string;
  notes: string;
  external_id: string | null;
  project_id: number | null;
  stage_changed_at: string;
  created_at: string;
  updated_at: string;
};

export type LeadView = LeadRow & {
  stage_name: string;
  spread: number | null; // ARV − asking, when both are known
  days_in_stage: number;
};

export type LeadActivity = {
  id: number;
  type: string;
  body: string;
  actor: "user" | "agent";
  actor_label: string;
  created_at: string;
};

// ---------- Input parsing ----------

const STRING_FIELDS = [
  "address", "city", "state", "zip", "property_type", "lot_size", "condition",
  "contact_name", "contact_phone", "contact_email", "source", "notes",
] as const;
const NUMBER_FIELDS = ["beds", "baths", "sqft", "year_built", "asking_price", "arv"] as const;

type StringField = (typeof STRING_FIELDS)[number];
type NumberField = (typeof NUMBER_FIELDS)[number];

export type LeadInput = Partial<Record<StringField, string>> &
  Partial<Record<NumberField, number>> & {
    stage?: CrmStage;
    external_id?: string | null;
  };

// Fields shown in the activity log when they change, with a label each.
const FIELD_LABELS: Record<StringField | NumberField, string> = {
  address: "Address", city: "City", state: "State", zip: "ZIP", property_type: "Property type",
  lot_size: "Lot size", condition: "Condition", contact_name: "Contact name", contact_phone: "Contact phone",
  contact_email: "Contact email", source: "Source", notes: "Notes",
  beds: "Beds", baths: "Baths", sqft: "Sq ft", year_built: "Year built", asking_price: "Asking price", arv: "ARV",
};
const MONEY = new Set(["asking_price", "arv"]);

// Numbers may arrive as numbers or as text an agent copied from a listing:
// "$185,000", "185k", "1,450". Empty text clears the field to 0.
function parseNumber(field: string, v: unknown): number {
  if (typeof v === "number" && isFinite(v)) return v;
  if (v === null) return 0;
  if (typeof v === "string") {
    const t = v.trim().toLowerCase().replace(/[$,\s]/g, "");
    if (t === "") return 0;
    const m = t.match(/^(-?\d+(?:\.\d+)?)(k|m)?$/);
    if (m) return Number(m[1]) * (m[2] === "k" ? 1_000 : m[2] === "m" ? 1_000_000 : 1);
  }
  throw new CrmError(400, "invalid_field", `'${field}' must be a number.`);
}

export function parseLeadInput(body: Record<string, unknown>): LeadInput {
  const out: LeadInput = {};
  for (const f of STRING_FIELDS) {
    if (!(f in body)) continue;
    const v = body[f];
    if (v === null) out[f] = "";
    else if (typeof v === "string") out[f] = v.trim();
    else if (typeof v === "number" && (f === "zip" || f === "lot_size")) out[f] = String(v);
    else throw new CrmError(400, "invalid_field", `'${f}' must be a string.`);
  }
  for (const f of NUMBER_FIELDS) {
    if (!(f in body)) continue;
    const n = parseNumber(f, body[f]);
    if (n < 0) throw new CrmError(400, "invalid_field", `'${f}' can't be negative.`);
    out[f] = f === "sqft" || f === "year_built" ? Math.round(n) : n;
  }
  if (out.state !== undefined) out.state = out.state.toUpperCase();
  if (out.property_type !== undefined && out.property_type !== "") {
    const pt = out.property_type.toLowerCase().replace(/[\s-]+/g, "_");
    if (!CRM_PROPERTY_TYPES.some((p) => p.key === pt)) {
      throw new CrmError(400, "invalid_field", `'property_type' must be one of: ${CRM_PROPERTY_TYPES.map((p) => p.key).join(", ")}.`);
    }
    out.property_type = pt;
  }
  if ("stage" in body) {
    const s = normalizeStage(body.stage);
    if (!s) throw new CrmError(400, "invalid_stage", `'stage' must be one of: ${CRM_STAGES.map((x) => x.key).join(", ")}.`);
    out.stage = s;
  }
  if ("external_id" in body) {
    const e = body.external_id;
    if (e === null || e === "") out.external_id = null;
    else if (typeof e === "string" || typeof e === "number") out.external_id = String(e).trim().slice(0, 200);
    else throw new CrmError(400, "invalid_field", "'external_id' must be a string.");
  }
  return out;
}

// ---------- Reads ----------

function daysSince(ts: string, now = Date.now()): number {
  const t = Date.parse(ts.includes("T") ? ts : ts.replace(" ", "T") + "Z");
  return isNaN(t) ? 0 : Math.max(0, Math.floor((now - t) / 86_400_000));
}

export function toView(row: LeadRow): LeadView {
  return {
    ...row,
    stage_name: stageName(row.stage),
    spread: row.arv > 0 && row.asking_price > 0 ? row.arv - row.asking_price : null,
    days_in_stage: daysSince(row.stage_changed_at),
  };
}

function getRow(userId: number, leadId: number): LeadRow {
  const row = getDb().prepare("SELECT * FROM crm_leads WHERE id = ? AND user_id = ?").get(leadId, userId) as
    | LeadRow
    | undefined;
  if (!row) throw new CrmError(404, "lead_not_found", "Lead not found.");
  return row;
}

export type LeadFilter = { stage?: CrmStage; q?: string; limit?: number };

export function listLeads(userId: number, filter: LeadFilter = {}): LeadView[] {
  const where = ["user_id = ?"];
  const args: (string | number)[] = [userId];
  if (filter.stage) {
    where.push("stage = ?");
    args.push(filter.stage);
  }
  if (filter.q && filter.q.trim()) {
    const like = `%${filter.q.trim().replace(/[%_]/g, (c) => "\\" + c)}%`;
    where.push(
      "(address LIKE ? ESCAPE '\\' OR city LIKE ? ESCAPE '\\' OR zip LIKE ? ESCAPE '\\' OR contact_name LIKE ? ESCAPE '\\' OR contact_phone LIKE ? ESCAPE '\\' OR notes LIKE ? ESCAPE '\\')"
    );
    args.push(like, like, like, like, like, like);
  }
  const order = CRM_STAGES.map((s, i) => `WHEN '${s.key}' THEN ${i}`).join(" ");
  const limit = filter.limit && filter.limit > 0 ? ` LIMIT ${Math.min(500, Math.floor(filter.limit))}` : "";
  const rows = getDb()
    .prepare(`SELECT * FROM crm_leads WHERE ${where.join(" AND ")} ORDER BY CASE stage ${order} END, position, id${limit}`)
    .all(...args) as LeadRow[];
  return rows.map(toView);
}

export function getLead(userId: number, leadId: number): LeadView & { activity: LeadActivity[] } {
  const row = getRow(userId, leadId);
  const activity = getDb()
    .prepare("SELECT id, type, body, actor, actor_label, created_at FROM crm_activities WHERE lead_id = ? ORDER BY id DESC")
    .all(leadId) as LeadActivity[];
  return { ...toView(row), activity };
}

export function getPipeline(userId: number) {
  const leads = listLeads(userId);
  const stages = CRM_STAGES.map((s) => {
    const inStage = leads.filter((l) => l.stage === s.key);
    return {
      key: s.key,
      name: s.name,
      count: inStage.length,
      asking_total: inStage.reduce((t, l) => t + l.asking_price, 0),
      arv_total: inStage.reduce((t, l) => t + l.arv, 0),
      lead_ids: inStage.map((l) => l.id),
    };
  });
  const open = leads.filter((l) => l.stage !== "closed" && l.stage !== "not_interested");
  return {
    stages,
    leads,
    totals: {
      leads: leads.length,
      open: open.length,
      under_contract: leads.filter((l) => l.stage === "contract_won").length,
      closed: leads.filter((l) => l.stage === "closed").length,
      open_spread: open.reduce((t, l) => t + (l.spread ?? 0), 0),
    },
  };
}

export type Pipeline = ReturnType<typeof getPipeline>;

// ---------- Writes ----------

export function logLeadActivity(leadId: number, type: string, body: string, actor: CrmActor) {
  getDb()
    .prepare("INSERT INTO crm_activities (lead_id, type, body, actor, actor_label) VALUES (?, ?, ?, ?, ?)")
    .run(leadId, type, body, actor.kind, actor.label);
}

function nextPosition(userId: number, stage: CrmStage): number {
  const r = getDb()
    .prepare("SELECT COALESCE(MAX(position), -1) + 1 p FROM crm_leads WHERE user_id = ? AND stage = ?")
    .get(userId, stage) as { p: number };
  return r.p;
}

function renumber(userId: number, stage: CrmStage, ids: number[]) {
  const st = getDb().prepare("UPDATE crm_leads SET position = ? WHERE id = ? AND user_id = ?");
  ids.forEach((id, i) => st.run(i, id, userId));
}

function idsInStage(userId: number, stage: CrmStage): number[] {
  return (
    getDb().prepare("SELECT id FROM crm_leads WHERE user_id = ? AND stage = ? ORDER BY position, id").all(userId, stage) as {
      id: number;
    }[]
  ).map((r) => r.id);
}

function fmtValue(field: string, v: unknown): string {
  if (MONEY.has(field) && typeof v === "number") return v ? `$${Math.round(v).toLocaleString("en-US")}` : "—";
  if (v === "" || v === 0 || v === null || v === undefined) return "—";
  return String(v);
}

// Creates a lead, or — when external_id matches one of the user's existing
// leads — updates that one instead, so an agent can safely retry.
export function createLead(userId: number, input: LeadInput, actor: CrmActor): { lead: LeadView; created: boolean } {
  if (input.external_id) {
    const existing = getDb()
      .prepare("SELECT id FROM crm_leads WHERE user_id = ? AND external_id = ?")
      .get(userId, input.external_id) as { id: number } | undefined;
    if (existing) return { lead: updateLead(userId, existing.id, input, actor), created: false };
  }
  if (!input.address) throw new CrmError(400, "address_required", "'address' is required.");
  const stage = input.stage ?? "lead";
  const d = getDb();
  const id = d.transaction(() => {
    const cols: string[] = ["user_id", "stage", "position"];
    const vals: (string | number | null)[] = [userId, stage, nextPosition(userId, stage)];
    for (const f of [...STRING_FIELDS, ...NUMBER_FIELDS]) {
      if (input[f] !== undefined) {
        cols.push(f);
        vals.push(input[f] as string | number);
      }
    }
    if (input.external_id) {
      cols.push("external_id");
      vals.push(input.external_id);
    }
    const res = d
      .prepare(`INSERT INTO crm_leads (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
      .run(...vals);
    const newId = Number(res.lastInsertRowid);
    logLeadActivity(newId, "created", `Added in ${stageName(stage)}`, actor);
    return newId;
  })();
  return { lead: toView(getRow(userId, id)), created: true };
}

export function updateLead(userId: number, leadId: number, input: LeadInput, actor: CrmActor): LeadView {
  const before = getRow(userId, leadId);
  const d = getDb();
  d.transaction(() => {
    const sets: string[] = [];
    const vals: (string | number | null)[] = [];
    const changes: string[] = [];
    for (const f of [...STRING_FIELDS, ...NUMBER_FIELDS]) {
      const v = input[f];
      if (v === undefined || v === before[f]) continue;
      if (f === "address" && v === "") throw new CrmError(400, "address_required", "'address' can't be blank.");
      sets.push(`${f} = ?`);
      vals.push(v);
      changes.push(f === "notes" ? "Notes updated" : `${FIELD_LABELS[f]}: ${fmtValue(f, before[f])} → ${fmtValue(f, v)}`);
    }
    if (input.external_id !== undefined && input.external_id !== before.external_id) {
      if (input.external_id) {
        const clash = d
          .prepare("SELECT id FROM crm_leads WHERE user_id = ? AND external_id = ? AND id != ?")
          .get(userId, input.external_id, leadId);
        if (clash) throw new CrmError(409, "duplicate_external_id", "Another lead already uses that external_id.");
      }
      sets.push("external_id = ?");
      vals.push(input.external_id);
    }
    if (sets.length) {
      sets.push("updated_at = datetime('now')");
      d.prepare(`UPDATE crm_leads SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`).run(...vals, leadId, userId);
    }
    if (changes.length) logLeadActivity(leadId, "updated", changes.join("\n"), actor);
    if (input.stage && input.stage !== before.stage) moveLead(userId, leadId, input.stage, undefined, actor);
  })();
  return toView(getRow(userId, leadId));
}

// Moves a lead to a stage (any stage — deals skip steps and fall back), at an
// optional 0-based position within it; without one it goes to the bottom.
// Reordering within the same stage is a move to the same stage.
export function moveLead(
  userId: number,
  leadId: number,
  stageRef: unknown,
  position: number | undefined,
  actor: CrmActor
): LeadView {
  const stage = normalizeStage(stageRef);
  if (!stage) throw new CrmError(400, "invalid_stage", `'stage' must be one of: ${CRM_STAGES.map((x) => x.key).join(", ")}.`);
  if (position !== undefined && (!Number.isInteger(position) || position < 0)) {
    throw new CrmError(400, "invalid_position", "'position' must be a whole number, 0 or more.");
  }
  const before = getRow(userId, leadId);
  const d = getDb();
  d.transaction(() => {
    const target = idsInStage(userId, stage).filter((id) => id !== leadId);
    const at = position === undefined ? target.length : Math.min(position, target.length);
    target.splice(at, 0, leadId);
    if (stage !== before.stage) {
      d.prepare(
        "UPDATE crm_leads SET stage = ?, stage_changed_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND user_id = ?"
      ).run(stage, leadId, userId);
      renumber(userId, before.stage, idsInStage(userId, before.stage));
      logLeadActivity(leadId, "moved", `${stageName(before.stage)} → ${stageName(stage)}`, actor);
    }
    renumber(userId, stage, target);
  })();
  return toView(getRow(userId, leadId));
}

export function addLeadNote(userId: number, leadId: number, body: unknown, actor: CrmActor): LeadActivity {
  getRow(userId, leadId);
  const text = typeof body === "string" ? body.trim() : "";
  if (!text) throw new CrmError(400, "note_required", "'body' is required.");
  const d = getDb();
  const res = d
    .prepare("INSERT INTO crm_activities (lead_id, type, body, actor, actor_label) VALUES (?, 'note', ?, ?, ?)")
    .run(leadId, text.slice(0, 5000), actor.kind, actor.label);
  d.prepare("UPDATE crm_leads SET updated_at = datetime('now') WHERE id = ?").run(leadId);
  return d
    .prepare("SELECT id, type, body, actor, actor_label, created_at FROM crm_activities WHERE id = ?")
    .get(Number(res.lastInsertRowid)) as LeadActivity;
}

export function deleteLead(userId: number, leadId: number) {
  const row = getRow(userId, leadId);
  const d = getDb();
  d.transaction(() => {
    d.prepare("DELETE FROM crm_leads WHERE id = ? AND user_id = ?").run(leadId, userId);
    renumber(userId, row.stage, idsInStage(userId, row.stage));
  })();
}

// Turns a deal into a RenovationLedger project (address, property facts,
// ARV, and the asking price as a starting purchase price), links the two, and
// sets up the project's rehab board. Running it again returns the project
// already linked. With start: true the project goes straight to Active with
// today as its start date — the "deal closed, rehab starts" hand-off.
export type ConvertResult = { project_id: number; created: boolean; started: boolean; board_url: string };

export function convertLeadToProject(
  userId: number,
  leadId: number,
  actor: CrmActor,
  opts: { start?: boolean } = {}
): ConvertResult {
  const lead = getRow(userId, leadId);
  const d = getDb();
  return d.transaction((): ConvertResult => {
    let projectId: number | null = null;
    let created = false;
    if (lead.project_id) {
      const still = d.prepare("SELECT id FROM projects WHERE id = ? AND user_id = ?").get(lead.project_id, userId);
      if (still) projectId = lead.project_id;
    }
    if (!projectId) {
      projectId = createProjectRecord(userId, {
        name: lead.address,
        address: lead.address,
        city: lead.city,
        state: lead.state,
        zip: lead.zip,
        property_type:
      lead.property_type === "multi_family" ? "multi_family" : lead.property_type === "commercial" ? "commercial" : "single_family",
        status: "planning",
        purchase_price: lead.asking_price,
        arv: lead.arv || undefined,
        beds: lead.beds,
        baths: lead.baths,
        sqft: lead.sqft,
        notes: lead.notes,
      }).projectId;
      created = true;
      d.prepare("UPDATE crm_leads SET project_id = ?, updated_at = datetime('now') WHERE id = ?").run(projectId, leadId);
      logLeadActivity(leadId, "project", "Created a project from this lead", actor);
    }
    ensureBoard(projectId);

    let started = false;
    if (opts.start) {
      const p = d.prepare("SELECT status, start_date FROM projects WHERE id = ?").get(projectId) as { status: string; start_date: string };
      if (p.status === "planning") {
        d.prepare("UPDATE projects SET status = 'active', start_date = CASE WHEN start_date = '' THEN ? ELSE start_date END WHERE id = ?").run(
          todayStr(),
          projectId
        );
        logLeadActivity(leadId, "project", "Rehab started — project is Active on the renovation board", actor);
        started = true;
      }
    }
    return { project_id: projectId, created, started, board_url: `/projects/${projectId}/board` };
  })();
}

// The closing hand-off in one step: marks the deal Closed (if it isn't yet)
// and pushes it into the renovation workflow — an Active project with its
// rehab board ready.
export function startRehabFromLead(userId: number, leadId: number, actor: CrmActor): ConvertResult & { lead: LeadView } {
  const before = getRow(userId, leadId);
  if (before.stage === "not_interested") {
    throw new CrmError(409, "lead_not_interested", "This lead is marked Not interested. Move it to Closed first.");
  }
  return getDb().transaction(() => {
    if (before.stage !== "closed") moveLead(userId, leadId, "closed", undefined, actor);
    const r = convertLeadToProject(userId, leadId, actor, { start: true });
    return { ...r, lead: toView(getRow(userId, leadId)) };
  })();
}
