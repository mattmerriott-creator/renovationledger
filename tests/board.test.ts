import { describe, it, expect, beforeEach } from "vitest";
import getDb from "@/lib/db";
import {
  getBoard,
  getColumns,
  seedFromBudget,
  seedPreview,
  setPhases,
  setPhaseSkipped,
  suggestPhases,
  permitQuestions,
  setPermitFlags,
  upsertCard,
  updateCard,
  moveCard,
  addDependency,
  linkTransaction,
  applyTemplate,
  setGates,
  setCurrentPhase,
  getCardDetail,
  addNote,
  addCardPhoto,
  getPortfolio,
  USER_ACTOR,
  Actor,
  BoardError,
} from "@/lib/board";
import { makeUser, makeBrewer, addExpense, lineId, budgetSnapshot } from "./fixtures";

const ROB: Actor = { kind: "agent", label: "Renovation Rob" };
const TODAY = "2026-12-06";

function col(projectId: number, role: string) {
  return getColumns(projectId).find((c) => c.role === role)!.id;
}

function expectBoardError(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(BoardError);
    expect((e as BoardError).code).toBe(code);
    return e as BoardError;
  }
  throw new Error(`expected BoardError ${code}`);
}

let userId: number;
let pid: number;

beforeEach(() => {
  userId = makeUser().userId;
  pid = makeBrewer(userId);
});

describe("migrations", () => {
  it("are additive and leave budget and invoice rows untouched", () => {
    addExpense(pid, "Roof", 4150);
    const before = budgetSnapshot(pid);
    // Running the board flow end to end must not change a single money row.
    const preview = seedPreview(pid);
    seedFromBudget(pid, preview.filter((l) => l.recommended).map((l) => ({ budget_item_id: l.budget_item_id, phase: l.suggested_phase })), USER_ACTOR);
    const card = getBoard(pid).cards[0];
    moveCard(pid, card.id, "done", 0, USER_ACTOR);
    expect(budgetSnapshot(pid)).toEqual(before);
  });

  it("seed the 12 phases and the six default columns", () => {
    expect((getDb().prepare("SELECT COUNT(*) c FROM rehab_phases").get() as { c: number }).c).toBe(12);
    expect(getColumns(pid).map((c) => c.name)).toEqual(["Scope & Bid", "Scheduled", "In Progress", "Waiting", "Punch List", "Done"]);
  });
});

describe("seeding from budget lines", () => {
  it("suggests a phase per line and is idempotent", () => {
    const preview = seedPreview(pid);
    const roof = preview.find((l) => l.category === "Roof")!;
    expect(roof.suggested_phase).toBe(3);
    expect(preview.find((l) => l.category === "Kitchen")!.suggested_phase).toBe(9);
    expect(preview.some((l) => l.category === "Contingency")).toBe(false);
    const picks = preview.filter((l) => l.recommended).map((l) => ({ budget_item_id: l.budget_item_id, phase: l.suggested_phase }));
    expect(picks.length).toBe(10);
    expect(seedFromBudget(pid, picks, USER_ACTOR)).toEqual({ created: 10, skipped: 0 });
    expect(seedFromBudget(pid, picks, USER_ACTOR)).toEqual({ created: 0, skipped: 10 });
    expect(getBoard(pid).cards.length).toBe(10);
    expect(getBoard(pid).cards.every((c) => c.column_role === "scope")).toBe(true);
  });

  it("never creates a second card for the same budget line", () => {
    const roof = lineId(pid, "Roof");
    upsertCard(pid, { title: "Roof", budget_item_id: roof }, USER_ACTOR);
    const again = upsertCard(pid, { title: "Roof, 22 sq", budget_item_id: roof }, ROB);
    expect(again.created).toBe(false);
    expect(again.card.title).toBe("Roof, 22 sq");
    expect(getBoard(pid).cards.filter((c) => c.budget_item_id === roof).length).toBe(1);
    const other = upsertCard(pid, { title: "Other" }, USER_ACTOR).card;
    expectBoardError(() => updateCard(pid, other.id, { budget_item_id: roof }, USER_ACTOR), "budget_line_taken");
  });
});

