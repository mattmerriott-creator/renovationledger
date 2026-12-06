import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import getDb from "@/lib/db";
import * as Board from "@/lib/board";
import { makeUser, makeBrewer, addExpense, lineId, budgetSnapshot } from "./fixtures";

import * as boardRoute from "@/app/api/v1/projects/[id]/board/route";
import * as cardsRoute from "@/app/api/v1/projects/[id]/board/cards/route";
import * as cardRoute from "@/app/api/v1/projects/[id]/board/cards/[cardId]/route";
import * as moveRoute from "@/app/api/v1/projects/[id]/board/cards/[cardId]/move/route";
import * as notesRoute from "@/app/api/v1/projects/[id]/board/cards/[cardId]/notes/route";
import * as photosRoute from "@/app/api/v1/projects/[id]/board/cards/[cardId]/photos/route";
import * as depsRoute from "@/app/api/v1/projects/[id]/board/cards/[cardId]/dependencies/route";
import * as depRoute from "@/app/api/v1/projects/[id]/board/cards/[cardId]/dependencies/[dependsOnId]/route";
import * as txRoute from "@/app/api/v1/projects/[id]/board/cards/[cardId]/transactions/route";
import * as phasesRoute from "@/app/api/v1/projects/[id]/phases/route";
import * as portfolioRoute from "@/app/api/v1/boards/portfolio/route";

const BASE = "http://localhost/api/v1";

function req(method: string, path: string, key: string | null, body?: unknown, raw?: BodyInit, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { ...headers };
  if (key) h.authorization = `Bearer ${key}`;
  let b: BodyInit | undefined = raw;
  if (body !== undefined) {
    h["content-type"] = "application/json";
    b = JSON.stringify(body);
  }
  return new NextRequest(`${BASE}${path}`, { method, headers: h, body: b });
}
const p = <T extends Record<string, string>>(v: T) => ({ params: Promise.resolve(v) });

let key: string;
let userId: number;
let pid: number;

beforeEach(() => {
  ({ key, userId } = makeUser("pro"));
  pid = makeBrewer(userId);
});

async function createCard(body: Record<string, unknown>) {
  const res = await cardsRoute.POST(req("POST", `/projects/${pid}/board/cards`, key, body), p({ id: String(pid) }));
  return { status: res.status, json: await res.json() };
}

describe("board API auth", () => {
  it("401 without a key, 401 with a bad key", async () => {
    const r1 = await boardRoute.GET(req("GET", `/projects/${pid}/board`, null), p({ id: String(pid) }));
    expect(r1.status).toBe(401);
    const r2 = await boardRoute.GET(req("GET", `/projects/${pid}/board`, "rl_live_nope"), p({ id: String(pid) }));
    expect(r2.status).toBe(401);
  });

  it("403 on the free plan, 404 on someone else's project", async () => {
    const free = makeUser("free");
    const r1 = await boardRoute.GET(req("GET", `/projects/${pid}/board`, free.key), p({ id: String(pid) }));
    expect(r1.status).toBe(403);
    const other = makeUser("pro");
    const r2 = await boardRoute.GET(req("GET", `/projects/${pid}/board`, other.key), p({ id: String(pid) }));
    expect(r2.status).toBe(404);
  });

  it("GET board returns columns, phases and metrics", async () => {
    const res = await boardRoute.GET(req("GET", `/projects/${pid}/board`, key), p({ id: String(pid) }));
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.columns.map((c: { role: string }) => c.role)).toEqual(["scope", "scheduled", "in_progress", "waiting", "punch", "done"]);
    expect(b.phases).toHaveLength(12);
    expect(b.metrics.budget_total).toBeGreaterThan(0);
  });
});

