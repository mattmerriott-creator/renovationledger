// Income property analysis for unit-based commercial deals (self storage,
// RV / mobile home parks, apartments): unit mix → occupancy → NOI → debt →
// cash flow → value → sale, with optional loans and investors.
//
// Pure functions only — no database — so the same math runs on the server
// (saving, the API) and in the browser (numbers update as you type).
//
// Conventions: money is in dollars; rents are monthly; every other amount is
// annual. Percentages are stored as percent numbers (80 = 80%, 1.9 = 1.9%).
// Nothing is required: a blank analysis computes to zeros, and any section
// (other income, loans, investors) can be empty.

export const MODEL_VERSION = 1;
export const MAX_HOLD_YEARS = 30;

export type RentBasis = "street" | "market";
export type ExpenseMethod = "fixed" | "pct_income";
export type CapexMode = "none" | "budget" | "manual";

export type UnitType = {
  id: string;
  name: string;
  count: number; // units of this type
  occupied: number; // paying today
  sqft: number; // per unit, optional (0 = n/a)
  current_rent: number; // average monthly rent actually paid per occupied unit
  street_rent: number; // posted / asking monthly rent
  market_rent: number; // what the market supports, monthly
};

export type OtherIncome = {
  id: string;
  name: string;
  as_is_annual: number;
  projected_annual: number; // Year 1; grows with rent growth after that
};

export type Expense = {
  id: string;
  name: string;
  as_is_annual: number;
  method: ExpenseMethod;
  // fixed: annual dollars for Year 1 (null = same as as-is), grows with expense growth.
  amount: number | null;
  // pct_income: percent of collected income (null = the as-is ratio: as-is ÷ as-is income).
  pct: number | null;
};

export type Loan = {
  id: string;
  name: string;
  amount: number;
  rate_pct: number; // annual
  amort_years: number; // 0 = interest only for the whole hold
  io_months: number; // interest-only months before amortization starts
};

export type Investor = {
  id: string;
  name: string;
  contribution: number; // cash put in at purchase
  cash_flow_share_pct: number; // share of each year's positive cash flow
  equity_share_pct: number; // share of the profit at sale (after everyone's capital is returned)
};

export type YearAssumption = { occupancy_pct: number; rent_basis: RentBasis };

export type IncomeAnalysis = {
  version: number;
  template: string;
  // Deal
  purchase_price: number;
  closing_costs: number;
  capex_mode: CapexMode; // budget = the project's rehab budget total
  capex_manual: number;
  hold_years: number;
  // Valuation and sale
  cap_rate_pct: number; // values each year: NOI ÷ cap rate
  exit_cap_rate_pct: number | null; // null = same as cap_rate_pct
  cost_to_sell_pct: number;
  // Growth
  rent_growth_pct: number; // per year, from Year 2
  expense_growth_pct: number; // per year, from Year 2, fixed expenses only
  // As-is
  as_is_collected: number | null; // actual trailing-12 collected; null = from current rents
  // Rows
  unit_types: UnitType[];
  other_income: OtherIncome[];
  years: YearAssumption[]; // one per hold year
  expenses: Expense[];
  loans: Loan[];
  investors: Investor[];
  notes: string;
};

// What the model needs from outside the analysis itself.
export type ModelContext = { budgetTotal: number };

// ---------- Templates ----------

