import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import getDb from "@/lib/db";
import * as Crm from "@/lib/crm";
import { makeUser } from "./fixtures";

import * as pipelineRoute from "@/app/api/v1/crm/route";
import * as leadsRoute from "@/app/api/v1/crm/leads/route";
import * as leadRoute from "@/app/api/v1/crm/leads/[leadId]/route";
import * as moveRoute from "@/app/api/v1/crm/leads/[leadId]/move/route";
import * as notesRoute from "@/app/api/v1/crm/leads/[leadId]/notes/route";
import * as convertRoute from "@/app/api/v1/crm/leads/[leadId]/convert/route";
import * as startRoute from "@/app/api/v1/crm/leads/[leadId]/start-rehab/route";
import * as Board from "@/lib/board";
import * as mcpRoute from "@/app/api/mcp/route";

const BASE = "http://localhost/api";

function req(method: string, path: string, key: string | null, body?: unknown) {
  const h: Record<string, string> = {};
  if (key) h.authorization = `Bearer ${key}`;
  let b: string | undefined;
  if (body !== undefined) {
    h["content-type"] = "application/json";
    b = JSON.stringify(body);
  }
  return new NextRequest(`${BASE}${path}`, { method, headers: h, body: b });
}
const p = (leadId: number | string) => ({ params: Promise.resolve({ leadId: String(leadId) }) });

let key: string;
let userId: number;

beforeEach(() => {
  ({ key, userId } = makeUser("pro"));
});

async function create(body: Record<string, unknown>, k = key) {
  const res = await leadsRoute.POST(req("POST", "/v1/crm/leads", k, body));
  return { status: res.status, json: await res.json() };
}

describe("CRM API auth (paid feature)", () => {
  it("401 without a key, 403 on the free plan", async () => {
    expect((await pipelineRoute.GET(req("GET", "/v1/crm", null))).status).toBe(401);
    const free = makeUser("free");
    expect((await pipelineRoute.GET(req("GET", "/v1/crm", free.key))).status).toBe(403);
    expect((await create({ address: "1 Free St" }, free.key)).status).toBe(403);
  });

  it("another account's lead is 404 for every route", async () => {
    const { json } = await create({ address: "9 Private Ln" });
    const other = makeUser("pro");
    const id = json.lead.id;
    expect((await leadRoute.GET(req("GET", `/v1/crm/leads/${id}`, other.key), p(id))).status).toBe(404);
    expect((await leadRoute.PATCH(req("PATCH", `/v1/crm/leads/${id}`, other.key, { arv: 1 }), p(id))).status).toBe(404);
    expect((await moveRoute.POST(req("POST", `/v1/crm/leads/${id}/move`, other.key, { stage: "closed" }), p(id))).status).toBe(404);
    expect((await leadRoute.DELETE(req("DELETE", `/v1/crm/leads/${id}`, other.key), p(id))).status).toBe(404);
    const list = await (await leadsRoute.GET(req("GET", "/v1/crm/leads", other.key))).json();
    expect(list.leads).toHaveLength(0);
  });
});