describe("idempotent creates", () => {
  it("upserts on external_id", () => {
    const a = upsertCard(pid, { title: "Walkthrough item", external_id: "rob-1" }, ROB);
    const b = upsertCard(pid, { title: "Walkthrough item (edited)", external_id: "rob-1", waiting_on: "parts" }, ROB);
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.card.id).toBe(a.card.id);
    expect(b.card.waiting_on).toBe("parts");
    expect(getBoard(pid).cards.length).toBe(1);
  });

  it("rejects an external_id that points at a different card than the budget line", () => {
    const roof = lineId(pid, "Roof");
    upsertCard(pid, { title: "Roof", budget_item_id: roof }, USER_ACTOR);
    upsertCard(pid, { title: "Something", external_id: "x" }, ROB);
    expectBoardError(() => upsertCard(pid, { title: "Roof", external_id: "x", budget_item_id: roof }, ROB), "duplicate_idempotency_key");
  });
});

describe("moves", () => {
  it("lands in each column and keeps order within a column", () => {
    const ids = ["A", "B", "C"].map((t) => upsertCard(pid, { title: t }, USER_ACTOR).card.id);
    for (const role of ["scheduled", "in_progress", "waiting", "punch", "done", "scope"]) {
      moveCard(pid, ids[0], role, 0, USER_ACTOR);
      expect(getBoard(pid).cards.find((c) => c.id === ids[0])!.column_role).toBe(role);
    }
    // Back in Scope & Bid: put A between B and C.
    moveCard(pid, ids[0], "scope", 1, USER_ACTOR);
    const order = getBoard(pid).columns.find((c) => c.role === "scope")!.card_ids;
    expect(order).toEqual([ids[1], ids[0], ids[2]]);
  });

  it("rejects an unknown column", () => {
    const id = upsertCard(pid, { title: "A" }, USER_ACTOR).card.id;
    expectBoardError(() => moveCard(pid, id, 99999, 0, USER_ACTOR), "unknown_column");
  });

  it("asks for an invoice on Done for work cards only, and shows invoice-not-logged until one is linked", () => {
    const work = upsertCard(pid, { title: "Plumbing rough-in", budget_item_id: lineId(pid, "Plumbing") }, USER_ACTOR).card;
    const r = moveCard(pid, work.id, "done", 0, USER_ACTOR);
    expect(r.invoice_prompt).toBe(true);
    expect(r.card.invoice_not_logged).toBe(true);
    const tx = addExpense(pid, "Plumbing", 3640, "Plumber");
    linkTransaction(pid, work.id, tx, USER_ACTOR);
    expect(getBoard(pid).cards.find((c) => c.id === work.id)!.invoice_not_logged).toBe(false);

    const insp = upsertCard(pid, { title: "Inspection", kind: "inspection" }, USER_ACTOR).card;
    const r2 = moveCard(pid, insp.id, "done", 0, USER_ACTOR);
    expect(r2.invoice_prompt).toBe(false);
    expect(r2.card.invoice_not_logged).toBe(false);

    const linked = upsertCard(pid, { title: "Paint" }, USER_ACTOR).card;
    linkTransaction(pid, linked.id, addExpense(pid, "Paint", 100), USER_ACTOR);
    expect(moveCard(pid, linked.id, "done", 0, USER_ACTOR).invoice_prompt).toBe(false);
  });
});

describe("overdue", () => {
  it("is red only when past due and not Done", () => {
    const past = upsertCard(pid, { title: "Past", due_date: "2026-12-01" }, USER_ACTOR).card;
    const future = upsertCard(pid, { title: "Future", due_date: "2026-12-20" }, USER_ACTOR).card;
    const today = upsertCard(pid, { title: "Today", due_date: TODAY }, USER_ACTOR).card;
    const cards = () => getBoard(pid, { today: TODAY }).cards;
    expect(cards().find((c) => c.id === past.id)!.overdue).toBe(true);
    expect(cards().find((c) => c.id === future.id)!.overdue).toBe(false);
    expect(cards().find((c) => c.id === today.id)!.overdue).toBe(false);
    moveCard(pid, past.id, "done", 0, USER_ACTOR);
    expect(cards().find((c) => c.id === past.id)!.overdue).toBe(false);
  });
});