export const TEMPLATES: { key: string; name: string; units: string[]; expenses: [string, ExpenseMethod][] }[] = [
  {
    key: "self_storage",
    name: "Self storage",
    units: ["5x5", "5x10", "10x10", "10x15", "10x20", "10x30", "Outdoor parking"],
    expenses: [
      ["Advertising", "fixed"],
      ["Cleaning and maintenance", "fixed"],
      ["Insurance", "fixed"],
      ["Property taxes", "fixed"],
      ["Management software", "fixed"],
      ["Management / payroll", "fixed"],
      ["Utilities", "fixed"],
      ["Phone / internet", "fixed"],
      ["Call center", "fixed"],
      ["Lawn", "fixed"],
      ["Bank fees", "fixed"],
      ["Postage", "fixed"],
      ["Credit card processing fees", "pct_income"],
    ],
  },
  {
    key: "rv_mhp",
    name: "RV / mobile home park",
    units: ["RV site", "Mobile home lot", "Park-owned home"],
    expenses: [
      ["Property taxes", "fixed"],
      ["Insurance", "fixed"],
      ["Utilities (water, sewer, electric)", "fixed"],
      ["Repairs and maintenance", "fixed"],
      ["Management / payroll", "fixed"],
      ["Lawn and grounds", "fixed"],
      ["Trash", "fixed"],
      ["Advertising", "fixed"],
      ["Reserves", "fixed"],
    ],
  },
  {
    key: "apartments",
    name: "Apartments (5+ units)",
    units: ["Studio", "1 bed", "2 bed", "3 bed"],
    expenses: [
      ["Property taxes", "fixed"],
      ["Insurance", "fixed"],
      ["Repairs and maintenance", "fixed"],
      ["Property management", "pct_income"],
      ["Utilities", "fixed"],
      ["Payroll", "fixed"],
      ["Turnover / make-ready", "fixed"],
      ["Lawn and grounds", "fixed"],
      ["Trash", "fixed"],
      ["Admin and legal", "fixed"],
      ["Reserves", "fixed"],
    ],
  },
  { key: "blank", name: "Blank", units: [], expenses: [] },
];

