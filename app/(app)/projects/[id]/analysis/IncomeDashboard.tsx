"use client";

// "At a glance": headline numbers and charts for an income analysis.
// Pure view over runModel's result; recalculates as the inputs change.

import { useMemo } from "react";
import { amortization, type IncomeAnalysis, type ModelResult } from "@/lib/income-model";
import { money } from "@/lib/format";
import { BarChart, ChartCard, HBarChart, LineChart, SERIES, SeriesTable, compactMoney, type Series } from "./IncomeCharts";

const pct = (n: number | null | undefined, d = 1) => (n === null || n === undefined || !isFinite(n) ? "—" : `${n.toFixed(d)}%`);
const xf = (n: number | null | undefined) => (n === null || n === undefined || !isFinite(n) ? "—" : `${n.toFixed(2)}x`);
const pctAxis = (n: number) => `${Math.round(n * 10) / 10}%`;

function Stat({ value, label, tone }: { value: string; label: string; tone?: "bad" | "warn" }) {
  return (
    <div className={`ia-stat${tone ? ` ${tone}` : ""}`}>
      <div className="ia-stat-v">{value}</div>
      <div className="ia-stat-l">{label}</div>
    </div>
  );
}

// Each party keeps one color everywhere: you are slot 1, investors follow in order.
function partyColors(r: ModelResult) {
  const map = new Map<string, string>();
  map.set("principal", SERIES[0]);
  r.parties.filter((p) => p.role === "investor").forEach((p, i) => map.set(p.id, SERIES[Math.min(i + 1, SERIES.length - 1)]));
  return map;
}