describe("dependencies", () => {
  it("warns (doesn't block) when a blocked card starts, and rejects cycles and cross-project links", () => {
    const elec = upsertCard(pid, { title: "Electrical inspection" }, USER_ACTOR).card;
    const dry = upsertCard(pid, { title: "Drywall" }, USER_ACTOR).card;
    addDependency(pid, dry.id, elec.id, USER_ACTOR);
    expect(getBoard(pid).cards.find((c) => c.id === dry.id)!.blocked_by.map((b) => b.id)).toEqual([elec.id]);
    expect(moveCard(pid, dry.id, "scheduled", 0, USER_ACTOR).warnings).toEqual([]);
    const r = moveCard(pid, dry.id, "in_progress", 0, USER_ACTOR);
    expect(r.warnings[0].code).toBe("blocked");
    expect(r.card.column_role).toBe("in_progress");
    expectBoardError(() => addDependency(pid, elec.id, dry.id, USER_ACTOR), "dependency_cycle");
    expectBoardError(() => addDependency(pid, elec.id, elec.id, USER_ACTOR), "dependency_cycle");
    const otherProject = makeBrewer(userId);
    const foreign = upsertCard(otherProject, { title: "Elsewhere" }, USER_ACTOR).card;
    expectBoardError(() => addDependency(pid, dry.id, foreign.id, USER_ACTOR), "cross_project_dependency");
    moveCard(pid, elec.id, "done", 0, USER_ACTOR);
    expect(getBoard(pid).cards.find((c) => c.id === dry.id)!.blocked_by).toEqual([]);
  });
});

describe("header metrics", () => {
  it("match the budget and transaction math, including contingency", () => {
    addExpense(pid, "Roof", 4150);
    addExpense(pid, "Bathrooms", 3960); // 360 over its 3,600 line
    addExpense(pid, "Dumpster", 500); // no budget line at all
    const m = getBoard(pid, { today: TODAY }).metrics;
    expect(m.budget_total).toBe(52900);
    expect(m.spent).toBe(8610);
    expect(m.remaining).toBe(52900 - 8610);
    expect(m.contingency).toEqual({ budget: 5500, used: 860, left: 4640, source: "budget_line" });
    expect(m.flags.contingency_in_use).toBe(true);
    expect(m.flags.over_budget).toBe(false);
    expect(m.health).toBe("contingency_in_use");
    expect(m.days.elapsed).toBe(40);
    expect(m.days.target).toBe(90);
  });

  it("defaults contingency to 10% when the budget has no contingency line", () => {
    getDb().prepare("DELETE FROM budget_items WHERE project_id = ? AND category = 'Contingency'").run(pid);
    const m = getBoard(pid).metrics;
    expect(m.contingency.source).toBe("default_10pct");
    expect(m.contingency.budget).toBe(4740);
  });

  it("flags over budget", () => {
    addExpense(pid, "Kitchen", 60000);
    expect(getBoard(pid).metrics.health).toBe("over_budget");
  });

  it("calculates both percent-complete figures", () => {
    expect(getBoard(pid).metrics.percent_complete).toMatchObject({ cards: null, budget_weighted: 0, total_cards: 0 });
    const roof = upsertCard(pid, { title: "Roof", budget_item_id: lineId(pid, "Roof") }, USER_ACTOR).card;
    const kitchen = upsertCard(pid, { title: "Kitchen", budget_item_id: lineId(pid, "Kitchen") }, USER_ACTOR).card;
    const adhoc = upsertCard(pid, { title: "Haul trash" }, USER_ACTOR).card;
    moveCard(pid, roof.id, "done", 0, USER_ACTOR);
    moveCard(pid, adhoc.id, "done", 0, USER_ACTOR);
    // Mixed: 2 of 3 cards; budget-weighted = Roof 4,400 / (52,900 − 5,500 contingency).
    let pc = getBoard(pid).metrics.percent_complete;
    expect(pc.cards).toBe(66.7);
    expect(pc.budget_weighted).toBe(Math.round((4400 / 47400) * 1000) / 10);
    moveCard(pid, kitchen.id, "done", 0, USER_ACTOR);
    pc = getBoard(pid).metrics.percent_complete;
    expect(pc.cards).toBe(100);
    expect(pc.budget_weighted).toBe(Math.round((13400 / 47400) * 1000) / 10);
  });

  it("flags a finish at risk when cards are overdue", () => {
    upsertCard(pid, { title: "Late", due_date: "2026-11-01" }, USER_ACTOR);
    const m = getBoard(pid, { today: TODAY }).metrics;
    expect(m.overdue_count).toBe(1);
    expect(m.flags.finish_at_risk).toBe(true);
  });
});

