"use client";

// Income property analysis screen: every input is editable and optional, and
// all the numbers recalculate in the browser as you type (same model the
// server uses). Save writes the whole analysis.

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  TEMPLATES,
  blankExpense,
  blankInvestor,
  blankLoan,
  blankOtherIncome,
  blankUnitType,
  normalizeAnalysis,
  runModel,
  toNum,
  type IncomeAnalysis,
  type ModelResult,
  type YearResult,
} from "@/lib/income-model";
import { money } from "@/lib/format";
import IncomeDashboard, { PartyReturnsChart } from "./IncomeDashboard";
import { resetIncomeAnalysisAction, saveIncomeAnalysisAction, startIncomeAnalysisAction } from "@/lib/income-actions";

const pctFmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined || !isFinite(n) ? "—" : `${n.toFixed(d)}%`);
const xFmt = (n: number | null | undefined) => (n === null || n === undefined || !isFinite(n) ? "—" : `${n.toFixed(2)}x`);
const neg = (n: number) => (n < 0 ? { color: "var(--color-danger)" } : undefined);

// ---------- Inputs ----------

// A number box that lets you type freely ("185,000", "8.5", blank) and
// reports a parsed number, or null when blank (for optional fields).
function Num({
  value,
  onChange,
  nullable = false,
  placeholder,
  label,
  width,
  step,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  nullable?: boolean;
  placeholder?: string;
  label: string;
  width?: number;
  step?: string;
}) {
  const shown = (v: number | null) => (v === null ? "" : v === 0 && nullable ? "0" : v === 0 ? "" : String(Math.round(v * 100) / 100));
  const [text, setText] = useState(shown(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(shown(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused]);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      className="ia-num"
      style={width ? { width } : undefined}
      value={text}
      placeholder={placeholder ?? (nullable ? "" : "0")}
      data-step={step}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setText(e.target.value);
        const t = e.target.value.trim();
        onChange(t === "" ? (nullable ? null : 0) : toNum(t, 0));
      }}
    />
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="ia-field">
      <span className="ia-label">{label}</span>
      {children}
      {hint && <span className="ia-hint">{hint}</span>}
    </div>
  );
}

const DelBtn = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button type="button" className="ia-del" onClick={onClick} aria-label={label} title={label}>
    ×
  </button>
);

// ---------- Import / export ----------

const EXPORT_KIND = "renovationledger.income_analysis";

// Accepts an exported file ({ kind, analysis }) or a bare analysis object.
// Returns the analysis, normalized, or an error message.
function parseImport(text: string): { ok: true; analysis: IncomeAnalysis } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't valid JSON." };
  }
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const body = obj && obj.kind === EXPORT_KIND && obj.analysis && typeof obj.analysis === "object" ? (obj.analysis as Record<string, unknown>) : obj;
  if (!body || !Array.isArray(body.unit_types) || !("purchase_price" in body)) {
    return { ok: false, error: "That file isn't an income analysis export." };
  }
  return { ok: true, analysis: normalizeAnalysis(body) };
}

function readFile(file: File): Promise<string> {
  return file.text();
}