describe("idempotent card writes", () => {
  it("same external_id twice creates once (201 then 200)", async () => {
    const a = await createCard({ external_id: "rob-1", title: "Demo", phase: 2 });
    expect(a.status).toBe(201);
    const b = await createCard({ external_id: "rob-1", title: "Demo & haul-off", phase: 2 });
    expect(b.status).toBe(200);
    expect(b.json.card.id).toBe(a.json.card.id);
    expect(b.json.card.title).toBe("Demo & haul-off");
    const n = getDb().prepare("SELECT COUNT(*) n FROM board_cards WHERE project_id = ?").get(pid) as { n: number };
    expect(n.n).toBe(1);
  });

  it("no external_id: the budget line is the key, so no duplicate per line", async () => {
    const line = lineId(pid, "Electrical");
    const a = await createCard({ budget_item_id: line, title: "Electrical", phase: 5 });
    const b = await createCard({ budget_item_id: line, title: "Electrical rough-in", phase: 5 });
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.json.card.id).toBe(a.json.card.id);
  });

  it("external_id and budget line pointing at different cards is a 409", async () => {
    await createCard({ external_id: "x1", title: "A", phase: 5, budget_item_id: lineId(pid, "Electrical") });
    await createCard({ external_id: "x2", title: "B", phase: 5, budget_item_id: lineId(pid, "Plumbing") });
    const c = await createCard({ external_id: "x1", title: "A", phase: 5, budget_item_id: lineId(pid, "Plumbing") });
    expect(c.status).toBe(409);
    expect(c.json.code).toBe("duplicate_idempotency_key");
  });

  it("money fields are refused and budget/transactions are untouched", async () => {
    addExpense(pid, "Roof", 4150);
    const before = budgetSnapshot(pid);
    const c = await createCard({ title: "Roof", phase: 3, amount: 9999 });
    expect(c.status).toBe(400);
    expect(c.json.code).toBe("budget_readonly");
    const ok = await createCard({ title: "Roof", phase: 3, budget_item_id: lineId(pid, "Roof") });
    const res = await cardRoute.PATCH(
      req("PATCH", `/projects/${pid}/board/cards/${ok.json.card.id}`, key, { spent: 1 }),
      p({ id: String(pid), cardId: String(ok.json.card.id) })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("budget_readonly");
    expect(budgetSnapshot(pid)).toEqual(before);
  });

  it("PATCH edits fields and logs agent activity with the key name", async () => {
    const c = await createCard({ title: "Paint", phase: 8 });
    const id = String(c.json.card.id);
    const res = await cardRoute.PATCH(
      req("PATCH", `/projects/${pid}/board/cards/${id}`, key, { vendor: "Paint crew", due_date: "2026-12-20" }),
      p({ id: String(pid), cardId: id })
    );
    expect(res.status).toBe(200);
    const d = Board.getCardDetail(pid, Number(id));
    expect(d.card.vendor_name).toBe("Paint crew");
    expect(d.activity.some((a) => a.actor === "agent" && a.actor_label === "Renovation Rob")).toBe(true);
  });
});

