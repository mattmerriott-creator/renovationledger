import { describe, it, expect } from "vitest";
import { runModel, normalizeAnalysis, newAnalysis, loanSchedule, irr, amortization, blankLoan, TEMPLATES } from "@/lib/income-model";
import { wagoner } from "./fixtures/wagoner";

const ctx = { budgetTotal: 0 };
const close = (actual: number | null | undefined, expected: number, digits = 2) => expect(actual).toBeCloseTo(expected, digits);

describe("Wagoner U Stor It: reproduces the spreadsheet", () => {
  const r = runModel(wagoner(), ctx);

  it("rent roll rolls up to the sheet's monthly gross", () => {
    expect(r.metrics.total_units).toBe(137);
    expect(r.metrics.occupied_units).toBe(89);
    close(r.as_is.gross_potential_rent / 12, 9685); // 'Potential'
    close(r.years[1].gross_potential_rent / 12, 10855); // 'Market Rate'
  });

  it("as-is column", () => {
    close(r.as_is.total_income, 50433);
    close(r.as_is.total_expenses, 26665);
    close(r.as_is.noi, 23768);
    close(r.as_is.debt_service, 40751.89638);
    close(r.as_is.cash_flow, -16983.89638);
    close(r.as_is.value!, 297100);
  });

  it("Year 1: 80% of potential at posted rates", () => {
    const y = r.years[0];
    close(y.gross_potential_rent, 116220);
    close(y.total_income, 92976);
    const exp = Object.fromEntries(y.expenses.map((x) => [x.name, x.amount]));
    close(exp["Property taxes"], 4905.699364);
    close(exp["Management / payroll"], 18092.64696);
    close(exp["Lawn"], 3134.043186);
    close(exp["Credit card processing fees"], 1766.544);
    close(exp["Cleaning and maintenance"], 8000);
    close(y.total_expenses, 46288.93351);
    close(y.noi, 46687.06649);
    close(y.cash_flow, 5935.17011);
    close(y.investor_distributions[0], 1187.034022);
    close(y.principal_cash_flow, 4748.136088);
    close(y.value!, 583588.3312);
    close(y.dscr!, 46687.06649 / 40751.89638, 4);
  });

  it("Years 2-4: 88% at market rates", () => {
    for (const y of r.years.slice(1)) {
      close(y.gross_potential_rent, 130260);
      close(y.total_income, 114628.8);
      close(y.total_expenses, 52786.20191);
      close(y.noi, 61842.59809);
      close(y.cash_flow, 21090.7017);
      close(y.investor_distributions[0], 4218.140341);
      close(y.principal_cash_flow, 16872.56136);
      close(y.value!, 773032.4761);
    }
  });

  it("loan matches the amortization calculator", () => {
    const s = r.loans[0];
    close(s.monthly_payment, 3395.991365);
    close(s.annual_debt_service[0], 40751.89638);
    close(s.balance_end[0], 434239.9417);
    close(s.balance_end[1], 428001.8015);
    close(s.balance_end[3], 413929.2592);
  });

  it("sources and uses: purchase funded by the loan and one investor", () => {
    expect(r.sources_uses).toMatchObject({ total_uses: 550000, loans: 440000, investors: 110000, principal: 0, total_equity: 110000 });
  });

  // The sheet's 'Remaining Mortgage at Year End' row reads one year ahead
  // (its Year 4 column uses the Year 5 balance). The model uses the Year 4
  // balance, so its Year 4 sale equals the sheet's figures one column left.
  it("sale at end of Year 4, capital back first, then 20/80 split", () => {
    const s = r.sale!;
    close(s.sale_price, 773032.4761);
    close(s.cost_to_sell, 61842.59809);
    close(s.loan_payoff, 413929.2592);
    close(s.capital_returned, 110000);
    close(s.profit, 187260.6188); // sheet F51
    const inv = r.parties.find((p) => p.role === "investor")!;
    close(inv.profit_share, 37452.12376); // sheet F52
    close(inv.cash_flow_total, 1187.034022 + 3 * 4218.140341);
    close(inv.total_received, 110000 + 37452.12376 + 1187.034022 + 3 * 4218.140341);
    expect(inv.irr_pct!).toBeGreaterThan(10);
    expect(inv.irr_pct!).toBeLessThan(inv.annualized_pct!); // simple average overstates
    const me = r.parties.find((p) => p.role === "principal")!;
    close(me.profit_share, 187260.6188 * 0.8);
    expect(me.contribution).toBe(0);
    expect(me.irr_pct).toBeNull(); // no cash in
  });

  it("break-even occupancy and going-in cap", () => {
    // Year 1: fixed costs + debt, over posted-rate potential, net of the %-of-income lines.
    const be = r.years[0].break_even_occupancy_pct!;
    const y1 = runModel(wagoner({ years: [{ occupancy_pct: be, rent_basis: "street" }, ...wagoner().years.slice(1)] }), ctx);
    close(y1.years[0].cash_flow, 0, 4);
    close(r.metrics.going_in_cap_pct!, (46687.06649 / 550000) * 100, 4);
  });
});

