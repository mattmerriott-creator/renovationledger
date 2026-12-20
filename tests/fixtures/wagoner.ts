// Wagoner U Stor It Self Storage (1509 N. Blake Dr., Wagoner OK), from the
// "Wagoner U Stor It Storage - Evaluation" spreadsheet: the main Income and
// Expense tab, the Amortization Calculator and the (outdated) rent roll.
// Used only by tests, to prove the income model reproduces the sheet.
import { normalizeAnalysis, type IncomeAnalysis } from "@/lib/income-model";

const u = (name: string, count: number, occupied: number, paidTotal: number, street: number, market: number, sqft = 0) => ({
  name, count, occupied, sqft, current_rent: occupied ? paidTotal / occupied : 0, street_rent: street, market_rent: market,
});

const e = (name: string, as_is_annual: number, method: "fixed" | "pct_income", extra: { amount?: number; pct?: number } = {}) => ({
  name, as_is_annual, method, amount: extra.amount ?? null, pct: extra.pct ?? null,
});

export function wagoner(overrides: Partial<IncomeAnalysis> = {}): IncomeAnalysis {
  return normalizeAnalysis({
    template: "self_storage",
    purchase_price: 550000,
    closing_costs: 0,
    capex_mode: "none",
    hold_years: 4,
    cap_rate_pct: 8,
    cost_to_sell_pct: 8,
    rent_growth_pct: 0,
    expense_growth_pct: 0,
    as_is_collected: 50433, // 2025 gross
    unit_types: [
      u("5x10", 35, 13, 425, 35, 40, 50),
      u("10x10", 38, 22, 1125, 60, 70, 100),
      u("10x15", 18, 18, 985, 75, 85, 150),
      u("10x20", 27, 23, 1535, 85, 95, 200),
      u("10x30", 7, 7, 515, 105, 120, 300),
      u("Outdoor parking", 10, 5, 170, 50, 56),
      u("Steakhouse lease", 1, 1, 800, 800, 800),
      u("Shop lease", 1, 0, 0, 500, 500),
    ],
    // Year 1 at posted rates, then market rates, as on the sheet.
    years: [
      { occupancy_pct: 80, rent_basis: "street" },
      { occupancy_pct: 88, rent_basis: "market" },
      { occupancy_pct: 88, rent_basis: "market" },
      { occupancy_pct: 88, rent_basis: "market" },
    ],
    expenses: [
      e("Advertising", 0, "pct_income"),
      e("Cleaning and maintenance", 2100, "fixed", { amount: 8000 }),
      e("Insurance", 6399, "fixed"),
      e("Property taxes", 2661, "pct_income"),
      e("Management software", 0, "fixed"),
      e("Management / payroll", 9814, "pct_income"),
      e("Utilities", 3356, "fixed"),
      e("Phone / internet", 635, "fixed"),
      e("Call center", 0, "pct_income"),
      e("Lawn", 1700, "pct_income"),
      e("Bank fees", 0, "pct_income"),
      e("Postage", 0, "pct_income"),
      e("Credit card processing fees", 0, "pct_income", { pct: 1.9 }),
    ],
    loans: [{ name: "Bank loan", amount: 440000, rate_pct: 8, amort_years: 25, io_months: 0 }],
    investors: [{ name: "Investor #1", contribution: 110000, cash_flow_share_pct: 20, equity_share_pct: 20 }],
    ...overrides,
  });
}
