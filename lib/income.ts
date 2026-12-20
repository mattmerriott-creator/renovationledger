// Storage for income property analyses: one JSON document per project,
// always passed through normalizeAnalysis so what's saved is valid.
import getDb, { Project, getProjectFinancials } from "./db";
import { IncomeAnalysis, ModelContext, ModelResult, newAnalysis, normalizeAnalysis, runModel } from "./income-model";

export function getIncomeAnalysis(projectId: number): IncomeAnalysis | null {
  const row = getDb().prepare("SELECT data FROM income_analyses WHERE project_id = ?").get(projectId) as { data: string } | undefined;
  if (!row) return null;
  try {
    return normalizeAnalysis(JSON.parse(row.data));
  } catch {
    return null;
  }
}

// The analysis is where a commercial deal's price is set, so saving it also
// updates the project's purchase price and closing costs (Overview, Report).
export function saveIncomeAnalysis(projectId: number, raw: unknown): IncomeAnalysis {
  const a = normalizeAnalysis(raw);
  const d = getDb();
  d.prepare("UPDATE projects SET purchase_price = ?, purchase_closing_costs = ? WHERE id = ?").run(a.purchase_price, a.closing_costs, projectId);
  d.prepare(
      `INSERT INTO income_analyses (project_id, data) VALUES (?, ?)
       ON CONFLICT(project_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')`
    )
    .run(projectId, JSON.stringify(a));
  return a;
}

// Starts a blank analysis from a template, carrying over the purchase price
// and closing costs already on the project.
export function startIncomeAnalysis(projectId: number, template: string): IncomeAnalysis {
  const p = getDb().prepare("SELECT purchase_price, purchase_closing_costs FROM projects WHERE id = ?").get(projectId) as
    | Pick<Project, "purchase_price" | "purchase_closing_costs">
    | undefined;
  return saveIncomeAnalysis(projectId, newAnalysis(template, { purchase_price: p?.purchase_price ?? 0, closing_costs: p?.purchase_closing_costs ?? 0 }));
}

export function deleteIncomeAnalysis(projectId: number) {
  getDb().prepare("DELETE FROM income_analyses WHERE project_id = ?").run(projectId);
}

export function incomeContext(projectId: number): ModelContext {
  return { budgetTotal: getProjectFinancials(projectId).budgetTotal };
}

export function getIncomeResult(projectId: number): { analysis: IncomeAnalysis; result: ModelResult } | null {
  const analysis = getIncomeAnalysis(projectId);
  return analysis ? { analysis, result: runModel(analysis, incomeContext(projectId)) } : null;
}