function downloadAnalysis(a: IncomeAnalysis, name: string) {
  const blob = new Blob([JSON.stringify({ kind: EXPORT_KIND, version: 1, exported_at: new Date().toISOString(), analysis: normalizeAnalysis(a) }, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${(name || "income-analysis").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "income-analysis"}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Template picker ----------

export function StartIncomeAnalysis({ projectId }: { projectId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const start = async (key: string) => {
    setBusy(key);
    const r = await startIncomeAnalysisAction(projectId, key);
    setBusy(null);
    if (!r.ok) return setErr(r.error);
    router.refresh();
  };
  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <h2 className="h4" style={{ fontWeight: 600, marginBottom: 4 }}>Start an income property analysis</h2>
      <p className="small secondary" style={{ marginBottom: 16 }}>
        Pick a starting template. It comes in blank: unit types and expense lines are suggestions you can rename, delete or add to.
        Loans and investors are optional.
      </p>
      {err && <div className="form-error">{err}</div>}
      <div className="ia-templates">
        {TEMPLATES.map((t) => (
          <button key={t.key} type="button" className="ia-template" disabled={!!busy} onClick={() => start(t.key)}>
            <b>{t.name}</b>
            <span>{t.units.length ? t.units.join(", ") : "No rows. Build it from scratch."}</span>
            {busy === t.key && <span>Starting…</span>}
          </button>
        ))}
      </div>
      <p className="small secondary" style={{ marginTop: 16 }}>
        Have a saved analysis?{" "}
        <label className="ia-link" style={{ fontSize: 14 }}>
          {busy === "import" ? "Importing…" : "Import a .json file"}
          <input
            type="file"
            accept=".json,application/json"
            hidden
            disabled={!!busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setErr("");
              const parsed = parseImport(await readFile(file));
              if (!parsed.ok) return setErr(parsed.error);
              setBusy("import");
              const r = await saveIncomeAnalysisAction(projectId, parsed.analysis);
              setBusy(null);
              if (!r.ok) return setErr(r.error);
              router.refresh();
            }}
          />
        </label>
      </p>
    </div>
  );
}

// ---------- The analysis ----------

export default function IncomeAnalysisClient({
  projectId,
  projectName = "",
  initial,
  budgetTotal,
}: {
  projectId: number;
  projectName?: string;
  initial: IncomeAnalysis;
  budgetTotal: number;
}) {
  const router = useRouter();
  const [a, setA] = useState<IncomeAnalysis>(initial);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const r: ModelResult = useMemo(() => runModel(a, { budgetTotal }), [a, budgetTotal]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (patch: Partial<IncomeAnalysis>) => {
    setA((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };
  // Update one row of a list by id.
  function row<K extends "unit_types" | "other_income" | "expenses" | "loans" | "investors">(key: K, rid: string, patch: Partial<IncomeAnalysis[K][number]>) {
    setA((prev) => ({ ...prev, [key]: (prev[key] as { id: string }[]).map((x) => (x.id === rid ? { ...x, ...patch } : x)) }));
    setDirty(true);
  }
  function remove<K extends "unit_types" | "other_income" | "expenses" | "loans" | "investors">(key: K, rid: string) {
    setA((prev) => ({ ...prev, [key]: (prev[key] as { id: string }[]).filter((x) => x.id !== rid) }));
    setDirty(true);
  }
  const setHold = (n: number) => {
    const hold = Math.min(30, Math.max(1, Math.round(n || 1)));
    setA((prev) => {
      const years = Array.from({ length: hold }, (_, i) => prev.years[i] ?? prev.years[prev.years.length - 1] ?? { occupancy_pct: 0, rent_basis: "street" as const });
      return { ...prev, hold_years: hold, years };
    });
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    const res = await saveIncomeAnalysisAction(projectId, a);
    setSaving(false);
    if (!res.ok) return setMsg({ text: res.error, err: true });
    setDirty(false);
    setMsg({ text: "Saved", err: false });
    router.refresh();
  };
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.err ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [msg]);

  const y1 = r.years[0];
  const su = r.sources_uses;
  const cols: YearResult[] = [r.as_is, ...r.years];

  return (
    <div className="ia">
      {/* Summary */}
      <div className="grid-4 ia-summary">
        <div className="card card-dark">
          <div className="ia-big" style={neg(y1?.noi ?? 0)}>{money(y1?.noi ?? 0)}</div>
          <div className="stat-label">Year 1 NOI · as-is {money(r.as_is.noi)}</div>
        </div>
        <div className="card card-dark">
          <div className="ia-big" style={y1?.dscr !== null && (y1?.dscr ?? 2) < 1.25 ? { color: "#ffb4a6" } : undefined}>{xFmt(y1?.dscr)}</div>
          <div className="stat-label">Year 1 DSCR (NOI ÷ debt service)</div>
        </div>
        <div className="card card-dark">
          <div className="ia-big">{pctFmt(r.metrics.going_in_cap_pct, 2)}</div>
          <div className="stat-label">Going-in cap · as-is {pctFmt(r.metrics.as_is_cap_pct, 2)}</div>
        </div>
        <div className="card card-dark">
          <div className="ia-big" style={neg(r.sale?.profit ?? 0)}>{r.sale ? money(r.sale.profit) : "—"}</div>
          <div className="stat-label">{r.sale ? `Profit at Year ${r.sale.year} sale, after capital back` : "Add a cap rate to see the sale"}</div>
        </div>
      </div>
      {r.warnings.length > 0 && (
        <div className="ia-warn" role="status">
          {r.warnings.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>
      )}

      <IncomeDashboard a={a} r={r} />

      {/* Deal */}
      <section className="card ia-sec">
        <h3 className="ia-h">Deal</h3>
        <div className="ia-grid">
          <Field label="Purchase price">
            <Num label="Purchase price" value={a.purchase_price} onChange={(v) => set({ purchase_price: v ?? 0 })} />
          </Field>
          <Field label="Closing costs">
            <Num label="Closing costs" value={a.closing_costs} onChange={(v) => set({ closing_costs: v ?? 0 })} />
          </Field>
          <Field label="Repairs / value-add (capex)" hint={a.capex_mode === "budget" ? `Rehab budget total: ${money(budgetTotal)}` : undefined}>
            <div style={{ display: "flex", gap: 6 }}>
              <select aria-label="Capex source" value={a.capex_mode} onChange={(e) => set({ capex_mode: e.target.value as IncomeAnalysis["capex_mode"] })}>
                <option value="budget">From the Budget tab</option>
                <option value="manual">Enter an amount</option>
                <option value="none">None</option>
              </select>
              {a.capex_mode === "manual" && <Num label="Capex amount" value={a.capex_manual} onChange={(v) => set({ capex_manual: v ?? 0 })} />}
            </div>
          </Field>
          <Field label="Hold (years)">
            <Num label="Hold years" value={a.hold_years} onChange={(v) => setHold(v ?? 1)} />
          </Field>
          <Field label="Cap rate %" hint="Values each year: NOI ÷ cap rate">
            <Num label="Cap rate" value={a.cap_rate_pct} onChange={(v) => set({ cap_rate_pct: v ?? 0 })} />
          </Field>
          <Field label="Exit cap rate %" hint="Blank = same as cap rate">
            <Num label="Exit cap rate" nullable placeholder={a.cap_rate_pct ? String(a.cap_rate_pct) : ""} value={a.exit_cap_rate_pct} onChange={(v) => set({ exit_cap_rate_pct: v })} />
          </Field>
          <Field label="Cost to sell %">
            <Num label="Cost to sell" value={a.cost_to_sell_pct} onChange={(v) => set({ cost_to_sell_pct: v ?? 0 })} />
          </Field>
          <Field label="Rent growth % / yr" hint="From Year 2">
            <Num label="Rent growth" value={a.rent_growth_pct} onChange={(v) => set({ rent_growth_pct: v ?? 0 })} />
          </Field>
          <Field label="Expense growth % / yr" hint="Fixed lines, from Year 2">
            <Num label="Expense growth" value={a.expense_growth_pct} onChange={(v) => set({ expense_growth_pct: v ?? 0 })} />
          </Field>
        </div>

        <div className="ia-su">
          <table className="data ia-table">
            <thead>
              <tr>
                <th>Uses</th>
                <th className="num"></th>
                <th>Sources</th>
                <th className="num"></th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Purchase</td>
                <td className="num">{money(su.purchase_price)}</td>
                <td>Loans</td>
                <td className="num">{money(su.loans)}</td>
              </tr>
              <tr>
                <td>Closing costs</td>
                <td className="num">{money(su.closing_costs)}</td>
                <td>Investors</td>
                <td className="num">{money(su.investors)}</td>
              </tr>
              <tr>
                <td>Capex</td>
                <td className="num">{money(su.capex)}</td>
                <td>You (principal)</td>
                <td className="num">{money(su.principal)}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td>Total cost</td>
                <td className="num">{money(su.total_uses)}</td>
                <td>Total equity in</td>
                <td className="num">{money(su.total_equity)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Unit mix */}
      <section className="card ia-sec">
        <h3 className="ia-h">
          Unit mix
          <span className="ia-hint">
            {r.metrics.occupied_units} of {r.metrics.total_units} paying today ({pctFmt(r.metrics.physical_occupancy_pct, 0)})
          </span>
        </h3>
        <div className="table-wrap">
          <table className="data ia-table">
            <thead>
              <tr>
                <th>Type</th>
                <th className="num">Units</th>
                <th className="num">Paying</th>
                <th className="num">Sq ft</th>
                <th className="num">Avg rent paid</th>
                <th className="num">Street rent</th>
                <th className="num">Market rent</th>
                <th className="num">Now / mo</th>
                <th className="num">Full at street</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {a.unit_types.map((u) => (
                <tr key={u.id}>
                  <td>
                    <input aria-label="Unit type" className="ia-text" value={u.name} onChange={(e) => row("unit_types", u.id, { name: e.target.value })} placeholder="e.g. 10x10" />
                  </td>
                  <td className="num"><Num label={`${u.name} units`} width={64} value={u.count} onChange={(v) => row("unit_types", u.id, { count: v ?? 0 })} /></td>
                  <td className="num"><Num label={`${u.name} paying`} width={64} value={u.occupied} onChange={(v) => row("unit_types", u.id, { occupied: v ?? 0 })} /></td>
                  <td className="num"><Num label={`${u.name} sq ft`} width={64} value={u.sqft} onChange={(v) => row("unit_types", u.id, { sqft: v ?? 0 })} /></td>
                  <td className="num"><Num label={`${u.name} avg rent paid`} width={84} value={u.current_rent} onChange={(v) => row("unit_types", u.id, { current_rent: v ?? 0 })} /></td>
                  <td className="num"><Num label={`${u.name} street rent`} width={84} value={u.street_rent} onChange={(v) => row("unit_types", u.id, { street_rent: v ?? 0 })} /></td>
                  <td className="num"><Num label={`${u.name} market rent`} width={84} value={u.market_rent} onChange={(v) => row("unit_types", u.id, { market_rent: v ?? 0 })} /></td>
                  <td className="num">{money(Math.min(u.occupied, u.count) * u.current_rent)}</td>
                  <td className="num">{money(u.count * u.street_rent)}</td>
                  <td><DelBtn label={`Remove ${u.name || "unit type"}`} onClick={() => remove("unit_types", u.id)} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="num">{r.metrics.total_units}</td>
                <td className="num">{r.metrics.occupied_units}</td>
                <td></td>
                <td></td>
                <td></td>
                <td className="num">{money(a.unit_types.reduce((s, u) => s + u.count * u.market_rent, 0))}</td>
                <td className="num">{money(a.unit_types.reduce((s, u) => s + Math.min(u.occupied, u.count) * u.current_rent, 0))}</td>
                <td className="num">{money(a.unit_types.reduce((s, u) => s + u.count * u.street_rent, 0))}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ unit_types: [...a.unit_types, blankUnitType()] })}>
          + Add unit type
        </button>
        <p className="ia-hint" style={{ marginTop: 8 }}>
          Rents are monthly. Leases like a restaurant or shop can be their own type with 1 unit. Market rent total is shown under its column.
        </p>
      </section>

      {/* Occupancy by year */}
      <section className="card ia-sec">
        <h3 className="ia-h">Income by year</h3>
        <div className="ia-grid" style={{ marginBottom: 12 }}>
          <Field label="As-is income collected (annual)" hint={`Trailing 12 months actual. Blank = from today's paying units (${money(r.metrics.occupied_units ? a.unit_types.reduce((s, u) => s + Math.min(u.occupied, u.count) * u.current_rent, 0) * 12 : 0)}/yr)`}>
            <Num label="As-is collected" nullable value={a.as_is_collected} onChange={(v) => set({ as_is_collected: v })} />
          </Field>
        </div>
        <div className="table-wrap">
          <table className="data ia-table">
            <thead>
              <tr>
                <th></th>
                {a.years.map((_, i) => (
                  <th key={i} className="num">Year {i + 1}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Economic occupancy %</td>
                {a.years.map((y, i) => (
                  <td key={i} className="num">
                    <Num
                      label={`Year ${i + 1} occupancy`}
                      width={64}
                      value={y.occupancy_pct}
                      onChange={(v) => set({ years: a.years.map((x, j) => (j === i ? { ...x, occupancy_pct: v ?? 0 } : x)) })}
                    />
                  </td>
                ))}
              </tr>
              <tr>
                <td>Rents at</td>
                {a.years.map((y, i) => (
                  <td key={i} className="num">
                    <select
                      aria-label={`Year ${i + 1} rents`}
                      value={y.rent_basis}
                      onChange={(e) => set({ years: a.years.map((x, j) => (j === i ? { ...x, rent_basis: e.target.value as "street" | "market" } : x)) })}
                    >
                      <option value="street">Street</option>
                      <option value="market">Market</option>
                    </select>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="muted">Break-even occupancy</td>
                {r.years.map((y, i) => (
                  <td key={i} className="num muted">{pctFmt(y.break_even_occupancy_pct)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="ia-hint" style={{ marginTop: 8 }}>
          Collected rent = every unit at the chosen rents × occupancy. Use occupancy below today&apos;s for a lease-up year.
        </p>

        <h4 className="ia-h4">Other income</h4>
        {a.other_income.length > 0 && (
          <div className="table-wrap">
            <table className="data ia-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th className="num">As-is / yr</th>
                  <th className="num">Year 1 / yr</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {a.other_income.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <input aria-label="Other income source" className="ia-text" value={o.name} placeholder="e.g. Tenant insurance" onChange={(e) => row("other_income", o.id, { name: e.target.value })} />
                    </td>
                    <td className="num"><Num label={`${o.name} as-is`} width={96} value={o.as_is_annual} onChange={(v) => row("other_income", o.id, { as_is_annual: v ?? 0 })} /></td>
                    <td className="num"><Num label={`${o.name} Year 1`} width={96} value={o.projected_annual} onChange={(v) => row("other_income", o.id, { projected_annual: v ?? 0 })} /></td>
                    <td><DelBtn label={`Remove ${o.name || "income"}`} onClick={() => remove("other_income", o.id)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ other_income: [...a.other_income, blankOtherIncome()] })}>
          + Add other income
        </button>
      </section>

      {/* Expenses */}
      <section className="card ia-sec">
        <h3 className="ia-h">Expenses</h3>
        <div className="table-wrap">
          <table className="data ia-table">
            <thead>
              <tr>
                <th>Expense</th>
                <th className="num">As-is / yr</th>
                <th>Projected as</th>
                <th className="num">Year 1 basis</th>
                <th className="num">Year 1</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {a.expenses.map((e, k) => {
                const ratio = r.as_is.total_income > 0 ? (e.as_is_annual / r.as_is.total_income) * 100 : 0;
                return (
                  <tr key={e.id}>
                    <td>
                      <input aria-label="Expense name" className="ia-text" value={e.name} placeholder="Expense" onChange={(ev) => row("expenses", e.id, { name: ev.target.value })} />
                    </td>
                    <td className="num"><Num label={`${e.name} as-is`} width={90} value={e.as_is_annual} onChange={(v) => row("expenses", e.id, { as_is_annual: v ?? 0 })} /></td>
                    <td>
                      <select aria-label={`${e.name} method`} value={e.method} onChange={(ev) => row("expenses", e.id, { method: ev.target.value as "fixed" | "pct_income" })}>
                        <option value="fixed">Fixed $ / yr</option>
                        <option value="pct_income">% of income</option>
                      </select>
                    </td>
                    <td className="num">
                      {e.method === "fixed" ? (
                        <Num label={`${e.name} Year 1 amount`} width={90} nullable placeholder={e.as_is_annual ? `${Math.round(e.as_is_annual)}` : "0"} value={e.amount} onChange={(v) => row("expenses", e.id, { amount: v })} />
                      ) : (
                        <span style={{ whiteSpace: "nowrap" }}>
                          <Num label={`${e.name} percent of income`} width={64} nullable placeholder={ratio ? ratio.toFixed(2) : "0"} value={e.pct} onChange={(v) => row("expenses", e.id, { pct: v })} /> %
                        </span>
                      )}
                    </td>
                    <td className="num">{money(y1?.expenses[k]?.amount ?? 0)}</td>
                    <td><DelBtn label={`Remove ${e.name || "expense"}`} onClick={() => remove("expenses", e.id)} /></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="num">{money(r.as_is.total_expenses)}</td>
                <td></td>
                <td></td>
                <td className="num">{money(y1?.total_expenses ?? 0)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ expenses: [...a.expenses, blankExpense()] })}>
          + Add expense
        </button>
        <p className="ia-hint" style={{ marginTop: 8 }}>
          A blank basis uses the as-is figure: the same dollars for fixed lines, or the same share of income for % lines.
        </p>
      </section>

      {/* Financing */}
      <section className="card ia-sec">
        <h3 className="ia-h">
          Financing <span className="ia-hint">Optional. Leave empty for an all-cash deal.</span>
        </h3>
        {a.loans.map((l, k) => {
          const s = r.loans[k];
          return (
            <div key={l.id} className="ia-party">
              <div className="ia-grid">
                <Field label="Name">
                  <input aria-label="Loan name" className="ia-text" value={l.name} onChange={(e) => row("loans", l.id, { name: e.target.value })} />
                </Field>
                <Field label="Amount" hint={a.purchase_price ? `${pctFmt((l.amount / a.purchase_price) * 100, 0)} of price` : undefined}>
                  <Num label="Loan amount" value={l.amount} onChange={(v) => row("loans", l.id, { amount: v ?? 0 })} />
                </Field>
                <Field label="Interest rate %">
                  <Num label="Interest rate" value={l.rate_pct} onChange={(v) => row("loans", l.id, { rate_pct: v ?? 0 })} />
                </Field>
                <Field label="Amortization (years)" hint="0 = interest only">
                  <Num label="Amortization years" nullable value={l.amort_years} onChange={(v) => row("loans", l.id, { amort_years: v ?? 0 })} />
                </Field>
                <Field label="Interest-only months">
                  <Num label="Interest-only months" value={l.io_months} onChange={(v) => row("loans", l.id, { io_months: v ?? 0 })} />
                </Field>
              </div>
              <div className="ia-party-foot">
                <span>
                  {money(s?.monthly_payment ?? 0)}/mo{l.io_months > 0 && l.amort_years > 0 ? ` after ${money(s?.io_payment ?? 0)}/mo interest only` : ""} ·{" "}
                  {money(s?.annual_debt_service[0] ?? 0)} Year 1 · balance {money(s?.balance_end[a.hold_years - 1] ?? 0)} at Year {a.hold_years}
                </span>
                <DelBtn label={`Remove ${l.name}`} onClick={() => remove("loans", l.id)} />
              </div>
            </div>
          );
        })}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ loans: [...a.loans, blankLoan(a.loans.length ? `Loan ${a.loans.length + 1}` : "Loan")] })}>
            + Add loan
          </button>
        </div>
      </section>

      {/* Investors */}
      <section className="card ia-sec">
        <h3 className="ia-h">
          Investors <span className="ia-hint">Optional. Whatever they don&apos;t cover, you do.</span>
        </h3>
        {a.investors.map((inv) => (
          <div key={inv.id} className="ia-party">
            <div className="ia-grid">
              <Field label="Name">
                <input aria-label="Investor name" className="ia-text" value={inv.name} onChange={(e) => row("investors", inv.id, { name: e.target.value })} />
              </Field>
              <Field label="Contribution" hint={su.total_uses ? `${pctFmt((inv.contribution / su.total_uses) * 100, 0)} of total cost` : undefined}>
                <Num label="Contribution" value={inv.contribution} onChange={(v) => row("investors", inv.id, { contribution: v ?? 0 })} />
              </Field>
              <Field label="Share of cash flow %">
                <Num label="Share of cash flow" value={inv.cash_flow_share_pct} onChange={(v) => row("investors", inv.id, { cash_flow_share_pct: v ?? 0 })} />
              </Field>
              <Field label="Share of profit at sale %" hint="After everyone's capital is paid back">
                <Num label="Share of profit at sale" value={inv.equity_share_pct} onChange={(v) => row("investors", inv.id, { equity_share_pct: v ?? 0 })} />
              </Field>
            </div>
            <div className="ia-party-foot">
              <span>
                {su.total_uses - su.loans > 0 && (
                  <button
                    type="button"
                    className="ia-link"
                    onClick={() => row("investors", inv.id, { contribution: Math.max(0, su.total_uses - su.loans - (su.investors - inv.contribution)) })}
                  >
                    Cover all the equity needed
                  </button>
                )}
              </span>
              <DelBtn label={`Remove ${inv.name}`} onClick={() => remove("investors", inv.id)} />
            </div>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ investors: [...a.investors, blankInvestor(a.investors.length ? `Investor ${a.investors.length + 1}` : "Investor")] })}>
          + Add investor
        </button>
      </section>

      {/* Pro forma */}
      <section className="card ia-sec">
        <h3 className="ia-h">Pro forma</h3>
        <div className="table-wrap">
          <table className="data ia-table ia-pf">
            <thead>
              <tr>
                <th></th>
                {cols.map((c) => (
                  <th key={c.label} className="num">{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <PfRow label="Occupancy" cols={cols} f={(c) => pctFmt(c.occupancy_pct, 0)} muted />
              <PfRow label="Gross potential rent" cols={cols} f={(c) => money(c.gross_potential_rent)} />
              <PfRow label="Vacancy / loss" cols={cols} f={(c) => money(-c.vacancy_loss)} muted />
              <PfRow label="Other income" cols={cols} f={(c) => money(c.other_income)} />
              <PfRow label="Income collected" cols={cols} f={(c) => money(c.total_income)} strong />
              {a.expenses.map((e, k) => (
                <PfRow key={e.id} label={e.name || "Expense"} cols={cols} f={(c) => money(c.expenses[k]?.amount ?? 0)} muted indent />
              ))}
              <PfRow label="Total expenses" cols={cols} f={(c) => money(c.total_expenses)} />
              <PfRow label="Expense ratio" cols={cols} f={(c) => pctFmt(c.expense_ratio)} muted />
              <PfRow label="Net operating income" cols={cols} f={(c) => money(c.noi)} strong neg />
              <PfRow label="Debt service" cols={cols} f={(c) => money(c.debt_service)} />
              <PfRow label="Cash flow after debt" cols={cols} f={(c) => money(c.cash_flow)} strong neg />
              <PfRow label="DSCR" cols={cols} f={(c) => xFmt(c.dscr)} />
              {a.investors.map((inv, k) => (
                <PfRow key={inv.id} label={`To ${inv.name}`} cols={cols} f={(c) => money(c.investor_distributions[k] ?? 0)} muted indent />
              ))}
              {a.investors.length > 0 && <PfRow label="To you" cols={cols} f={(c) => money(c.principal_cash_flow)} neg />}
              <PfRow label="Cash-on-cash" cols={cols} f={(c) => pctFmt(c.cash_on_cash_pct)} muted />
              <PfRow label={`Value at ${a.cap_rate_pct || "—"}% cap`} cols={cols} f={(c) => (c.value === null ? "—" : money(c.value))} />
              <PfRow label="Loan balance (year end)" cols={cols} f={(c) => money(c.loan_balance)} muted />
            </tbody>
          </table>
        </div>
        <p className="ia-hint" style={{ marginTop: 8 }}>
          As-is uses today&apos;s income against the new debt. Investors are paid their share of positive cash flow only; a shortfall is yours.
        </p>
      </section>

      {/* Sale and returns */}
      <section className="card ia-sec">
        <h3 className="ia-h">Sale and returns</h3>
        {!r.sale ? (
          <p className="small secondary">Add a cap rate under Deal to value the property at sale.</p>
        ) : (
          <>
            <table className="data ia-table" style={{ maxWidth: 520, marginBottom: 16 }}>
              <tbody>
                <tr><td>Sale price (Year {r.sale.year} NOI ÷ {r.sale.cap_rate_pct}%)</td><td className="num">{money(r.sale.sale_price)}</td></tr>
                <tr><td>Cost to sell</td><td className="num">{money(-r.sale.cost_to_sell)}</td></tr>
                <tr><td>Loan payoff</td><td className="num">{money(-r.sale.loan_payoff)}</td></tr>
                <tr><td><b>Net proceeds</b></td><td className="num"><b style={neg(r.sale.net_proceeds)}>{money(r.sale.net_proceeds)}</b></td></tr>
                <tr><td>Capital paid back</td><td className="num">{money(-r.sale.capital_returned)}</td></tr>
                <tr><td><b>Profit to split</b></td><td className="num"><b style={neg(r.sale.profit)}>{money(r.sale.profit)}</b></td></tr>
              </tbody>
            </table>
            <div className="table-wrap">
              <table className="data ia-table">
                <thead>
                  <tr>
                    <th></th>
                    <th className="num">Put in</th>
                    <th className="num">Cash flow</th>
                    <th className="num">Capital back</th>
                    <th className="num">Profit share</th>
                    <th className="num">Total profit</th>
                    <th className="num">Multiple</th>
                    <th className="num">IRR</th>
                    <th className="num">Avg / yr</th>
                  </tr>
                </thead>
                <tbody>
                  {r.parties.map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td className="num">{money(p.contribution)}</td>
                      <td className="num" style={neg(p.cash_flow_total)}>{money(p.cash_flow_total)}</td>
                      <td className="num">{money(p.capital_returned)}</td>
                      <td className="num">{money(p.profit_share)}</td>
                      <td className="num" style={neg(p.profit)}><b>{money(p.profit)}</b></td>
                      <td className="num">{p.contribution > 0 ? xFmt(p.equity_multiple) : "—"}</td>
                      <td className="num">{p.contribution > 0 ? pctFmt(p.irr_pct) : "No cash in"}</td>
                      <td className="num">{pctFmt(p.annualized_pct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="ia-hint" style={{ marginTop: 8 }}>
              IRR weighs when the money comes back; &ldquo;Avg / yr&rdquo; is total profit ÷ money in ÷ years, the simple figure most spreadsheets show.
            </p>
            <PartyReturnsChart r={r} />
          </>
        )}
      </section>

      <section className="card ia-sec">
        <h3 className="ia-h">Notes</h3>
        <textarea aria-label="Notes" rows={4} value={a.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Assumptions, seller info, things to verify…" />
        <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadAnalysis(a, projectName)}>
            Export (.json)
          </button>
          <label className="btn btn-ghost btn-sm" style={{ cursor: "pointer" }}>
            Import…
            <input
              type="file"
              accept=".json,application/json"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const parsed = parseImport(await readFile(file));
                if (!parsed.ok) return setMsg({ text: parsed.error, err: true });
                if (!confirm("Replace everything in this analysis with the imported file? Nothing is saved until you click Save.")) return;
                setA(parsed.analysis);
                setDirty(true);
                setMsg({ text: "Imported. Review it, then Save.", err: false });
              }}
            />
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ color: "var(--color-danger)" }}
            onClick={async () => {
              if (!confirm("Start over? This deletes this analysis and lets you pick a template again.")) return;
              const res = await resetIncomeAnalysisAction(projectId);
              if (!res.ok) return setMsg({ text: res.error, err: true });
              setDirty(false);
              router.refresh();
            }}
          >
            Start over
          </button>
        </div>
      </section>

      <div className={`ia-savebar${dirty ? " dirty" : ""}`}>
        <span>{dirty ? "Unsaved changes" : "All changes saved"}</span>
        <button type="button" className="btn btn-primary btn-sm" disabled={!dirty || saving} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
      {msg && (
        <div className={`toast${msg.err ? " err" : ""}`} role={msg.err ? "alert" : "status"}>
          {msg.text}
        </div>
      )}
    </div>
  );
}

function PfRow({
  label,
  cols,
  f,
  strong,
  muted,
  indent,
  neg: colorNeg,
}: {
  label: string;
  cols: YearResult[];
  f: (c: YearResult) => string;
  strong?: boolean;
  muted?: boolean;
  indent?: boolean;
  neg?: boolean;
}) {
  return (
    <tr className={`${strong ? "ia-strong" : ""}${muted ? " ia-muted" : ""}`}>
      <td style={indent ? { paddingLeft: 24 } : undefined}>{label}</td>
      {cols.map((c) => (
        <td key={c.label} className="num" style={colorNeg && c.noi !== undefined && f(c).startsWith("-") ? { color: "var(--color-danger)" } : undefined}>
          {f(c)}
        </td>
      ))}
    </tr>
  );
}