describe("phases", () => {
  it("suggests phases from scope and only asks permit questions for trade lines", () => {
    const on = suggestPhases(pid).filter((s) => s.suggested).map((s) => s.number);
    expect(on).toEqual([1, 2, 3, 5, 6, 7, 8, 9, 11, 12]);
    expect(permitQuestions(pid)).toEqual([
      { phase: 3, lines: ["Roof"] },
      { phase: 5, lines: ["Electrical", "Plumbing"] },
    ]);
  });

  it("gives a turnover no permit questions and no permit cards", () => {
    const turn = makeBrewer(userId);
    getDb().prepare("UPDATE budget_items SET amount = 0 WHERE project_id = ? AND category NOT IN ('Paint','Flooring')").run(turn);
    expect(permitQuestions(turn)).toEqual([]);
    setPhases(turn, [8, 11, 12], USER_ACTOR);
    applyTemplate(turn, userId, USER_ACTOR);
    const cards = getBoard(turn).cards;
    expect(cards.every((c) => c.kind === "work")).toBe(true);
    expect(new Set(cards.map((c) => c.phase_id))).toEqual(new Set([8, 11, 12]));
  });

  it("requires a phase once set, rejects skipped phases, and won't skip a phase that has cards", () => {
    setPhases(pid, [1, 2, 3, 5, 6, 7, 8, 9, 11, 12], USER_ACTOR);
    expectBoardError(() => upsertCard(pid, { title: "No phase" }, USER_ACTOR), "phase_required");
    expectBoardError(() => upsertCard(pid, { title: "Framing", phase: 4 }, USER_ACTOR), "phase_skipped");
    upsertCard(pid, { title: "Paint", phase: 8 }, USER_ACTOR);
    expectBoardError(() => setPhaseSkipped(pid, 8, true, ROB), "phase_has_cards");
    setPhaseSkipped(pid, 4, false, ROB);
    expect(upsertCard(pid, { title: "Framing", phase: 4 }, ROB).created).toBe(true);
  });

  it("computes the current phase, lets it be set explicitly, and builds the phase bar", () => {
    setPhases(pid, [1, 2, 3, 5, 6, 7, 8, 9, 11, 12], USER_ACTOR);
    const demo = upsertCard(pid, { title: "Demo", phase: 2 }, USER_ACTOR).card;
    upsertCard(pid, { title: "Paint", phase: 8 }, USER_ACTOR);
    expect(getBoard(pid).current_phase?.number).toBe(2);
    moveCard(pid, demo.id, "done", 0, USER_ACTOR);
    let b = getBoard(pid);
    expect(b.current_phase?.label).toBe("Phase 8 Paint & Tile");
    expect(b.phase_bar.find((p) => p.number === 2)!.state).toBe("completed");
    expect(b.phase_bar.find((p) => p.number === 4)!.state).toBe("skipped");
    expect(b.phase_bar.find((p) => p.number === 8)!.state).toBe("current");
    expect(b.phase_bar.find((p) => p.number === 11)!.state).toBe("upcoming");
    setCurrentPhase(pid, 9, ROB);
    b = getBoard(pid);
    expect(b.current_phase?.number).toBe(9);
    expectBoardError(() => setCurrentPhase(pid, 4, ROB), "phase_skipped");
  });

  it("creates permit and inspection cards only after a yes", () => {
    setPhases(pid, [1, 2, 3, 5, 6, 7, 8, 9, 11, 12], USER_ACTOR);
    expectBoardError(() => upsertCard(pid, { title: "Elec inspection", phase: 5, kind: "inspection" }, ROB), "permit_not_flagged");
    expect(getBoard(pid).cards.length).toBe(0);
    setPermitFlags(pid, 5, { permit_needed: false, inspection_needed: true }, USER_ACTOR);
    setPermitFlags(pid, 5, { inspection_needed: true }, USER_ACTOR); // twice: still one card
    const cards = getBoard(pid).cards;
    expect(cards.map((c) => [c.kind, c.title])).toEqual([["inspection", "Electrical & Plumbing inspection"]]);
    expect(upsertCard(pid, { title: "Final electrical inspection", phase: 5, kind: "inspection" }, ROB).created).toBe(true);
    expectBoardError(() => upsertCard(pid, { title: "Permit", phase: 5, kind: "permit" }, ROB), "permit_not_flagged");
  });

  it("applies the template only to active phases, idempotently", () => {
    setPhases(pid, [2, 5, 12], USER_ACTOR);
    const first = applyTemplate(pid, userId, USER_ACTOR);
    expect(first.created).toBe(3);
    expect(applyTemplate(pid, userId, USER_ACTOR).created).toBe(0);
    const demo = getBoard(pid).cards.find((c) => c.phase_id === 2)!;
    const detail = getCardDetail(pid, demo.id);
    expect(detail.checklist.map((c) => c.body)).toContain("Pull nails and screws from studs");
    expect(getBoard(pid).cards.some((c) => c.phase_id === 8)).toBe(false);
  });
});

