// MCP (Model Context Protocol) server for the deal CRM, served at /api/mcp
// over Streamable HTTP. Stateless: every request is a JSON-RPC message (or a
// batch) POSTed with the same `Authorization: Bearer rl_live_...` key the
// REST API uses, and every answer is a plain JSON response — no sessions, no
// server-sent events. Tools call the same lib/crm.ts functions as the screens.

import { User } from "./db";
import {
  CrmActor,
  CrmError,
  addLeadNote,
  convertLeadToProject,
  createLead,
  deleteLead,
  getLead,
  getPipeline,
  listLeads,
  moveLead,
  parseLeadInput,
  startRehabFromLead,
  updateLead,
} from "./crm";
import { CRM_STAGE_KEYS, CRM_PROPERTY_TYPES, normalizeStage } from "./crm-stages";

export const MCP_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
export const SERVER_INFO = { name: "renovationledger-crm", title: "RenovationLedger CRM", version: "1.0.0" };

type Json = Record<string, unknown>;
export type JsonRpcRequest = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Json };
export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: string | number | null; result: unknown }
  | { jsonrpc: "2.0"; id: string | number | null; error: { code: number; message: string; data?: unknown } };

// ---------- Tool definitions ----------

const leadId = { type: "integer", description: "The lead's id (from crm_list_leads or crm_pipeline)." };
const stage = {
  type: "string",
  enum: CRM_STAGE_KEYS,
  description:
    "Pipeline stage: lead → contacted → property_walked → contract_sent → contract_won → closed, or not_interested (from any stage).",
};
const money = (d: string) => ({ type: ["number", "string"], description: `${d} in dollars. Numbers or text like "185000", "$185,000" or "185k".` });

const leadFields: Json = {
  address: { type: "string", description: "Street address." },
  city: { type: "string" },
  state: { type: "string", description: "Two-letter state." },
  zip: { type: "string" },
  property_type: { type: "string", enum: CRM_PROPERTY_TYPES.map((p) => p.key) },
  beds: { type: "number" },
  baths: { type: "number" },
  sqft: { type: "number", description: "Living area, square feet." },
  lot_size: { type: "string", description: 'Free text, e.g. "0.25 ac" or "50x140".' },
  year_built: { type: "integer" },
  condition: { type: "string", description: "Condition / repairs needed, free text." },
  contact_name: { type: "string", description: "Seller or contact name." },
  contact_phone: { type: "string" },
  contact_email: { type: "string" },
  asking_price: money("Seller's asking price"),
  arv: money("After-repair value"),
  source: { type: "string", description: 'Where the lead came from, e.g. "Direct mail", "Facebook", "Driving for dollars".' },
  notes: { type: "string", description: "General notes on the lead (replaces existing notes). Use crm_add_note to append a dated note instead." },
};