describe("leads", () => {
  it("creates in the Lead stage with property, contact, asking and ARV", async () => {
    const { status, json } = await create({
      address: "1412 N Elm St",
      city: "Tulsa",
      state: "ok",
      beds: 3,
      baths: 1.5,
      sqft: "1,250",
      contact_name: "Pat Seller",
      contact_phone: "918-555-0100",
      asking_price: "$120,000",
      arv: "210k",
    });
    expect(status).toBe(201);
    const l = json.lead;
    expect(l.stage).toBe("lead");
    expect(l.state).toBe("OK");
    expect(l.sqft).toBe(1250);
    expect(l.asking_price).toBe(120000);
    expect(l.arv).toBe(210000);
    expect(l.spread).toBe(90000);
    expect(l.contact_phone).toBe("918-555-0100");
  });

  it("requires an address and rejects bad values", async () => {
    expect((await create({ city: "Tulsa" })).json.code).toBe("address_required");
    expect((await create({ address: "x", arv: "lots" })).status).toBe(400);
    expect((await create({ address: "x", stage: "maybe" })).json.code).toBe("invalid_stage");
    expect((await create({ address: "x", property_type: "castle" })).status).toBe(400);
  });

  it("external_id makes create idempotent (201 then 200, one row)", async () => {
    const a = await create({ external_id: "bot-77", address: "5 Oak", asking_price: 90000 });
    const b = await create({ external_id: "bot-77", address: "5 Oak Ave", asking_price: 85000 });
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.json.lead.id).toBe(a.json.lead.id);
    expect(b.json.lead.address).toBe("5 Oak Ave");
    expect(b.json.lead.asking_price).toBe(85000);
    expect(Crm.listLeads(userId)).toHaveLength(1);
  });

  it("PATCH updates fields and logs the change with the key's name", async () => {
    const { json } = await create({ address: "7 Pine", arv: 150000 });
    const id = json.lead.id;
    const res = await leadRoute.PATCH(req("PATCH", `/v1/crm/leads/${id}`, key, { arv: 175000, contact_name: "Lee" }), p(id));
    expect(res.status).toBe(200);
    const detail = (await (await leadRoute.GET(req("GET", `/v1/crm/leads/${id}`, key), p(id))).json()).lead;
    expect(detail.arv).toBe(175000);
    expect(detail.contact_name).toBe("Lee");
    const upd = detail.activity.find((a: { type: string }) => a.type === "updated");
    expect(upd.body).toContain("ARV: $150,000 → $175,000");
    expect(upd.actor).toBe("agent");
    expect(upd.actor_label).toBe("Renovation Rob");
  });

  it("list filters by stage and search", async () => {
    await create({ address: "1 A St", contact_name: "Jordan" });
    await create({ address: "2 B St", stage: "contacted" });
    const byStage = await (await leadsRoute.GET(req("GET", "/v1/crm/leads?stage=Contacted", key))).json();
    expect(byStage.leads.map((l: { address: string }) => l.address)).toEqual(["2 B St"]);
    const byQ = await (await leadsRoute.GET(req("GET", "/v1/crm/leads?q=jord", key))).json();
    expect(byQ.leads.map((l: { address: string }) => l.address)).toEqual(["1 A St"]);
  });

  it("delete removes the lead and its activity", async () => {
    const { json } = await create({ address: "3 Gone Rd" });
    const id = json.lead.id;
    expect((await leadRoute.DELETE(req("DELETE", `/v1/crm/leads/${id}`, key), p(id))).status).toBe(200);
    expect((await leadRoute.GET(req("GET", `/v1/crm/leads/${id}`, key), p(id))).status).toBe(404);
    expect(getDb().prepare("SELECT COUNT(*) c FROM crm_activities WHERE lead_id = ?").get(id)).toEqual({ c: 0 });
  });
});