describe("phase gates", () => {
  it("are off by default and, when on, block starting the next active phase until the previous one is done", () => {
    setPhases(pid, [1, 2, 3, 5, 6, 7, 8, 9, 11, 12], USER_ACTOR);
    const rough = upsertCard(pid, { title: "Rough-in", phase: 5 }, USER_ACTOR).card;
    const dry = upsertCard(pid, { title: "Drywall", phase: 6 }, USER_ACTOR).card;
    // Gates off: drywall can start while rough-in is open.
    expect(moveCard(pid, dry.id, "in_progress", 0, USER_ACTOR).card.column_role).toBe("in_progress");
    moveCard(pid, dry.id, "scheduled", 0, USER_ACTOR);
    setGates(pid, true);
    const err = expectBoardError(() => moveCard(pid, dry.id, "in_progress", 0, USER_ACTOR), "gate_blocked");
    expect((err.details as { phase: number }).phase).toBe(5);
    // Scheduling is still fine; only starting is gated.
    expect(moveCard(pid, dry.id, "scope", 0, USER_ACTOR).card.column_role).toBe("scope");
    setPermitFlags(pid, 5, { inspection_needed: true }, USER_ACTOR);
    moveCard(pid, rough.id, "done", 0, USER_ACTOR);
    expectBoardError(() => moveCard(pid, dry.id, "in_progress", 0, USER_ACTOR), "gate_blocked");
    const insp = getBoard(pid).cards.find((c) => c.kind === "inspection")!;
    moveCard(pid, insp.id, "done", 0, USER_ACTOR);
    expect(moveCard(pid, dry.id, "in_progress", 0, USER_ACTOR).card.column_role).toBe("in_progress");
  });

  it("skip over skipped phases", () => {
    setPhases(pid, [5, 7], USER_ACTOR); // 6 skipped
    upsertCard(pid, { title: "Rough-in", phase: 5 }, USER_ACTOR);
    const doors = upsertCard(pid, { title: "Doors", phase: 7 }, USER_ACTOR).card;
    setGates(pid, true);
    expectBoardError(() => moveCard(pid, doors.id, "in_progress", 0, USER_ACTOR), "gate_blocked");
  });
});

describe("activity", () => {
  it("records moves, notes, photos, invoice links and phase changes", () => {
    setPhases(pid, [5, 6], USER_ACTOR);
    const c = upsertCard(pid, { title: "Rough-in", phase: 5 }, USER_ACTOR).card;
    moveCard(pid, c.id, "scheduled", 0, ROB);
    addNote(pid, c.id, "Inspector Tuesday", ROB);
    addCardPhoto(pid, c.id, { filename: "x.jpg", original_name: "x.jpg" }, "before", "", ROB);
    linkTransaction(pid, c.id, addExpense(pid, "Electrical", 100), USER_ACTOR);
    updateCard(pid, c.id, { phase: 6 }, ROB);
    const d = getCardDetail(pid, c.id);
    expect(d.activity.map((a) => a.type).reverse()).toEqual(["created", "moved", "note", "photo", "invoice_linked", "phase_change"]);
    expect(d.activity.find((a) => a.type === "moved")!.actor_label).toBe("Renovation Rob");
    expect(d.photos.map((p) => p.kind)).toEqual(["before"]);
  });
});

describe("portfolio", () => {
  it("matches the board and filters completed rehabs", () => {
    setPhases(pid, [1, 2, 3, 5, 6, 7, 8, 9, 11, 12], USER_ACTOR);
    upsertCard(pid, { title: "Paint", phase: 8, due_date: "2026-12-01" }, USER_ACTOR);
    const done = makeBrewer(userId);
    getDb().prepare("UPDATE projects SET status = 'complete' WHERE id = ?").run(done);
    const rows = getPortfolio(userId, { today: TODAY });
    expect(rows.map((r) => r.project_id)).toEqual([pid]);
    const row = rows[0];
    const board = getBoard(pid, { today: TODAY });
    expect(row.current_phase?.label).toBe("Phase 8 Paint & Tile");
    expect(row.overdue_count).toBe(board.metrics.overdue_count);
    expect(row.percent_complete).toEqual(board.metrics.percent_complete);
    expect(row.health).toBe(board.metrics.health);
    expect(getPortfolio(userId, { includeCompleted: true }).length).toBe(2);
  });
});