export const CRM_TOOLS = [
  {
    name: "crm_pipeline",
    title: "CRM pipeline summary",
    description: "Every stage of the deal pipeline in order with lead counts, asking/ARV totals and lead ids, plus every lead and headline totals.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "crm_list_leads",
    title: "List CRM leads",
    description: "List leads, optionally filtered to one stage and/or a search over address, city, ZIP, contact name, phone and notes.",
    inputSchema: {
      type: "object",
      properties: {
        stage,
        query: { type: "string", description: "Search text." },
        limit: { type: "integer", description: "Max leads to return (up to 500)." },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "crm_get_lead",
    title: "Get a CRM lead",
    description: "One lead with all its fields, the ARV − asking spread, days in stage, and its activity log (moves, edits, notes; newest first).",
    inputSchema: { type: "object", properties: { lead_id: leadId }, required: ["lead_id"] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "crm_create_lead",
    title: "Create a CRM lead",
    description:
      "Add a lead. It starts in the 'lead' stage unless stage is given. Pass external_id (your own id for the lead) to make retries safe: if a lead with that external_id exists it is updated instead of duplicated.",
    inputSchema: {
      type: "object",
      properties: { ...leadFields, stage, external_id: { type: "string", description: "Your id for this lead, for idempotent retries." } },
      required: ["address"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "crm_update_lead",
    title: "Update a CRM lead",
    description: "Change any fields on a lead. Only the fields you pass change. Passing stage moves it to that stage.",
    inputSchema: { type: "object", properties: { lead_id: leadId, ...leadFields, stage }, required: ["lead_id"] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "crm_move_lead",
    title: "Move a CRM lead to a stage",
    description: "Move a lead to a pipeline stage. Any stage can be reached from any other. Optional 0-based position within the stage (default: bottom).",
    inputSchema: {
      type: "object",
      properties: { lead_id: leadId, stage, position: { type: "integer", minimum: 0 } },
      required: ["lead_id", "stage"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "crm_add_note",
    title: "Add a note to a CRM lead",
    description: "Append a note (call summary, walkthrough findings, offer details) to the lead's activity log.",
    inputSchema: { type: "object", properties: { lead_id: leadId, body: { type: "string" } }, required: ["lead_id", "body"] },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "crm_delete_lead",
    title: "Delete a CRM lead",
    description: "Permanently delete a lead and its activity log. Prefer moving it to not_interested unless it was entered by mistake.",
    inputSchema: { type: "object", properties: { lead_id: leadId }, required: ["lead_id"] },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "crm_start_rehab",
    title: "Close the deal and start the rehab",
    description:
      "The closing hand-off: marks the lead Closed (if it isn't already) and pushes it into the renovation workflow — creates the RenovationLedger project (or reuses the linked one), sets it Active with today as the start date, and sets up its rehab board. Use this when a deal closes. Safe to repeat.",
    inputSchema: { type: "object", properties: { lead_id: leadId }, required: ["lead_id"] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "crm_convert_to_project",
    title: "Create a project from a CRM lead",
    description:
      "Create a RenovationLedger rehab project from a won deal (address, property facts, ARV, asking price as purchase price) and link it to the lead. Returns the existing project if already converted. Leaves the lead's stage alone and the project in Planning unless start is true; for a closed deal use crm_start_rehab.",
    inputSchema: {
      type: "object",
      properties: { lead_id: leadId, start: { type: "boolean", description: "Also make the project Active on the renovation board." } },
      required: ["lead_id"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
] as const;

// ---------- Tool calls ----------

function requireLeadId(args: Json): number {
  const n = Number(args.lead_id);
  if (!Number.isInteger(n) || n <= 0) throw new CrmError(400, "lead_id_required", "'lead_id' is required.");
  return n;
}

function fieldsOnly(args: Json): Json {
  const { lead_id: _ignored, ...rest } = args;
  return rest;
}

export function callCrmTool(user: User, actor: CrmActor, name: string, args: Json): unknown {
  switch (name) {
    case "crm_pipeline":
      return getPipeline(user.id);
    case "crm_list_leads": {
      const s = args.stage === undefined || args.stage === "" ? undefined : normalizeStage(args.stage);
      if (s === null) throw new CrmError(400, "invalid_stage", "Unknown stage.");
      const leads = listLeads(user.id, {
        stage: s,
        q: typeof args.query === "string" ? args.query : undefined,
        limit: typeof args.limit === "number" ? args.limit : undefined,
      });
      return { count: leads.length, leads };
    }
    case "crm_get_lead":
      return { lead: getLead(user.id, requireLeadId(args)) };
    case "crm_create_lead": {
      const r = createLead(user.id, parseLeadInput(args), actor);
      return { created: r.created, lead: r.lead };
    }
    case "crm_update_lead":
      return { lead: updateLead(user.id, requireLeadId(args), parseLeadInput(fieldsOnly(args)), actor) };
    case "crm_move_lead": {
      const pos = args.position === undefined || args.position === null ? undefined : Number(args.position);
      return { lead: moveLead(user.id, requireLeadId(args), args.stage, pos, actor) };
    }
    case "crm_add_note":
      return { note: addLeadNote(user.id, requireLeadId(args), args.body, actor) };
    case "crm_delete_lead": {
      const id = requireLeadId(args);
      deleteLead(user.id, id);
      return { deleted: true, lead_id: id };
    }
    case "crm_start_rehab":
      return startRehabFromLead(user.id, requireLeadId(args), actor);
    case "crm_convert_to_project":
      return convertLeadToProject(user.id, requireLeadId(args), actor, { start: args.start === true });
    default:
      throw new McpMethodError(-32602, `Unknown tool: ${name}`);
  }
}

class McpMethodError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

// ---------- JSON-RPC dispatch ----------

// Handles one JSON-RPC message. Returns null for notifications (no id),
// which get no response.
export function handleMcpMessage(user: User, actor: CrmActor, msg: unknown): JsonRpcResponse | null {
  const m = msg as Partial<JsonRpcRequest> | null;
  const id = m && (typeof m.id === "string" || typeof m.id === "number") ? m.id : null;
  const isNotification = !m || !("id" in m) || m.id === undefined;
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") {
    return isNotification && m && typeof m.method === "string"
      ? null
      : { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid request." } };
  }
  if (isNotification) return null; // notifications/initialized, notifications/cancelled, …

  const params = (m.params && typeof m.params === "object" ? m.params : {}) as Json;
  try {
    switch (m.method) {
      case "initialize": {
        const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: MCP_PROTOCOL_VERSIONS.includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO,
            instructions:
              "Deal CRM for a real estate investor. Leads move through stages: lead, contacted, property_walked, contract_sent, contract_won, closed, not_interested. " +
              "Look a lead up with crm_list_leads (query by address or seller name) before creating one, or pass external_id so retries don't duplicate. " +
              "Log call and walkthrough details with crm_add_note. When a deal closes, use crm_start_rehab to push it into the renovation workflow (project + rehab board). Every change is recorded on the lead with this API key's name.",
          },
        };
      }
      case "ping":
        return { jsonrpc: "2.0", id, result: {} };
      case "tools/list":
        return { jsonrpc: "2.0", id, result: { tools: CRM_TOOLS } };
      case "tools/call": {
        const name = String(params.name ?? "");
        const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Json;
        try {
          const out = callCrmTool(user, actor, name, args);
          return {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
              structuredContent: out,
              isError: false,
            },
          };
        } catch (e) {
          // Rule violations (bad stage, missing lead) go back to the model as
          // a tool error it can read and correct, not a protocol error.
          if (e instanceof CrmError) {
            return {
              jsonrpc: "2.0",
              id,
              result: { content: [{ type: "text", text: `Error (${e.code}): ${e.message}` }], isError: true },
            };
          }
          throw e;
        }
      }
      case "resources/list":
        return { jsonrpc: "2.0", id, result: { resources: [] } };
      case "prompts/list":
        return { jsonrpc: "2.0", id, result: { prompts: [] } };
      default:
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${m.method}` } };
    }
  } catch (e) {
    if (e instanceof McpMethodError) return { jsonrpc: "2.0", id, error: { code: e.code, message: e.message } };
    console.error("mcp error", e);
    return { jsonrpc: "2.0", id, error: { code: -32603, message: "Internal error." } };
  }
}