export default function IncomeDashboard({ a, r }: { a: IncomeAnalysis; r: ModelResult }) {
  const years = r.years;
  const yLabels = years.map((_, i) => `Year ${i + 1}`);
  const y1 = years[0];
  const you = r.parties.find((p) => p.role === "principal");
  const am = useMemo(() => amortization(a.loans, a.hold_years), [a.loans, a.hold_years]);
  const colors = partyColors(r);

  if (!years.length) return null;

  // ---- headline numbers ----
  const youIn = you && you.contribution > 0;
  const stats = (
    <div className="ia-stats">
      <Stat value={pct(r.metrics.year1_cash_on_cash_pct)} label="Cash-on-cash, Year 1" tone={(r.metrics.year1_cash_on_cash_pct ?? 0) < 0 ? "bad" : undefined} />
      <Stat value={pct(r.metrics.avg_cash_on_cash_pct)} label={`Cash-on-cash, ${years.length}-yr average`} />
      <Stat value={youIn ? pct(you!.irr_pct) : "—"} label={youIn ? "Your IRR" : "Your IRR (no cash in)"} />
      <Stat value={youIn ? xf(you!.equity_multiple) : "—"} label="Your equity multiple" />
      <Stat
        value={r.metrics.min_dscr === null ? (r.sources_uses.loans > 0 ? "—" : "No debt") : xf(r.metrics.min_dscr)}
        label="Lowest DSCR in the hold"
        tone={r.metrics.min_dscr !== null && r.metrics.min_dscr < 1 ? "bad" : r.metrics.min_dscr !== null && r.metrics.min_dscr < 1.25 ? "warn" : undefined}
      />
      <Stat value={pct(y1.break_even_occupancy_pct, 0)} label={`Break-even occupancy, Year 1 (plan ${pct(y1.occupancy_pct, 0)})`} tone={y1.break_even_occupancy_pct !== null && y1.occupancy_pct !== null && y1.break_even_occupancy_pct > y1.occupancy_pct ? "bad" : undefined} />
      <Stat value={r.metrics.equity_at_sale === null ? "—" : money(r.metrics.equity_at_sale)} label={`Equity at Year ${years.length} (value − loan)`} />
      <Stat value={pct(r.metrics.physical_occupancy_pct, 0)} label={`Occupied today · ${r.metrics.occupied_units} of ${r.metrics.total_units} units`} />
    </div>
  );

  // ---- 1. where the income goes ----
  const cols = [r.as_is, ...years];
  const colLabels = ["As is", ...yLabels];
  const hasDebt = cols.some((c) => c.debt_service > 0);
  const incomeSeries: Series[] = [
    { key: "exp", name: "Operating expenses", color: SERIES[2], values: cols.map((c) => c.total_expenses) },
    ...(hasDebt ? [{ key: "ds", name: "Debt service", color: SERIES[1], values: cols.map((c) => c.debt_service) }] : []),
    { key: "cf", name: "Cash flow", color: SERIES[0], values: cols.map((c) => c.cash_flow) },
  ];
  const incomeChart = (
    <ChartCard
      title="Where the income goes"
      subtitle="Income collected each year, split into expenses, debt service and what's left over."
      legend={[...incomeSeries].reverse().map((s) => ({ name: s.name, color: s.color }))}
      table={
        <SeriesTable
          categories={colLabels}
          series={[{ key: "inc", name: "Income", color: "", values: cols.map((c) => c.total_income) }, ...incomeSeries, { key: "noi", name: "NOI", color: "", values: cols.map((c) => c.noi) }]}
          fmt={money}
        />
      }
    >
      <BarChart
        label="Income by year split into expenses, debt service and cash flow"
        categories={colLabels}
        series={incomeSeries}
        stacked
        fmt={money}
        axisFmt={compactMoney}
        tooltipExtra={(i) => [
          { label: "Income collected", value: money(cols[i].total_income) },
          { label: "NOI", value: money(cols[i].noi) },
        ]}
      />
    </ChartCard>
  );

  // ---- 2. cash-on-cash ----
  const fundedParties = r.parties.filter((p) => p.contribution > 0);
  const byParty = a.investors.length > 0 && fundedParties.length > 0 && fundedParties.length <= 6;
  const cocSeries: Series[] = byParty
    ? [...fundedParties.filter((p) => p.role === "principal"), ...fundedParties.filter((p) => p.role === "investor")].map((p) => ({
        key: p.id,
        name: p.role === "principal" ? "You" : p.name || "Investor",
        color: colors.get(p.id) ?? SERIES[0],
        values: p.cash_on_cash_pct,
      }))
    : [{ key: "deal", name: "Whole deal", color: SERIES[0], values: years.map((y) => y.cash_on_cash_pct) }];
  const cocChart = (
    <ChartCard
      title="Cash-on-cash return"
      subtitle={byParty ? "Each year's cash flow ÷ the cash each party put in." : "Each year's cash flow ÷ the cash put in."}
      legend={cocSeries.map((s) => ({ name: s.name, color: s.color }))}
      table={
        <SeriesTable
          categories={yLabels}
          series={byParty ? [...cocSeries, { key: "deal", name: "Whole deal", color: "", values: years.map((y) => y.cash_on_cash_pct) }] : cocSeries}
          fmt={(n) => pct(n)}
          extra={[{ name: "Cash flow", values: years.map((y) => money(y.cash_flow)) }]}
        />
      }
    >
      {r.sources_uses.total_equity > 0 ? (
        <BarChart
          label="Cash-on-cash return by year"
          categories={yLabels}
          series={cocSeries}
          fmt={(n) => pct(n)}
          axisFmt={pctAxis}
          refLines={r.metrics.avg_cash_on_cash_pct !== null ? [{ value: r.metrics.avg_cash_on_cash_pct, label: `Deal average ${pct(r.metrics.avg_cash_on_cash_pct)}` }] : []}
          tooltipExtra={(i) => [
            ...(byParty ? [{ label: "Whole deal", value: pct(years[i].cash_on_cash_pct) }] : []),
            { label: "Cash flow", value: money(years[i].cash_flow) },
          ]}
        />
      ) : (
        <p className="ia-empty">No cash in yet. Add a purchase price.</p>
      )}
    </ChartCard>
  );

  // ---- 3. occupancy vs break-even ----
  const occSeries: Series[] = [
    { key: "occ", name: "Occupancy", color: SERIES[0], values: years.map((y) => y.occupancy_pct) },
    { key: "be", name: "Break-even", color: SERIES[1], values: years.map((y) => y.break_even_occupancy_pct) },
  ];
  const occChart = (
    <ChartCard
      title="Occupancy vs break-even"
      subtitle="The gap is your cushion. Below break-even, cash flow goes negative."
      legend={occSeries.map((s) => ({ name: s.name, color: s.color }))}
      table={
        <SeriesTable
          categories={yLabels}
          series={occSeries}
          fmt={(n) => pct(n, 0)}
          extra={[{ name: "Cushion", values: years.map((y) => (y.occupancy_pct === null || y.break_even_occupancy_pct === null ? "—" : `${(y.occupancy_pct - y.break_even_occupancy_pct).toFixed(0)} pts`)) }]}
        />
      }
    >
      <LineChart
        label="Planned occupancy against break-even occupancy by year"
        categories={yLabels}
        series={occSeries}
        fmt={(n) => pct(n, 0)}
        axisFmt={(n) => `${n}%`}
        domain={[0, 100]}
        refLines={r.metrics.physical_occupancy_pct !== null ? [{ value: r.metrics.physical_occupancy_pct, label: `Today ${pct(r.metrics.physical_occupancy_pct, 0)}` }] : []}
        tooltipExtra={(i) => {
          const o = years[i].occupancy_pct;
          const b = years[i].break_even_occupancy_pct;
          return o === null || b === null ? [] : [{ label: "Cushion", value: `${(o - b).toFixed(0)} pts` }];
        }}
      />
    </ChartCard>
  );

  // ---- 4. equity build-up ----
  const loanTotal = r.sources_uses.loans;
  const eqLabels = ["Buy", ...yLabels];
  const valueVals = [a.purchase_price || null, ...years.map((y) => y.value)];
  const balVals = [loanTotal, ...years.map((y) => y.loan_balance)];
  const eqSeries: Series[] = [
    { key: "val", name: "Property value", color: SERIES[0], values: valueVals },
    ...(loanTotal > 0 ? [{ key: "bal", name: "Loan balance", color: SERIES[1], values: balVals }] : []),
  ];
  const equityAt = (i: number) => (valueVals[i] === null ? null : (valueVals[i] as number) - balVals[i]);
  const eqChart = (
    <ChartCard
      title="Equity build-up"
      subtitle={`Value at a ${a.cap_rate_pct || "—"}% cap rate against what's owed. The shaded gap is your equity.`}
      legend={eqSeries.map((s) => ({ name: s.name, color: s.color }))}
      table={<SeriesTable categories={eqLabels} series={eqSeries} fmt={money} extra={[{ name: "Equity", values: eqLabels.map((_, i) => (equityAt(i) === null ? "—" : money(equityAt(i) as number))) }]} />}
    >
      {years.some((y) => y.value !== null) ? (
        <LineChart
          label="Property value and loan balance over the hold"
          categories={eqLabels}
          series={eqSeries}
          fmt={money}
          axisFmt={compactMoney}
          fillBetween={loanTotal > 0 ? ["val", "bal", SERIES[0]] : undefined}
          tooltipExtra={(i) => (equityAt(i) === null ? [] : [{ label: "Equity", value: money(equityAt(i) as number) }])}
        />
      ) : (
        <p className="ia-empty">Add a cap rate under Deal to value the property.</p>
      )}
    </ChartCard>
  );

  // ---- 5. amortization ----
  const amLabels = am.map((row) => `Yr ${row.year}`);
  const amSeries: Series[] = [
    { key: "prin", name: "Principal", color: SERIES[0], values: am.map((x) => x.principal) },
    { key: "int", name: "Interest", color: SERIES[1], values: am.map((x) => x.interest) },
  ];
  const holdIdx = Math.min(a.hold_years, am.length) - 1;
  const paidDown = holdIdx >= 0 ? loanTotal - am[holdIdx].balance : 0;
  const interestToSale = am.slice(0, holdIdx + 1).reduce((s, x) => s + x.interest, 0);
  const monthly = r.loans.reduce((s, l) => s + (l.amount > 0 ? l.monthly_payment : 0), 0);
  const amChart = (
    <ChartCard
      wide
      title="Amortization"
      subtitle={
        am.length ? (
          <>
            {money(monthly)}/mo{r.loans.length > 1 ? " across all loans" : ""} · {money(paidDown)} of principal paid down and {money(interestToSale)} of interest paid by the Year {a.hold_years} sale · {money(am[am.length - 1] ? am.reduce((s, x) => s + x.interest, 0) : 0)} interest over the full term
          </>
        ) : undefined
      }
      legend={am.length ? [...amSeries].reverse().map((s) => ({ name: s.name, color: s.color })) : undefined}
      table={
        <SeriesTable
          firstHeader="Year"
          categories={am.map((x) => String(x.year))}
          series={[{ key: "pay", name: "Payments", color: "", values: am.map((x) => x.payment) }, ...amSeries]}
          fmt={money}
          extra={[{ name: "Balance (year end)", values: am.map((x) => money(x.balance)) }]}
        />
      }
    >
      {am.length ? (
        <BarChart
          label="Principal and interest paid each year over the loan term"
          categories={amLabels}
          series={amSeries}
          stacked
          fmt={money}
          axisFmt={compactMoney}
          markers={holdIdx >= 0 && holdIdx < am.length - 1 ? [{ after: holdIdx, label: `Sale · Year ${a.hold_years}` }] : []}
          tooltipExtra={(i) => [
            { label: "Total paid", value: money(am[i].payment) },
            { label: "Balance at year end", value: money(am[i].balance) },
          ]}
        />
      ) : (
        <p className="ia-empty">No loans. This is an all-cash deal.</p>
      )}
    </ChartCard>
  );

  return (
    <section className="card ia-sec ia-viz" aria-label="At a glance">
      <h3 className="ia-h">At a glance</h3>
      {stats}
      <div className="ia-charts">
        {incomeChart}
        {cocChart}
        {occChart}
        {eqChart}
        {amChart}
      </div>
    </section>
  );
}