describe("moves, notes, photos, dependencies, invoices", () => {
  it("move by role lands the card on the board and returns warnings", async () => {
    const a = await createCard({ title: "Rough plumbing", phase: 5 });
    const b = await createCard({ title: "Drywall hang", phase: 6 });
    const ar = String(a.json.card.id), br = String(b.json.card.id);
    const dep = await depsRoute.POST(
      req("POST", `/projects/${pid}/board/cards/${br}/dependencies`, key, { depends_on_card_id: Number(ar) }),
      p({ id: String(pid), cardId: br })
    );
    expect(dep.status).toBe(201);
    const mv = await moveRoute.POST(
      req("POST", `/projects/${pid}/board/cards/${br}/move`, key, { column: "in_progress", position: 0 }),
      p({ id: String(pid), cardId: br })
    );
    expect(mv.status).toBe(200);
    const mj = await mv.json();
    expect(mj.warnings.map((w: { code: string }) => w.code)).toContain("blocked");
    const board = Board.getBoard(pid);
    const inProg = board.columns.find((c) => c.role === "in_progress")!;
    expect(inProg.card_ids).toEqual([Number(br)]);

    const del = await depRoute.DELETE(
      req("DELETE", `/projects/${pid}/board/cards/${br}/dependencies/${ar}`, key),
      p({ id: String(pid), cardId: br, dependsOnId: ar })
    );
    expect((await del.json()).depends_on).toEqual([]);
  });

  it("unknown column is a 400 and doesn't move the card", async () => {
    const a = await createCard({ title: "Kitchen", phase: 9 });
    const id = String(a.json.card.id);
    const mv = await moveRoute.POST(
      req("POST", `/projects/${pid}/board/cards/${id}/move`, key, { column: "Nope" }),
      p({ id: String(pid), cardId: id })
    );
    expect(mv.status).toBe(400);
    expect(Board.getCardDetail(pid, Number(id)).card.column_id).toBe(a.json.card.column_id);
  });

  it("moving a work card to Done asks for an invoice; linking clears it", async () => {
    const line = lineId(pid, "Roof");
    const a = await createCard({ title: "Roof", phase: 3, budget_item_id: line });
    const id = String(a.json.card.id);
    const mv = await moveRoute.POST(
      req("POST", `/projects/${pid}/board/cards/${id}/move`, key, { column: "done" }),
      p({ id: String(pid), cardId: id })
    );
    expect((await mv.json()).invoice_prompt).toBe(true);
    const txId = addExpense(pid, "Roof", 4150);
    const before = budgetSnapshot(pid);
    const link = await txRoute.POST(
      req("POST", `/projects/${pid}/board/cards/${id}/transactions`, key, { transaction_id: txId }),
      p({ id: String(pid), cardId: id })
    );
    expect(link.status).toBe(201);
    expect(Board.getCardDetail(pid, Number(id)).card.invoice_not_logged).toBe(false);
    expect(budgetSnapshot(pid)).toEqual(before);
  });

  it("notes and photos land on the card", async () => {
    const a = await createCard({ title: "Bathrooms", phase: 8 });
    const id = String(a.json.card.id);
    const n = await notesRoute.POST(
      req("POST", `/projects/${pid}/board/cards/${id}/notes`, key, { body: "Tile delivered" }),
      p({ id: String(pid), cardId: id })
    );
    expect(n.status).toBe(201);
    const fd = new FormData();
    fd.append("file", new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], "tile.jpg", { type: "image/jpeg" }));
    fd.append("kind", "before");
    fd.append("caption", "Before tile");
    const ph = await photosRoute.POST(
      new NextRequest(`${BASE}/projects/${pid}/board/cards/${id}/photos`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: fd }),
      p({ id: String(pid), cardId: id })
    );
    expect(ph.status).toBe(201);
    const d = Board.getCardDetail(pid, Number(id));
    expect(d.photos.filter((x) => x.phase === "before")).toHaveLength(1);
    expect(d.activity.map((x) => x.type)).toEqual(expect.arrayContaining(["note", "photo"]));

    const bad = new FormData();
    bad.append("file", new File(["x"], "script.sh"));
    const r = await photosRoute.POST(
      new NextRequest(`${BASE}/projects/${pid}/board/cards/${id}/photos`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: bad }),
      p({ id: String(pid), cardId: id })
    );
    expect(r.status).toBe(400);
  });
});