describe("flexible structures", () => {
  it("no investors: principal brings all the equity and keeps everything", () => {
    const r = runModel(wagoner({ investors: [] }), ctx);
    expect(r.sources_uses.principal).toBe(110000);
    const me = r.parties[0];
    expect(me.role).toBe("principal");
    close(me.capital_returned, 110000);
    close(me.profit_share, 187260.6188);
    expect(me.irr_pct).not.toBeNull();
  });

  it("100% investor-funded, all cash: investor in for the full price", () => {
    const r = runModel(
      wagoner({ loans: [], investors: [{ id: "a", name: "Money partner", contribution: 550000, cash_flow_share_pct: 50, equity_share_pct: 50 }] }),
      ctx
    );
    expect(r.sources_uses.principal).toBe(0);
    close(r.years[1].debt_service, 0);
    expect(r.years[1].dscr).toBeNull();
    close(r.years[1].investor_distributions[0], 61842.59809 / 2);
    close(r.sale!.loan_payoff, 0);
  });

  it("several investors and an interest-only loan", () => {
    const r = runModel(
      wagoner({
        loans: [{ id: "l", name: "IO", amount: 340500, rate_pct: 10, amort_years: 0, io_months: 0 }],
        investors: [
          { id: "a", name: "A", contribution: 100000, cash_flow_share_pct: 19, equity_share_pct: 19 },
          { id: "b", name: "B", contribution: 50000, cash_flow_share_pct: 9, equity_share_pct: 9 },
        ],
      }),
      ctx
    );
    close(r.years[0].debt_service, 34050);
    close(r.loans[0].balance_end[3], 340500);
    expect(r.sources_uses.principal).toBe(59500);
    const [a, b] = r.years[1].investor_distributions;
    close(a / b, 19 / 9, 6);
  });

  it("interest-only months, then amortizing", () => {
    const s = loanSchedule({ id: "x", name: "x", amount: 100000, rate_pct: 6, amort_years: 25, io_months: 12 }, 3);
    close(s.annual_debt_service[0], 6000);
    close(s.balance_end[0], 100000);
    expect(s.balance_end[1]).toBeLessThan(100000);
  });

  it("negative cash flow isn't paid to investors; the principal covers it", () => {
    const r = runModel(wagoner({ years: wagoner().years.map((y) => ({ ...y, occupancy_pct: 40 })) }), ctx);
    expect(r.years[0].cash_flow).toBeLessThan(0);
    expect(r.years[0].investor_distributions[0]).toBe(0);
    close(r.years[0].principal_cash_flow, r.years[0].cash_flow);
    expect(r.warnings.join(" ")).toMatch(/negative/);
  });

  it("capex can come from the rehab budget or be typed in", () => {
    expect(runModel(wagoner({ capex_mode: "budget" }), { budgetTotal: 25000 }).sources_uses.principal).toBe(25000);
    expect(runModel(wagoner({ capex_mode: "manual", capex_manual: 10000 }), ctx).sources_uses.total_uses).toBe(560000);
  });

  it("expense growth applies to fixed lines from Year 2; rent growth to income", () => {
    const r = runModel(wagoner({ expense_growth_pct: 3, rent_growth_pct: 2 }), ctx);
    const ins = (y: number) => r.years[y].expenses.find((x) => x.name === "Insurance")!.amount;
    close(ins(0), 6399);
    close(ins(1), 6399 * 1.03);
    close(r.years[2].gross_potential_rent, 130260 * 1.02 ** 2);
  });
});

