import { describe, it, expect } from "vitest";
import getDb from "@/lib/db";
import { createProjectRecord } from "@/lib/projects";
import { getIncomeAnalysis, getIncomeResult, saveIncomeAnalysis, startIncomeAnalysis, deleteIncomeAnalysis } from "@/lib/income";
import { makeUser } from "./fixtures";
import { wagoner } from "./fixtures/wagoner";

function commercialProject(extra: Record<string, unknown> = {}) {
  const { userId } = makeUser("pro");
  const { projectId } = createProjectRecord(userId, { name: "Wagoner U Stor It", address: "1509 N Blake Dr", property_type: "commercial", ...extra });
  return projectId;
}

describe("income analysis storage", () => {
  it("starts blank from a template, carrying the project's purchase price", () => {
    const pid = commercialProject({ purchase_price: 550000 });
    expect(getIncomeAnalysis(pid)).toBeNull();
    const a = startIncomeAnalysis(pid, "self_storage");
    expect(a.purchase_price).toBe(550000);
    expect(a.unit_types.map((u) => u.name)).toContain("10x10");
    expect(a.unit_types.every((u) => u.count === 0)).toBe(true);
    expect(getIncomeAnalysis(pid)).toEqual(a);
  });

  it("saves, reloads and runs the Wagoner deal; rehab budget feeds capex", () => {
    const pid = commercialProject();
    saveIncomeAnalysis(pid, { ...wagoner(), capex_mode: "budget" });
    getDb().prepare("UPDATE budget_items SET amount = 0 WHERE project_id = ?").run(pid);
    getDb().prepare("UPDATE budget_items SET amount = 15000 WHERE id = (SELECT MIN(id) FROM budget_items WHERE project_id = ?)").run(pid);
    const r = getIncomeResult(pid)!;
    expect(r.result.years[0].noi).toBeCloseTo(46687.07, 2);
    expect(r.result.sources_uses.capex).toBe(15000);
    expect(r.result.sources_uses.principal).toBe(15000);
    expect(getDb().prepare("SELECT purchase_price FROM projects WHERE id = ?").get(pid)).toEqual({ purchase_price: 550000 });
  });

  it("is removed with the project, and can be reset", () => {
    const pid = commercialProject();
    saveIncomeAnalysis(pid, wagoner());
    deleteIncomeAnalysis(pid);
    expect(getIncomeAnalysis(pid)).toBeNull();
    saveIncomeAnalysis(pid, wagoner());
    getDb().prepare("DELETE FROM projects WHERE id = ?").run(pid);
    expect(getDb().prepare("SELECT COUNT(*) c FROM income_analyses WHERE project_id = ?").get(pid)).toEqual({ c: 0 });
  });
});