let idSeq = 0;
export function newId(prefix = "r"): string {
  idSeq = (idSeq + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${idSeq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function blankUnitType(name = ""): UnitType {
  return { id: newId("u"), name, count: 0, occupied: 0, sqft: 0, current_rent: 0, street_rent: 0, market_rent: 0 };
}
export function blankOtherIncome(name = ""): OtherIncome {
  return { id: newId("o"), name, as_is_annual: 0, projected_annual: 0 };
}
export function blankExpense(name = "", method: ExpenseMethod = "fixed"): Expense {
  return { id: newId("e"), name, as_is_annual: 0, method, amount: null, pct: null };
}
export function blankLoan(name = "Loan"): Loan {
  return { id: newId("l"), name, amount: 0, rate_pct: 0, amort_years: 25, io_months: 0 };
}
export function blankInvestor(name = "Investor"): Investor {
  return { id: newId("i"), name, contribution: 0, cash_flow_share_pct: 0, equity_share_pct: 0 };
}

export function newAnalysis(templateKey: string, seed: Partial<Pick<IncomeAnalysis, "purchase_price" | "closing_costs">> = {}): IncomeAnalysis {
  const t = TEMPLATES.find((x) => x.key === templateKey) ?? TEMPLATES[TEMPLATES.length - 1];
  const hold = 5;
  return {
    version: MODEL_VERSION,
    template: t.key,
    purchase_price: seed.purchase_price ?? 0,
    closing_costs: seed.closing_costs ?? 0,
    capex_mode: "budget",
    capex_manual: 0,
    hold_years: hold,
    cap_rate_pct: 0,
    exit_cap_rate_pct: null,
    cost_to_sell_pct: 0,
    rent_growth_pct: 0,
    expense_growth_pct: 0,
    as_is_collected: null,
    unit_types: t.units.map((u) => blankUnitType(u)),
    other_income: [],
    years: Array.from({ length: hold }, () => ({ occupancy_pct: 0, rent_basis: "street" as RentBasis })),
    expenses: t.expenses.map(([n, m]) => blankExpense(n, m)),
    loans: [],
    investors: [],
    notes: "",
  };
}

// ---------- Normalizing input ----------

// Accepts numbers or text like "$185,000", "8%", "185k". Anything else → fallback.
export function toNum(v: unknown, fallback = 0): number {
  if (typeof v === "number") return isFinite(v) ? v : fallback;
  if (typeof v === "string") {
    const t = v.trim().toLowerCase().replace(/[$,%\s]/g, "");
    if (t === "") return fallback;
    const m = t.match(/^(-?\d*\.?\d+)(k|m)?$/);
    if (m) return Number(m[1]) * (m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : 1);
  }
  return fallback;
}
function toNumOrNull(v: unknown): number | null {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
  const n = toNum(v, NaN);
  return isNaN(n) ? null : n;
}
const nonNeg = (v: unknown) => Math.max(0, toNum(v));
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const id = (v: unknown, prefix: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 40) : newId(prefix));
const arr = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Record<string, unknown>[]).slice(0, 200) : [];

// Turns whatever was sent (a saved blob, a form, an agent's JSON) into a
// complete, valid analysis. Unknown fields are dropped; missing ones default.
export function normalizeAnalysis(raw: unknown): IncomeAnalysis {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const hold = Math.min(MAX_HOLD_YEARS, Math.max(1, Math.round(toNum(r.hold_years, 5))));
  const yearsIn = arr(r.years);
  const years: YearAssumption[] = Array.from({ length: hold }, (_, i) => {
    const y = yearsIn[i] ?? yearsIn[yearsIn.length - 1] ?? {};
    return {
      occupancy_pct: Math.min(100, nonNeg(y.occupancy_pct)),
      rent_basis: y.rent_basis === "market" ? "market" : "street",
    };
  });
  const capex = r.capex_mode === "manual" || r.capex_mode === "none" ? r.capex_mode : "budget";
  return {
    version: MODEL_VERSION,
    template: str(r.template, 40) || "blank",
    purchase_price: nonNeg(r.purchase_price),
    closing_costs: nonNeg(r.closing_costs),
    capex_mode: capex,
    capex_manual: nonNeg(r.capex_manual),
    hold_years: hold,
    cap_rate_pct: nonNeg(r.cap_rate_pct),
    exit_cap_rate_pct: toNumOrNull(r.exit_cap_rate_pct) === null ? null : nonNeg(r.exit_cap_rate_pct),
    cost_to_sell_pct: Math.min(100, nonNeg(r.cost_to_sell_pct)),
    rent_growth_pct: toNum(r.rent_growth_pct),
    expense_growth_pct: toNum(r.expense_growth_pct),
    as_is_collected: toNumOrNull(r.as_is_collected) === null ? null : nonNeg(r.as_is_collected),
    unit_types: arr(r.unit_types).map((u) => {
      const count = nonNeg(u.count);
      return {
        id: id(u.id, "u"),
        name: str(u.name),
        count,
        occupied: Math.min(count, nonNeg(u.occupied)),
        sqft: nonNeg(u.sqft),
        current_rent: nonNeg(u.current_rent),
        street_rent: nonNeg(u.street_rent),
        market_rent: nonNeg(u.market_rent),
      };
    }),
    other_income: arr(r.other_income).map((o) => ({
      id: id(o.id, "o"),
      name: str(o.name),
      as_is_annual: nonNeg(o.as_is_annual),
      projected_annual: nonNeg(o.projected_annual),
    })),
    years,
    expenses: arr(r.expenses).map((e) => ({
      id: id(e.id, "e"),
      name: str(e.name),
      as_is_annual: nonNeg(e.as_is_annual),
      method: e.method === "pct_income" ? "pct_income" : "fixed",
      amount: toNumOrNull(e.amount) === null ? null : nonNeg(e.amount),
      pct: toNumOrNull(e.pct) === null ? null : Math.min(100, nonNeg(e.pct)),
    })),
    loans: arr(r.loans).map((l) => ({
      id: id(l.id, "l"),
      name: str(l.name) || "Loan",
      amount: nonNeg(l.amount),
      rate_pct: nonNeg(l.rate_pct),
      amort_years: Math.min(50, nonNeg(l.amort_years)),
      io_months: Math.min(600, Math.round(nonNeg(l.io_months))),
    })),
    investors: arr(r.investors).map((i) => ({
      id: id(i.id, "i"),
      name: str(i.name) || "Investor",
      contribution: nonNeg(i.contribution),
      cash_flow_share_pct: Math.min(100, nonNeg(i.cash_flow_share_pct)),
      equity_share_pct: Math.min(100, nonNeg(i.equity_share_pct)),
    })),
    notes: str(r.notes, 5000),
  };
}

// ---------- Debt ----------

export type LoanSchedule = {
  id: string;
  name: string;
  amount: number;
  monthly_payment: number; // after any interest-only period
  io_payment: number; // during the interest-only period
  annual_debt_service: number[]; // index 0 = Year 1
  annual_interest: number[];
  annual_principal: number[];
  balance_end: number[]; // balance at the end of each year
};

// Month-by-month schedule: interest-only for io_months, then a level payment
// that pays the remaining balance off over amort_years (0 = never amortizes).
export function loanSchedule(loan: Loan, years: number): LoanSchedule {
  const r = loan.rate_pct / 100 / 12;
  const n = Math.round(loan.amort_years * 12);
  const level =
    n <= 0 ? loan.amount * r : r === 0 ? loan.amount / n : (loan.amount * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  const ioPay = loan.amount * r;
  let bal = loan.amount;
  const ds: number[] = [];
  const ints: number[] = [];
  const prin: number[] = [];
  const be: number[] = [];
  for (let y = 0; y < years; y++) {
    let paid = 0;
    let intPaid = 0;
    const start = bal;
    for (let m = 0; m < 12; m++) {
      const month = y * 12 + m;
      if (bal <= 0.005) break;
      const interest = bal * r;
      intPaid += interest;
      if (month < loan.io_months || n <= 0) {
        paid += interest;
      } else {
        const pay = Math.min(level, bal + interest);
        bal = bal + interest - pay;
        paid += pay;
      }
    }
    ds.push(paid);
    ints.push(intPaid);
    prin.push(Math.max(0, start - Math.max(0, bal)));
    be.push(Math.max(0, bal));
  }
  return {
    id: loan.id,
    name: loan.name,
    amount: loan.amount,
    monthly_payment: n <= 0 ? ioPay : level,
    io_payment: ioPay,
    annual_debt_service: ds,
    annual_interest: ints,
    annual_principal: prin,
    balance_end: be,
  };
}

// Years until a loan is paid off (interest-only loans run for the hold).
export function loanTermYears(loan: Loan, holdYears: number): number {
  if (loan.amort_years <= 0) return holdYears;
  return Math.min(40, Math.max(holdYears, Math.ceil(loan.io_months / 12 + loan.amort_years)));
}

export type AmortizationRow = { year: number; payment: number; interest: number; principal: number; balance: number };

// All loans combined, year by year until the last one is paid off (max 40 years).
export function amortization(loans: Loan[], holdYears: number): AmortizationRow[] {
  const active = loans.filter((l) => l.amount > 0);
  if (!active.length) return [];
  const term = Math.max(...active.map((l) => loanTermYears(l, holdYears)));
  const scheds = active.map((l) => loanSchedule(l, term));
  return Array.from({ length: term }, (_, y) => ({
    year: y + 1,
    payment: sum(scheds.map((s) => s.annual_debt_service[y])),
    interest: sum(scheds.map((s) => s.annual_interest[y])),
    principal: sum(scheds.map((s) => s.annual_principal[y])),
    balance: sum(scheds.map((s) => s.balance_end[y])),
  }));
}

// ---------- Returns ----------

// IRR of yearly cash flows (index 0 = today). null when it doesn't exist
// (no money in, or never paid back enough for a rate to solve).
export function irr(flows: number[]): number | null {
  if (!flows.some((f) => f < 0) || !flows.some((f) => f > 0)) return null;
  const npv = (rate: number) => flows.reduce((s, f, t) => s + f / Math.pow(1 + rate, t), 0);
  let lo = -0.9999;
  let hi = 10;
  let fLo = npv(lo);
  const fHi = npv(hi);
  if (fLo * fHi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-7) return mid;
    if (fLo * fMid < 0) hi = mid;
    else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

// ---------- The model ----------

export type YearResult = {
  label: string; // "As is", "Year 1", …
  occupancy_pct: number | null;
  rent_basis: RentBasis | "current";
  gross_potential_rent: number;
  vacancy_loss: number;
  rental_income: number;
  other_income: number;
  total_income: number; // collected: rental + other
  expenses: { id: string; name: string; amount: number }[];
  total_expenses: number;
  expense_ratio: number | null;
  noi: number;
  debt_service: number;
  cash_flow: number; // after debt service
  dscr: number | null; // NOI ÷ debt service
  break_even_occupancy_pct: number | null;
  investor_distributions: number[]; // per investor, same order
  principal_cash_flow: number;
  value: number | null; // NOI ÷ cap rate
  loan_balance: number; // end of year
  cash_on_cash_pct: number | null; // cash flow ÷ total equity in
};

export type PartyReturn = {
  id: string;
  name: string;
  role: "investor" | "principal";
  contribution: number;
  cash_flow_total: number;
  capital_returned: number;
  profit_share: number;
  total_received: number;
  profit: number;
  equity_multiple: number | null;
  annualized_pct: number | null; // simple: profit ÷ contribution ÷ years
  irr_pct: number | null;
  cash_on_cash_pct: (number | null)[]; // each year's cash flow ÷ contribution
  avg_cash_on_cash_pct: number | null;
};

export type ModelResult = {
  sources_uses: {
    purchase_price: number;
    closing_costs: number;
    capex: number;
    total_uses: number;
    loans: number;
    investors: number;
    principal: number; // equity the principal still has to bring
    total_equity: number; // investors + principal
    over_funded: number; // sources beyond uses
  };
  loans: LoanSchedule[];
  as_is: YearResult;
  years: YearResult[];
  sale: {
    year: number;
    noi: number;
    cap_rate_pct: number;
    sale_price: number;
    cost_to_sell: number;
    loan_payoff: number;
    net_proceeds: number; // after costs and loan payoff
    capital_returned: number;
    profit: number; // left after everyone's capital comes back
  } | null;
  parties: PartyReturn[];
  metrics: {
    going_in_cap_pct: number | null; // Year 1 NOI ÷ purchase price
    as_is_cap_pct: number | null;
    min_dscr: number | null;
    year1_cash_on_cash_pct: number | null;
    avg_cash_on_cash_pct: number | null; // average over the hold, whole deal
    equity_at_sale: number | null; // value − loan balance in the last year
    total_units: number;
    occupied_units: number;
    physical_occupancy_pct: number | null;
    investor_cash_flow_share_pct: number;
    investor_equity_share_pct: number;
  };
  warnings: string[];
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function runModel(input: IncomeAnalysis, ctx: ModelContext): ModelResult {
  const a = input;
  const N = a.hold_years;
  const warnings: string[] = [];

  // Sources and uses
  const capex = a.capex_mode === "budget" ? Math.max(0, ctx.budgetTotal) : a.capex_mode === "manual" ? a.capex_manual : 0;
  const totalUses = a.purchase_price + a.closing_costs + capex;
  const loanTotal = sum(a.loans.map((l) => l.amount));
  const investorTotal = sum(a.investors.map((i) => i.contribution));
  const principal = Math.max(0, totalUses - loanTotal - investorTotal);
  const overFunded = Math.max(0, loanTotal + investorTotal - totalUses);
  const totalEquity = investorTotal + principal;
  if (overFunded > 0.5 && totalUses > 0) warnings.push("Loans and investor money are more than the total cost of the deal.");

  const cfShares = a.investors.map((i) => i.cash_flow_share_pct / 100);
  const eqShares = a.investors.map((i) => i.equity_share_pct / 100);
  const cfShareTotal = sum(cfShares);
  const eqShareTotal = sum(eqShares);
  if (cfShareTotal > 1.0001) warnings.push("Investors' cash flow shares add up to more than 100%.");
  if (eqShareTotal > 1.0001) warnings.push("Investors' equity shares add up to more than 100%.");

  const schedules = a.loans.map((l) => loanSchedule(l, Math.max(N, 1)));
  const dsYear = (y: number) => sum(schedules.map((s) => s.annual_debt_service[y] ?? 0)); // y: 0-based
  const balYear = (y: number) => sum(schedules.map((s) => s.balance_end[y] ?? 0));

  // Unit mix
  const totalUnits = sum(a.unit_types.map((u) => u.count));
  const occupiedUnits = sum(a.unit_types.map((u) => u.occupied));
  const streetMonthly = sum(a.unit_types.map((u) => u.count * u.street_rent));
  const marketMonthly = sum(a.unit_types.map((u) => u.count * u.market_rent));
  const currentMonthly = sum(a.unit_types.map((u) => u.occupied * u.current_rent));

  // As-is income: trailing actual if given, else today's paying units.
  const asIsOther = sum(a.other_income.map((o) => o.as_is_annual));
  const asIsRental = a.as_is_collected !== null ? Math.max(0, a.as_is_collected - asIsOther) : currentMonthly * 12;
  const asIsIncome = asIsRental + asIsOther;

  const capRate = a.cap_rate_pct / 100;
  const valueOf = (noi: number, cap = capRate) => (cap > 0 ? noi / cap : null);

  const cashSplit = (cf: number) => {
    const dist = cfShares.map((s) => (cf > 0 ? cf * s : 0));
    return { dist, principal: cf - sum(dist) };
  };

  const expenseLines = (income: number, yearIdx: number | null) =>
    a.expenses.map((e) => {
      if (yearIdx === null) return { id: e.id, name: e.name, amount: e.as_is_annual };
      if (e.method === "pct_income") {
        const p = e.pct !== null ? e.pct / 100 : asIsIncome > 0 ? e.as_is_annual / asIsIncome : 0;
        return { id: e.id, name: e.name, amount: income * p };
      }
      const base = e.amount !== null ? e.amount : e.as_is_annual;
      return { id: e.id, name: e.name, amount: base * Math.pow(1 + a.expense_growth_pct / 100, yearIdx) };
    });

  // Occupancy at which income covers expenses + debt service, for one year's rents.
  const breakEven = (gprYear: number, otherYear: number, yearIdx: number, ds: number) => {
    if (gprYear <= 0) return null;
    let fixed = 0;
    let pctSum = 0;
    for (const e of a.expenses) {
      if (e.method === "pct_income") pctSum += e.pct !== null ? e.pct / 100 : asIsIncome > 0 ? e.as_is_annual / asIsIncome : 0;
      else fixed += (e.amount !== null ? e.amount : e.as_is_annual) * Math.pow(1 + a.expense_growth_pct / 100, yearIdx);
    }
    if (pctSum >= 1) return null;
    const need = (fixed + ds) / (1 - pctSum) - otherYear;
    return Math.max(0, (need / gprYear) * 100);
  };

  const finish = (
    base: Omit<YearResult, "expenses" | "total_expenses" | "expense_ratio" | "noi" | "cash_flow" | "dscr" | "investor_distributions" | "principal_cash_flow" | "value" | "cash_on_cash_pct">,
    yearIdx: number | null
  ): YearResult => {
    const exp = expenseLines(base.total_income, yearIdx);
    const totalExp = sum(exp.map((x) => x.amount));
    const noi = base.total_income - totalExp;
    const cf = noi - base.debt_service;
    const split = cashSplit(cf);
    return {
      ...base,
      expenses: exp,
      total_expenses: totalExp,
      expense_ratio: base.total_income > 0 ? (totalExp / base.total_income) * 100 : null,
      noi,
      cash_flow: cf,
      dscr: base.debt_service > 0 ? noi / base.debt_service : null,
      investor_distributions: split.dist,
      principal_cash_flow: split.principal,
      value: valueOf(noi),
      cash_on_cash_pct: totalEquity > 0 ? (cf / totalEquity) * 100 : null,
    };
  };

  const asIs = finish(
    {
      label: "As is",
      occupancy_pct: totalUnits > 0 ? (occupiedUnits / totalUnits) * 100 : null,
      rent_basis: "current",
      gross_potential_rent: streetMonthly * 12,
      vacancy_loss: Math.max(0, streetMonthly * 12 - asIsRental),
      rental_income: asIsRental,
      other_income: asIsOther,
      total_income: asIsIncome,
      debt_service: dsYear(0), // what the new debt would cost against today's income
      break_even_occupancy_pct: null,
      loan_balance: loanTotal,
    },
    null
  );

  const years: YearResult[] = [];
  for (let y = 0; y < N; y++) {
    const ya = a.years[y];
    const growth = Math.pow(1 + a.rent_growth_pct / 100, y);
    const gpr = (ya.rent_basis === "market" ? marketMonthly : streetMonthly) * 12 * growth;
    const rental = gpr * (ya.occupancy_pct / 100);
    const other = sum(a.other_income.map((o) => o.projected_annual)) * growth;
    const ds = dsYear(y);
    years.push(
      finish(
        {
          label: `Year ${y + 1}`,
          occupancy_pct: ya.occupancy_pct,
          rent_basis: ya.rent_basis,
          gross_potential_rent: gpr,
          vacancy_loss: gpr - rental,
          rental_income: rental,
          other_income: other,
          total_income: rental + other,
          debt_service: ds,
          break_even_occupancy_pct: breakEven(gpr, other, y, ds),
          loan_balance: balYear(y),
        },
        y
      )
    );
  }

  // Sale at the end of the hold
  let sale: ModelResult["sale"] = null;
  const parties: PartyReturn[] = [];
  const last = years[N - 1];
  const exitCap = (a.exit_cap_rate_pct ?? a.cap_rate_pct) / 100;
  if (last && exitCap > 0) {
    const salePrice = last.noi / exitCap;
    const costToSell = salePrice * (a.cost_to_sell_pct / 100);
    const payoff = last.loan_balance;
    const net = salePrice - costToSell - payoff;
    // Everyone's capital comes back first (pro rata if there isn't enough),
    // then the profit splits by equity share; the principal keeps the rest.
    const capitalReturned = totalEquity > 0 ? Math.min(totalEquity, Math.max(0, net)) : 0;
    const profit = net - capitalReturned;
    sale = {
      year: N,
      noi: last.noi,
      cap_rate_pct: exitCap * 100,
      sale_price: salePrice,
      cost_to_sell: costToSell,
      loan_payoff: payoff,
      net_proceeds: net,
      capital_returned: capitalReturned,
      profit,
    };
    const capRatio = totalEquity > 0 ? capitalReturned / totalEquity : 0;
    const profitPos = Math.max(0, profit);
    const party = (
      pid: string,
      name: string,
      role: PartyReturn["role"],
      contribution: number,
      dists: number[],
      profitShare: number
    ): PartyReturn => {
      const capBack = contribution * capRatio;
      const cfTotal = sum(dists);
      const received = cfTotal + capBack + profitShare;
      const gain = received - contribution;
      const flows = [-contribution, ...dists.map((d, i) => d + (i === N - 1 ? capBack + profitShare : 0))];
      const r = contribution > 0 ? irr(flows) : null;
      return {
        id: pid,
        name,
        role,
        contribution,
        cash_flow_total: cfTotal,
        capital_returned: capBack,
        profit_share: profitShare,
        total_received: received,
        profit: gain,
        equity_multiple: contribution > 0 ? received / contribution : null,
        annualized_pct: contribution > 0 ? (gain / contribution / N) * 100 : null,
        irr_pct: r === null ? null : r * 100,
        cash_on_cash_pct: dists.map((d) => (contribution > 0 ? (d / contribution) * 100 : null)),
        avg_cash_on_cash_pct: contribution > 0 && dists.length ? (sum(dists) / dists.length / contribution) * 100 : null,
      };
    };
    a.investors.forEach((inv, k) => {
      parties.push(party(inv.id, inv.name, "investor", inv.contribution, years.map((y) => y.investor_distributions[k]), profitPos * eqShares[k]));
    });
    parties.push(
      party(
        "principal",
        "You (principal)",
        "principal",
        principal,
        years.map((y) => y.principal_cash_flow),
        profitPos * Math.max(0, 1 - eqShareTotal) + Math.min(0, profit)
      )
    );
  } else if (N > 0 && a.cap_rate_pct <= 0) {
    warnings.push("Add a cap rate to value the property and see sale proceeds and returns.");
  }

  const dscrs = years.map((y) => y.dscr).filter((d): d is number => d !== null);
  if (years.some((y) => y.cash_flow < 0)) warnings.push("Cash flow is negative in at least one year.");

  return {
    sources_uses: {
      purchase_price: a.purchase_price,
      closing_costs: a.closing_costs,
      capex,
      total_uses: totalUses,
      loans: loanTotal,
      investors: investorTotal,
      principal,
      total_equity: totalEquity,
      over_funded: overFunded,
    },
    loans: schedules,
    as_is: asIs,
    years,
    sale,
    parties,
    metrics: {
      going_in_cap_pct: a.purchase_price > 0 && years[0] ? (years[0].noi / a.purchase_price) * 100 : null,
      as_is_cap_pct: a.purchase_price > 0 ? (asIs.noi / a.purchase_price) * 100 : null,
      min_dscr: dscrs.length ? Math.min(...dscrs) : null,
      year1_cash_on_cash_pct: years[0]?.cash_on_cash_pct ?? null,
      avg_cash_on_cash_pct: totalEquity > 0 && years.length ? (sum(years.map((y) => y.cash_flow)) / years.length / totalEquity) * 100 : null,
      equity_at_sale: last && last.value !== null ? last.value - last.loan_balance : null,
      total_units: totalUnits,
      occupied_units: occupiedUnits,
      physical_occupancy_pct: totalUnits > 0 ? (occupiedUnits / totalUnits) * 100 : null,
      investor_cash_flow_share_pct: cfShareTotal * 100,
      investor_equity_share_pct: eqShareTotal * 100,
    },
    warnings,
  };
}