describe("blank templates", () => {
  it("every template is blank and computes to zeros without errors", () => {
    for (const t of TEMPLATES) {
      const a = newAnalysis(t.key);
      expect(a.unit_types.every((u) => u.count === 0 && u.street_rent === 0)).toBe(true);
      expect(a.investors).toEqual([]);
      expect(a.loans).toEqual([]);
      const r = runModel(a, ctx);
      expect(r.years).toHaveLength(5);
      expect(r.years.every((y) => y.noi === 0)).toBe(true);
      expect(r.sale).toBeNull();
    }
  });

  it("normalize fills gaps, coerces text and clamps", () => {
    const a = normalizeAnalysis({
      purchase_price: "$550,000",
      cap_rate_pct: "8%",
      hold_years: 3,
      years: [{ occupancy_pct: 150, rent_basis: "market" }],
      unit_types: [{ name: "10x10", count: "38", occupied: 50 }],
      junk: true,
    });
    expect(a.purchase_price).toBe(550000);
    expect(a.cap_rate_pct).toBe(8);
    expect(a.years).toEqual([
      { occupancy_pct: 100, rent_basis: "market" },
      { occupancy_pct: 100, rent_basis: "market" },
      { occupancy_pct: 100, rent_basis: "market" },
    ]);
    expect(a.unit_types[0]).toMatchObject({ count: 38, occupied: 38 });
    expect("junk" in a).toBe(false);
  });

  it("irr basics", () => {
    close(irr([-100, 110])!, 0.1, 6);
    expect(irr([0, 10])).toBeNull();
  });
});

describe("dashboard figures", () => {
  it("amortization runs the full term; principal + interest = payments; balance hits zero", () => {
    const a = wagoner();
    const rows = amortization(a.loans, a.hold_years);
    expect(rows.length).toBe(25);
    for (const row of rows) expect(row.principal + row.interest).toBeCloseTo(row.payment, 6);
    expect(rows.reduce((s, x) => s + x.principal, 0)).toBeCloseTo(440000, 2);
    expect(rows[24].balance).toBeCloseTo(0, 2);
    // Matches the hold-period schedule the pro forma uses
    const r = runModel(a, ctx);
    expect(rows[3].balance).toBeCloseTo(r.years[3].loan_balance, 6);
    expect(rows[0].payment).toBeCloseTo(r.years[0].debt_service, 6);
  });

  it("interest-only loans have no principal and last the hold; no loans means no rows", () => {
    const a = wagoner({ loans: [{ ...blankLoan("IO"), amount: 100000, rate_pct: 10, amort_years: 0, io_months: 0 }] });
    const rows = amortization(a.loans, a.hold_years);
    expect(rows.length).toBe(4);
    expect(rows[0]).toMatchObject({ principal: 0, balance: 100000 });
    expect(rows[0].interest).toBeCloseTo(10000, 6);
    expect(amortization([], 5)).toEqual([]);
  });

  it("cash-on-cash per party and averages", () => {
    // Wagoner as-is has you putting in $0, so no cash-on-cash for you
    const zero = runModel(wagoner(), ctx).parties.find((p) => p.role === "principal")!;
    expect(zero.contribution).toBe(0);
    expect(zero.cash_on_cash_pct.every((v) => v === null)).toBe(true);
    expect(zero.avg_cash_on_cash_pct).toBeNull();
    // Split the equity: investor 55k, you 55k
    const base = wagoner();
    const r = runModel(wagoner({ investors: [{ ...base.investors[0], contribution: 55000 }] }), ctx);
    const inv = r.parties.find((p) => p.role === "investor")!;
    const you = r.parties.find((p) => p.role === "principal")!;
    r.years.forEach((y, i) => {
      expect(inv.cash_on_cash_pct[i]).toBeCloseTo((y.investor_distributions[0] / inv.contribution) * 100, 6);
      expect(you.cash_on_cash_pct[i]).toBeCloseTo((y.principal_cash_flow / you.contribution) * 100, 6);
    });
    const avg = r.years.reduce((s, y) => s + y.cash_flow, 0) / r.years.length / r.sources_uses.total_equity * 100;
    expect(r.metrics.avg_cash_on_cash_pct).toBeCloseTo(avg, 6);
    const last = r.years[r.years.length - 1];
    expect(r.metrics.equity_at_sale).toBeCloseTo((last.value as number) - last.loan_balance, 6);
  });
});
