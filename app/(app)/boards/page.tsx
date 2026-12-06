import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getPortfolio } from "@/lib/board";
import { money } from "@/lib/format";

export const metadata: Metadata = { title: "Boards", robots: { index: false } };
export const dynamic = "force-dynamic";

const HEALTH: Record<string, { label: string; cls: string }> = {
  on_track: { label: "On track", cls: "flag flag-ok" },
  contingency_in_use: { label: "Contingency in use", cls: "flag flag-warn" },
  over_budget: { label: "Over budget", cls: "flag flag-bad" },
  complete: { label: "Complete", cls: "flag" },
};

export default async function PortfolioPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const { all } = await searchParams;
  const user = await requireUser();
  const includeCompleted = all === "1";
  const rows = getPortfolio(user.id, { includeCompleted });
  const overdue = rows.reduce((s, r) => s + r.overdue_count, 0);
  const over = rows.filter((r) => r.health === "over_budget").length;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="overline">Portfolio</div>
          <h1 className="h2">Rehab boards</h1>
        </div>
        <Link href="/boards/templates" className="btn btn-ghost btn-sm">
          Phase template
        </Link>
      </div>

      <div className="grid-3" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginBottom: 16, gap: 8 }}>
        <div className="card card-dark" style={{ padding: 14 }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{rows.filter((r) => r.health !== "complete").length}</div>
          <div className="small muted">active</div>
        </div>
        <div className="card card-dark" style={{ padding: 14 }}>
          <div style={{ fontSize: 24, fontWeight: 700, color: overdue ? "#ffb4a6" : undefined }}>{overdue}</div>
          <div className="small muted">overdue cards</div>
        </div>
        <div className="card card-dark" style={{ padding: 14 }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{over}</div>
          <div className="small muted">over budget</div>
        </div>
      </div>

      <div className="chip-row" style={{ marginBottom: 12 }}>
        <Link href="/boards" className={`chip${includeCompleted ? "" : " chip-on"}`}>
          Active
        </Link>
        <Link href="/boards?all=1" className={`chip${includeCompleted ? " chip-on" : ""}`}>
          Include completed
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="empty">
          <p>No active rehabs. Projects marked Planning or Active show up here.</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {rows.map((r) => {
            const h = HEALTH[r.health];
            const pc = r.percent_complete;
            const phaseText = r.health === "complete" ? "Complete" : r.current_phase ? r.current_phase.label : r.phases_set ? "No open phase" : "Phases not set";
            return (
              <Link key={r.project_id} href={`/projects/${r.project_id}/board`} className="card pf-row">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="pf-title">
                      {r.name} — <em>{phaseText}</em>
                    </div>
                    <div className="small secondary">
                      {r.address}
                      {r.phases_set ? ` · ${r.active_phase_count} of 12 phases` : ""}
                    </div>
                  </div>
                  <span className={h.cls} style={{ whiteSpace: "nowrap" }}>
                    {h.label}
                  </span>
                </div>
                {r.phases_set && (
                  <div className="pf-strip" aria-label="Phase progress">
                    {r.phase_bar.map((p) => (
                      <span key={p.number} className={p.state} title={`${p.number} ${p.name}: ${p.state}`} />
                    ))}
                  </div>
                )}
                <div>
                  <div className="small" style={{ marginBottom: 4 }}>
                    <b>{pc.budget_weighted !== null ? `${Math.round(pc.budget_weighted)}%` : "—"}</b> complete (budget) ·{" "}
                    {pc.cards !== null ? `${Math.round(pc.cards)}% cards` : "no cards"}
                  </div>
                  <div className="progress">
                    <div className={r.health === "over_budget" ? "over" : ""} style={{ width: `${Math.min(100, pc.budget_weighted ?? 0)}%` }} />
                  </div>
                </div>
                <div className="pf-stats">
                  <div>
                    <b>{r.days.elapsed !== null ? `${r.days.elapsed}${r.days.target !== null ? ` / ${r.days.target}` : ""}` : "—"}</b>days in / target
                  </div>
                  <div>
                    <b style={{ color: r.overdue_count ? "var(--color-danger)" : undefined }}>{r.overdue_count}</b>overdue cards
                  </div>
                  <div>
                    <b>{money(r.spent)}</b>of {money(r.budget_total)}
                  </div>
                  <div>
                    <b>{r.status === "planning" ? "Planning" : r.status === "active" ? "Active" : "Done"}</b>project status
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