describe("pipeline workflow", () => {
  it("moves through every stage, by key or by name, and logs each move", async () => {
    const { json } = await create({ address: "10 Flow St" });
    const id = json.lead.id;
    for (const stage of ["contacted", "Property walked", "contract-sent", "contract_won", "closed"]) {
      const res = await moveRoute.POST(req("POST", `/v1/crm/leads/${id}/move`, key, { stage }), p(id));
      expect(res.status).toBe(200);
    }
    const lead = Crm.getLead(userId, id);
    expect(lead.stage).toBe("closed");
    const moves = lead.activity.filter((a) => a.type === "moved").map((a) => a.body).reverse();
    expect(moves).toEqual([
      "Lead → Contacted",
      "Contacted → Property walked",
      "Property walked → Contract sent",
      "Contract sent → Contract won",
      "Contract won → Closed",
    ]);
  });

  it("not interested is reachable from any stage, and a bad stage is 400", async () => {
    const { json } = await create({ address: "11 Dead End", stage: "contract_sent" });
    const id = json.lead.id;
    const ok = await moveRoute.POST(req("POST", `/v1/crm/leads/${id}/move`, key, { stage: "not_interested" }), p(id));
    expect((await ok.json()).lead.stage).toBe("not_interested");
    const bad = await moveRoute.POST(req("POST", `/v1/crm/leads/${id}/move`, key, { stage: "archived" }), p(id));
    expect(bad.status).toBe(400);
  });

  it("positions stay contiguous when moving and reordering", async () => {
    const a = (await create({ address: "A" })).json.lead.id;
    const b = (await create({ address: "B" })).json.lead.id;
    const c = (await create({ address: "C" })).json.lead.id;
    Crm.moveLead(userId, c, "lead", 0, Crm.CRM_USER_ACTOR);
    const pipe = Crm.getPipeline(userId);
    expect(pipe.stages[0].lead_ids).toEqual([c, a, b]);
    Crm.moveLead(userId, a, "contacted", undefined, Crm.CRM_USER_ACTOR);
    const rows = getDb().prepare("SELECT id, position FROM crm_leads WHERE user_id = ? AND stage = 'lead' ORDER BY position").all(userId);
    expect(rows).toEqual([
      { id: c, position: 0 },
      { id: b, position: 1 },
    ]);
  });

  it("pipeline returns all seven stages in order with totals", async () => {
    await create({ address: "1", asking_price: 100000, arv: 180000 });
    await create({ address: "2", stage: "contract_won", asking_price: 50000, arv: 120000 });
    await create({ address: "3", stage: "not_interested", asking_price: 1, arv: 2 });
    const pipe = await (await pipelineRoute.GET(req("GET", "/v1/crm", key))).json();
    expect(pipe.stages.map((s: { key: string }) => s.key)).toEqual([
      "lead", "contacted", "property_walked", "contract_sent", "contract_won", "closed", "not_interested",
    ]);
    expect(pipe.totals).toMatchObject({ leads: 3, open: 2, under_contract: 1, closed: 0, open_spread: 150000 });
  });

  it("notes are added to the activity log", async () => {
    const id = (await create({ address: "12 Note Ct" })).json.lead.id;
    const res = await notesRoute.POST(req("POST", `/v1/crm/leads/${id}/notes`, key, { body: "Seller wants 30-day close" }), p(id));
    expect(res.status).toBe(201);
    expect(Crm.getLead(userId, id).activity[0]).toMatchObject({ type: "note", body: "Seller wants 30-day close" });
    const empty = await notesRoute.POST(req("POST", `/v1/crm/leads/${id}/notes`, key, { body: " " }), p(id));
    expect(empty.status).toBe(400);
  });

  it("convert creates one linked project", async () => {
    const id = (await create({ address: "13 Won Way", city: "Tulsa", sqft: 1400, asking_price: 95000, arv: 200000, stage: "contract_won" })).json.lead.id;
    const r1 = await convertRoute.POST(req("POST", `/v1/crm/leads/${id}/convert`, key), p(id));
    expect(r1.status).toBe(201);
    const { project_id } = await r1.json();
    const proj = getDb().prepare("SELECT * FROM projects WHERE id = ?").get(project_id) as Record<string, unknown>;
    expect(proj).toMatchObject({ user_id: userId, address: "13 Won Way", purchase_price: 95000, arv: 200000, sqft: 1400 });
    const r2 = await convertRoute.POST(req("POST", `/v1/crm/leads/${id}/convert`, key), p(id));
    expect(r2.status).toBe(200);
    expect((await r2.json()).project_id).toBe(project_id);
  });
});

describe("closing hand-off to the renovation workflow", () => {
  const project = (id: number) => getDb().prepare("SELECT * FROM projects WHERE id = ?").get(id) as Record<string, unknown>;

  it("start-rehab closes the deal, creates an Active project and sets up its board", async () => {
    const id = (await create({ address: "30 Close St", stage: "contract_won", asking_price: 80000, arv: 170000 })).json.lead.id;
    const res = await startRoute.POST(req("POST", `/v1/crm/leads/${id}/start-rehab`, key), p(id));
    expect(res.status).toBe(201);
    const r = await res.json();
    expect(r.lead.stage).toBe("closed");
    expect(r.started).toBe(true);
    expect(r.board_url).toBe(`/projects/${r.project_id}/board`);
    expect(project(r.project_id)).toMatchObject({ status: "active", start_date: Board.todayStr(), purchase_price: 80000, arv: 170000 });
    expect(Board.getColumns(r.project_id).length).toBeGreaterThan(0);
    expect(Board.getPortfolio(userId).map((x) => x.project_id)).toContain(r.project_id);
  });

  it("is safe to repeat and reuses a project created earlier in Planning", async () => {
    const id = (await create({ address: "31 Again Ave", stage: "contract_won" })).json.lead.id;
    const conv = await (await convertRoute.POST(req("POST", `/v1/crm/leads/${id}/convert`, key), p(id))).json();
    expect(project(conv.project_id).status).toBe("planning");
    Crm.moveLead(userId, id, "closed", undefined, Crm.CRM_USER_ACTOR);
    const r1 = await (await startRoute.POST(req("POST", `/v1/crm/leads/${id}/start-rehab`, key), p(id))).json();
    expect(r1).toMatchObject({ project_id: conv.project_id, created: false, started: true });
    expect(project(conv.project_id).status).toBe("active");
    const r2 = await startRoute.POST(req("POST", `/v1/crm/leads/${id}/start-rehab`, key), p(id));
    expect(r2.status).toBe(200);
    expect((await r2.json()).started).toBe(false);
    expect(getDb().prepare("SELECT COUNT(*) c FROM projects WHERE user_id = ?").get(userId)).toEqual({ c: 1 });
  });

  it("won't start a lead marked Not interested", async () => {
    const id = (await create({ address: "32 Nope Rd", stage: "not_interested" })).json.lead.id;
    const res = await startRoute.POST(req("POST", `/v1/crm/leads/${id}/start-rehab`, key), p(id));
    expect(res.status).toBe(409);
  });
});

