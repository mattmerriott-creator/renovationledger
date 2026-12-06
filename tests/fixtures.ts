import getDb from "@/lib/db";
import { createProjectRecord } from "@/lib/projects";
import { createApiKey } from "@/lib/auth";

let n = 0;

export function makeUser(plan = "pro") {
  n++;
  const res = getDb()
    .prepare("INSERT INTO users (email, name, password_hash, plan) VALUES (?, ?, 'x:y', ?)")
    .run(`user${n}-${Date.now()}@example.test`, `User ${n}`, plan);
  const userId = Number(res.lastInsertRowid);
  const { key } = createApiKey(userId, "Renovation Rob");
  return { userId, key };
}

// A 209 Brewer–shaped project: the default 19-line budget with real amounts on
// the lines a full rehab uses, plus a few logged transactions.
export function makeBrewer(userId: number, opts: { start?: string; end?: string } = {}) {
  const { projectId } = createProjectRecord(userId, {
    name: "209 Brewer Ave",
    address: "209 Brewer Ave",
    status: "active",
    start_date: opts.start ?? "2026-10-27",
    target_end_date: opts.end ?? "2027-01-25",
  } as Parameters<typeof createProjectRecord>[1]);
  const amounts: Record<string, number> = {
    "Demo & Cleanout": 3000,
    Roof: 4400,
    Electrical: 4500,
    Plumbing: 3800,
    "Insulation & Drywall": 6400,
    Paint: 4300,
    Flooring: 5100,
    Kitchen: 9000,
    Bathrooms: 3600,
    "Trim & Interior Doors": 3300,
    Contingency: 5500,
  };
  const d = getDb();
  for (const [cat, amt] of Object.entries(amounts)) {
    d.prepare("UPDATE budget_items SET amount = ? WHERE project_id = ? AND category = ?").run(amt, projectId, cat);
  }
  return projectId;
}

export function addExpense(projectId: number, category: string, amount: number, vendor = "Vendor", date = "2026-11-15") {
  const d = getDb();
  const tx = d
    .prepare(
      `INSERT INTO transactions (project_id, tx_date, vendor, category, description, tx_type, amount)
       VALUES (?, ?, ?, ?, '', 'expense', ?)`
    )
    .run(projectId, date, vendor, category, amount);
  const id = Number(tx.lastInsertRowid);
  d.prepare("INSERT INTO transaction_items (transaction_id, category, description, amount) VALUES (?, ?, '', ?)").run(
    id,
    category,
    amount
  );
  return id;
}

export function lineId(projectId: number, category: string): number {
  return (getDb()
    .prepare("SELECT id FROM budget_items WHERE project_id = ? AND category = ?")
    .get(projectId, category) as { id: number }).id;
}

export function budgetSnapshot(projectId: number) {
  const d = getDb();
  return {
    budget: d.prepare("SELECT id, category, amount, qty, unit_cost FROM budget_items WHERE project_id = ? ORDER BY id").all(projectId),
    tx: d.prepare("SELECT id, amount FROM transactions WHERE project_id = ? ORDER BY id").all(projectId),
    items: d
      .prepare(
        "SELECT ti.id, ti.amount, ti.category FROM transaction_items ti JOIN transactions t ON t.id = ti.transaction_id WHERE t.project_id = ? ORDER BY ti.id"
      )
      .all(projectId),
  };
}