describe("what Rob can't do", () => {
  it("can't toggle gates or permit/inspection flags", async () => {
    for (const body of [{ phase_gates_enabled: true }, { permit_needed: true }, { inspection_needed: true }]) {
      const r = await phasesRoute.PATCH(req("PATCH", `/projects/${pid}/phases`, key, body), p({ id: String(pid) }));
      expect(r.status).toBe(403);
      expect((await r.json()).code).toBe("owner_only");
    }
    const proj = getDb().prepare("SELECT phase_gates_enabled FROM projects WHERE id = ?").get(pid) as { phase_gates_enabled: number };
    expect(proj.phase_gates_enabled).toBe(0);
  });

  it("can't add a permit/inspection card unless the owner flagged it", async () => {
    const r = await createCard({ title: "Electrical permit", kind: "permit", phase: 5 });
    expect(r.status).toBe(403);
    expect(r.json.code).toBe("permit_not_flagged");
    const work = await createCard({ title: "Electrical", phase: 5 });
    const r2 = await cardRoute.PATCH(
      req("PATCH", `/projects/${pid}/board/cards/${work.json.card.id}`, key, { kind: "inspection" }),
      p({ id: String(pid), cardId: String(work.json.card.id) })
    );
    expect(r2.status).toBe(403);
    Board.setPermitFlags(pid, 5, { permit_needed: true }, Board.USER_ACTOR);
    const r3 = await createCard({ title: "Second permit", kind: "permit", phase: 5, external_id: "p5" });
    expect(r3.status).toBe(201);
  });

  it("can't move a card between columns via PATCH", async () => {
    const a = await createCard({ title: "Flooring", phase: 11 });
    const r = await cardRoute.PATCH(
      req("PATCH", `/projects/${pid}/board/cards/${a.json.card.id}`, key, { column: "done" }),
      p({ id: String(pid), cardId: String(a.json.card.id) })
    );
    expect(r.status).toBe(400);
  });

  it("gates block a move only when the owner turned them on", async () => {
    Board.setPhases(pid, [1, 2, 3, 5, 6, 8, 11, 12], Board.USER_ACTOR);
    await createCard({ title: "Rough plumbing", phase: 5 });
    const dw = await createCard({ title: "Drywall", phase: 6 });
    const id = String(dw.json.card.id);
    const move = () =>
      moveRoute.POST(req("POST", `/projects/${pid}/board/cards/${id}/move`, key, { column: "in_progress" }), p({ id: String(pid), cardId: id }));
    Board.setGates(pid, true);
    const blocked = await move();
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).code).toBe("gate_blocked");
    Board.setGates(pid, false);
    expect((await move()).status).toBe(200);
  });
});

describe("phases", () => {
  it("sets the current phase, skips and unskips", async () => {
    const r = await phasesRoute.PATCH(req("PATCH", `/projects/${pid}/phases`, key, { current_phase: 3 }), p({ id: String(pid) }));
    expect(r.status).toBe(200);
    expect((await r.json()).current_phase.number).toBe(3);

    const s = await phasesRoute.PATCH(req("PATCH", `/projects/${pid}/phases`, key, { skip: [10] }), p({ id: String(pid) }));
    const sj = await s.json();
    expect(sj.phases.find((x: { number: number }) => x.number === 10).status).toBe("skipped");

    const u = await phasesRoute.PATCH(req("PATCH", `/projects/${pid}/phases`, key, { unskip: 10 }), p({ id: String(pid) }));
    expect((await u.json()).phases.find((x: { number: number }) => x.number === 10).status).toBe("active");
  });

  it("refuses to skip a phase with cards and to set a skipped phase current", async () => {
    await createCard({ title: "Kitchen", phase: 9 });
    const r = await phasesRoute.PATCH(req("PATCH", `/projects/${pid}/phases`, key, { skip: 9 }), p({ id: String(pid) }));
    expect(r.status).toBe(409);
    await phasesRoute.PATCH(req("PATCH", `/projects/${pid}/phases`, key, { skip: 10 }), p({ id: String(pid) }));
    const r2 = await phasesRoute.PATCH(req("PATCH", `/projects/${pid}/phases`, key, { current_phase: 10 }), p({ id: String(pid) }));
    expect(r2.status).toBe(400);
    expect((await r2.json()).code).toBe("phase_skipped");
  });

  it("portfolio lists the owner's projects only", async () => {
    const r = await portfolioRoute.GET(req("GET", `/boards/portfolio`, key));
    const j = await r.json();
    expect(j.projects.map((x: { project_id: number }) => x.project_id)).toContain(pid);
    const other = makeUser("pro");
    const r2 = await portfolioRoute.GET(req("GET", `/boards/portfolio`, other.key));
    expect((await r2.json()).projects).toEqual([]);
  });
});
