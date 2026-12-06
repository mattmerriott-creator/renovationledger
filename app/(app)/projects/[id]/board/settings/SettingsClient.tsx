"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { BoardColumn, ProjectPhase } from "@/lib/board";
import { REHAB_PHASES } from "@/lib/phases";
import {
  saveScopeAction,
  setPermitFlagsAction,
  setGatesAction,
  applyTemplateAction,
  addColumnAction,
  renameColumnAction,
  shiftColumnAction,
  archiveColumnAction,
  restoreColumnAction,
} from "@/lib/board-actions";
import { useToast } from "../ui";

type Props = {
  projectId: number;
  scopeSummary: string;
  phasesSet: boolean;
  gates: boolean;
  explicitCurrent: number | null;
  computedCurrent: number | null;
  phases: ProjectPhase[];
  suggestions: { number: number; suggested: boolean; reasons: string[] }[];
  cardCounts: Record<number, number>;
  questions: { phase: number; lines: string[] }[];
  columns: (BoardColumn & { cards: number })[];
};

export default function SettingsClient(p: Props) {
  const router = useRouter();
  const { show, node } = useToast();
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState(p.scopeSummary);
  const [on, setOn] = useState<Set<number>>(
    () =>
      new Set(
        p.phasesSet
          ? p.phases.filter((x) => x.status !== "skipped").map((x) => x.number)
          : p.suggestions.filter((s) => s.suggested).map((s) => s.number)
      )
  );
  const [current, setCurrent] = useState<number | null>(p.explicitCurrent);
  const [newCol, setNewCol] = useState("");

  const call = async (pr: Promise<{ ok: boolean; error?: string }>, msg?: string) => {
    setBusy(true);
    const r = await pr;
    setBusy(false);
    if (!r.ok) {
      show((r as { error: string }).error, true);
      return false;
    }
    if (msg) show(msg);
    router.refresh();
    return true;
  };

  const toggle = (n: number) => {
    const next = new Set(on);
    if (next.has(n)) next.delete(n);
    else next.add(n);
    setOn(next);
  };

  const activeCols = p.columns.filter((c) => !c.archived_at);
  const archived = p.columns.filter((c) => c.archived_at);
  const asked = (phase: number) => p.phases.find((x) => x.number === phase)!;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 760 }}>
      <div>
        <Link href={`/projects/${p.projectId}/board`} className="small secondary">
          ‹ Board
        </Link>
        <h2 className="h3" style={{ fontSize: 24, marginTop: 6 }}>
          Scope &amp; phases
        </h2>
        {!p.phasesSet && (
          <p className="small secondary" style={{ marginTop: 4 }}>
            Suggested from this project&apos;s budget lines. Turn off what this job doesn&apos;t need, then save.
          </p>
        )}
      </div>

      <section className="dsec">
        <div className="dsec-h">Scope review</div>
        <label htmlFor="scope" className="small secondary" style={{ fontWeight: 400 }}>
          A short summary of the job, for you and Rob. Phases below are suggested from the budget lines.
        </label>
        <textarea id="scope" rows={3} value={scope} onChange={(e) => setScope(e.target.value)} placeholder="e.g. Full interior rehab: roof, rough-in, drywall, paint, kitchen, LVP." />
      </section>

      <section className="dsec">
        <div className="dsec-h">
          Phases · {on.size} on
          <span>{p.phasesSet ? "" : "Not saved yet"}</span>
        </div>
        {REHAB_PHASES.map((ph) => {
          const s = p.suggestions.find((x) => x.number === ph.number)!;
          const cards = p.cardCounts[ph.number] ?? 0;
          const isOn = on.has(ph.number);
          const why = s.reasons.length ? `From: ${s.reasons.join(", ")}` : ph.number === 1 || ph.number === 12 ? "Always suggested" : "No budget lines point here";
          return (
            <label key={ph.number} className={`phase-row${isOn ? " on" : ""}`}>
              <input type="checkbox" checked={isOn} onChange={() => toggle(ph.number)} disabled={isOn && cards > 0} />
              <span className="num">{ph.number}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ fontWeight: 600, textDecoration: isOn ? undefined : "line-through", color: isOn ? undefined : "var(--color-text-muted)" }}>
                  {ph.name}
                </span>
                <br />
                <span className="why">
                  {why}
                  {cards ? ` · ${cards} card${cards === 1 ? "" : "s"} (can't skip)` : ""}
                </span>
              </span>
              <span className="small muted">{isOn ? "On" : "Skipped"}</span>
            </label>
          );
        })}
        <div className="field" style={{ marginTop: 8, marginBottom: 0 }}>
          <label htmlFor="cur">Current phase</label>
          <select id="cur" value={current ?? ""} onChange={(e) => setCurrent(e.target.value ? Number(e.target.value) : null)}>
            <option value="">
              Automatic{p.computedCurrent ? ` (now ${p.computedCurrent} ${REHAB_PHASES[p.computedCurrent - 1].name})` : ""}
            </option>
            {REHAB_PHASES.filter((ph) => on.has(ph.number)).map((ph) => (
              <option key={ph.number} value={ph.number}>
                {ph.number} · {ph.name}
              </option>
            ))}
          </select>
          <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
            Automatic picks the earliest phase that&apos;s on and still has open cards. A phase you pick sticks until it&apos;s done.
          </p>
        </div>
        <button
          className="btn btn-dark"
          disabled={busy}
          onClick={() =>
            call(
              saveScopeAction(p.projectId, { scope_summary: scope, active: [...on], current_phase: current && on.has(current) ? current : null }),
              "Phases saved"
            )
          }
          style={{ alignSelf: "flex-start" }}
        >
          Save scope &amp; phases
        </button>
      </section>

      <section className="dsec">
        <div className="dsec-h">Permits &amp; inspections</div>
        <p className="small secondary">
          Only asked for electrical, plumbing, HVAC, structural or roofing lines. Nothing is added unless you say yes; a yes adds one
          permit or inspection card to that phase.
        </p>
        {!p.phasesSet && p.questions.length > 0 && <p className="small">Save phases first, then answer these.</p>}
        {p.questions.length === 0 && (
          <div className="card card-cream" style={{ padding: 12 }}>
            <p className="small">No electrical, plumbing, HVAC, structural or roofing lines in this budget, so no permit or inspection questions.</p>
          </div>
        )}
        {p.phasesSet &&
          p.questions.map((q) => {
            const ph = asked(q.phase);
            if (ph.status === "skipped") return null;
            return (
              <div key={q.phase} style={{ border: "1px solid var(--color-cream-alt)", borderRadius: 8, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                <b className="small">
                  {q.lines.join(" & ")} <span className="muted" style={{ fontWeight: 400 }}>· Phase {q.phase} {ph.name}</span>
                </b>
                {(["permit_needed", "inspection_needed"] as const).map((k) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span className="small">{k === "permit_needed" ? "Permit needed?" : "Inspection needed?"}</span>
                    <span className="yn">
                      {[true, false].map((v) => (
                        <button
                          key={String(v)}
                          type="button"
                          aria-pressed={ph[k] === v}
                          disabled={busy}
                          onClick={() =>
                            call(
                              setPermitFlagsAction(p.projectId, q.phase, {
                                permit_needed: k === "permit_needed" ? v : ph.permit_needed,
                                inspection_needed: k === "inspection_needed" ? v : ph.inspection_needed,
                              }),
                              v ? `${k === "permit_needed" ? "Permit" : "Inspection"} card added to Phase ${q.phase}` : "Saved"
                            )
                          }
                        >
                          {v ? "Yes" : "No"}
                        </button>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
      </section>

      <section className="dsec">
        <div className="dsec-h">Phase gates</div>
        <label className="switch">
          <input type="checkbox" checked={p.gates} disabled={busy} onChange={(e) => call(setGatesAction(p.projectId, e.target.checked), e.target.checked ? "Gates on" : "Gates off")} />
          <span className="switch-track" />
          {p.gates ? "On" : "Off"}
        </label>
        <p className="small secondary">
          {p.gates
            ? "A card can't move into In Progress (or later) until the previous active phase's work cards, and any inspection cards you added for it, are Done. Skipped phases are left out."
            : "Off: later-phase cards can start while earlier phases are still open. Card dependencies still show a warning."}{" "}
          Only you can change this; Rob can&apos;t.
        </p>
      </section>

      <section className="dsec">
        <div className="dsec-h">
          Phase template
          <Link href="/boards/templates">Edit account defaults ›</Link>
        </div>
        <p className="small secondary">
          Adds the default cards and checklists for the {p.phasesSet ? p.phases.filter((x) => x.status !== "skipped").length : on.size} phases
          that are on. Cards that already exist are skipped, so it&apos;s safe to run again. Edits on this project never change your account
          template or other projects.
        </p>
        <button
          className="btn btn-primary"
          style={{ alignSelf: "flex-start" }}
          disabled={busy || !p.phasesSet}
          onClick={async () => {
            setBusy(true);
            const r = await applyTemplateAction(p.projectId);
            setBusy(false);
            if (!r.ok) return show(r.error, true);
            show(`Added ${r.created} card${r.created === 1 ? "" : "s"}${r.skipped ? `, ${r.skipped} already there` : ""}`);
            router.refresh();
          }}
        >
          Apply template
        </button>
        {!p.phasesSet && <p className="small muted">Save phases first.</p>}
      </section>

      <section className="dsec">
        <div className="dsec-h">Status columns</div>
        {activeCols.map((c, i) => (
          <ColumnRow
            key={c.id}
            col={c}
            first={i === 0}
            last={i === activeCols.length - 1}
            busy={busy}
            onRename={(name) => call(renameColumnAction(p.projectId, c.id, name), "Renamed")}
            onShift={(d) => call(shiftColumnAction(p.projectId, c.id, d))}
            onArchive={() => call(archiveColumnAction(p.projectId, c.id), "Archived")}
          />
        ))}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await call(addColumnAction(p.projectId, newCol), "Column added")) setNewCol("");
          }}
          style={{ display: "flex", gap: 8 }}
        >
          <input value={newCol} onChange={(e) => setNewCol(e.target.value)} placeholder="New column name" aria-label="New column name" required />
          <button className="btn btn-ghost btn-sm" type="submit" disabled={busy}>
            Add
          </button>
        </form>
        {archived.length > 0 && (
          <div className="small secondary">
            Archived:{" "}
            {archived.map((c) => (
              <button key={c.id} className="btn btn-ghost btn-sm" style={{ margin: "4px 4px 0 0" }} onClick={() => call(restoreColumnAction(p.projectId, c.id), "Restored")}>
                Restore {c.name}
              </button>
            ))}
          </div>
        )}
      </section>
      {node}
    </div>
  );
}

function ColumnRow({
  col,
  first,
  last,
  busy,
  onRename,
  onShift,
  onArchive,
}: {
  col: BoardColumn & { cards: number };
  first: boolean;
  last: boolean;
  busy: boolean;
  onRename: (n: string) => void;
  onShift: (d: -1 | 1) => void;
  onArchive: () => void;
}) {
  const [name, setName] = useState(col.name);
  const locked = col.role === "done" || col.role === "in_progress" || col.role === "scope";
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center", borderBottom: "1px solid #f1eee5", paddingBottom: 6, flexWrap: "wrap" }}>
      <input value={name} onChange={(e) => setName(e.target.value)} aria-label={`Name of ${col.name}`} style={{ flex: "1 1 100%" }} />
      <span className="muted" style={{ fontSize: 12, marginRight: "auto" }}>
        {col.cards} card{col.cards === 1 ? "" : "s"}
      </span>
      {name.trim() && name !== col.name && (
        <button className="btn btn-dark btn-sm" disabled={busy} onClick={() => onRename(name)}>
          Save
        </button>
      )}
      <button className="btn btn-ghost btn-sm" disabled={busy || first} onClick={() => onShift(-1)} aria-label={`Move ${col.name} left`}>
        ←
      </button>
      <button className="btn btn-ghost btn-sm" disabled={busy || last} onClick={() => onShift(1)} aria-label={`Move ${col.name} right`}>
        →
      </button>
      <button
        className="btn btn-ghost btn-sm"
        disabled={busy || locked || col.cards > 0}
        title={locked ? "The board's rules use this column" : col.cards ? "Move its cards out first" : ""}
        onClick={onArchive}
      >
        Archive
      </button>
    </div>
  );
}