describe("MCP endpoint", () => {
  let rpcId = 0;
  async function rpc(method: string, params?: unknown, k: string | null = key) {
    const res = await mcpRoute.POST(req("POST", "/mcp", k, { jsonrpc: "2.0", id: ++rpcId, method, params }));
    return { status: res.status, json: res.status === 202 ? null : await res.json(), headers: res.headers };
  }
  async function call(name: string, args: Record<string, unknown> = {}) {
    const r = await rpc("tools/call", { name, arguments: args });
    return r.json.result as { isError: boolean; structuredContent: Record<string, any>; content: { text: string }[] };
  }

  it("needs a paid key; 401 carries WWW-Authenticate", async () => {
    const r = await rpc("tools/list", undefined, null);
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toMatch(/^Bearer/);
    expect((await rpc("tools/list", undefined, makeUser("free").key)).status).toBe(403);
  });

  it("initialize, notifications and tools/list", async () => {
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    expect(init.json.result.protocolVersion).toBe("2025-06-18");
    expect(init.json.result.capabilities.tools).toBeDefined();
    const note = await mcpRoute.POST(req("POST", "/mcp", key, { jsonrpc: "2.0", method: "notifications/initialized" }));
    expect(note.status).toBe(202);
    const list = await rpc("tools/list");
    const names = list.json.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(
      expect.arrayContaining(["crm_pipeline", "crm_list_leads", "crm_get_lead", "crm_create_lead", "crm_update_lead", "crm_move_lead", "crm_add_note", "crm_delete_lead", "crm_start_rehab"])
    );
    expect((await rpc("nope/method")).json.error.code).toBe(-32601);
  });

  it("full read/write cycle through tools", async () => {
    const c = await call("crm_create_lead", { address: "20 Bot Blvd", contact_name: "Sam", contact_phone: "918-555-0199", asking_price: 140000, arv: "235,000" });
    expect(c.isError).toBe(false);
    const id = c.structuredContent.lead.id;
    expect(c.structuredContent.lead.spread).toBe(95000);

    expect((await call("crm_update_lead", { lead_id: id, beds: 4, notes: "Motivated" })).structuredContent.lead.beds).toBe(4);
    expect((await call("crm_move_lead", { lead_id: id, stage: "property_walked" })).structuredContent.lead.stage).toBe("property_walked");
    expect((await call("crm_add_note", { lead_id: id, body: "Walked it: needs HVAC" })).isError).toBe(false);

    const got = (await call("crm_get_lead", { lead_id: id })).structuredContent.lead;
    expect(got.notes).toBe("Motivated");
    expect(got.activity[0].body).toBe("Walked it: needs HVAC");
    expect(got.activity.every((a: { actor: string }) => a.actor === "agent")).toBe(true);

    const listed = (await call("crm_list_leads", { stage: "property_walked" })).structuredContent;
    expect(listed.count).toBe(1);
    expect((await call("crm_pipeline")).structuredContent.totals.open).toBe(1);

    const started = (await call("crm_start_rehab", { lead_id: id })).structuredContent;
    expect(started.lead.stage).toBe("closed");
    expect(started.board_url).toMatch(/^\/projects\/\d+\/board$/);

    expect((await call("crm_delete_lead", { lead_id: id })).structuredContent.deleted).toBe(true);
    expect(Crm.listLeads(userId)).toHaveLength(0);
  });

  it("rule errors come back as tool errors the model can read", async () => {
    const r = await call("crm_move_lead", { lead_id: 999999, stage: "closed" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("Lead not found");
    const bad = await call("crm_create_lead", { address: "x", stage: "won?" });
    expect(bad.isError).toBe(true);
  });

  it("answers a JSON-RPC batch", async () => {
    const res = await mcpRoute.POST(
      req("POST", "/mcp", key, [
        { jsonrpc: "2.0", id: 1, method: "ping" },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 2, method: "tools/list" },
      ])
    );
    const out = await res.json();
    expect(out.map((r: { id: number }) => r.id)).toEqual([1, 2]);
  });
});