// Party returns chart for the Sale section: what each party gets back, against what they put in.
export function PartyReturnsChart({ r }: { r: ModelResult }) {
  if (!r.sale || r.parties.length === 0) return null;
  const segments = [
    { key: "cap", name: "Capital back", color: SERIES[2] },
    { key: "cf", name: "Cash flow", color: SERIES[0] },
    { key: "profit", name: "Profit share", color: SERIES[1] },
  ];
  const rows = r.parties.map((p) => ({
    name: p.role === "principal" ? "You" : p.name || "Investor",
    values: [p.capital_returned, p.cash_flow_total, p.profit_share],
    marker: p.contribution,
  }));
  return (
    <div className="ia-viz">
      <ChartCard
        wide
        title="What each party gets back"
        subtitle="Over the whole hold. The black tick is what they put in."
        legend={segments.map((s) => ({ name: s.name, color: s.color }))}
        table={
          <SeriesTable
            categories={rows.map((x) => x.name)}
            series={segments.map((s, k) => ({ ...s, values: rows.map((x) => x.values[k]) }))}
            fmt={money}
            extra={[
              { name: "Put in", values: r.parties.map((p) => money(p.contribution)) },
              { name: "Total back", values: r.parties.map((p) => money(p.total_received)) },
            ]}
          />
        }
      >
        <HBarChart label="Money returned to each party" rows={rows} segments={segments} fmt={money} axisFmt={compactMoney} marker="Put in" />
      </ChartCard>
    </div>
  );
}
