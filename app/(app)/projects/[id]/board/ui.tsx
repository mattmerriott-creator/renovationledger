"use client";

// Shared pieces of the board screens: header metrics and phase bar, the
// compact card, bottom sheets, toasts, and the move flow (blocked-card
// warning → move → invoice prompt on Done).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import type { Board, CardView } from "@/lib/board";
import { money } from "@/lib/format";
import {
  moveCardAction,
  invoiceCandidatesAction,
  linkTransactionAction,
  dismissInvoiceAction,
} from "@/lib/board-actions";

export function shortDate(d: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
  return new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// ---------- Toasts and sheets ----------

export function useToast() {
  const [toast, setToast] = useState<{ msg: string; err: boolean } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.err ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);
  const show = useCallback((msg: string, err = false) => setToast({ msg, err }), []);
  const node = toast ? (
    <div className={`toast${toast.err ? " err" : ""}`} role={toast.err ? "alert" : "status"}>
      {toast.msg}
    </div>
  ) : null;
  return { show, node };
}

export function Sheet({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

// ---------- Header ----------

export function PhaseBar({ bar, current }: { bar: Board["phase_bar"]; current: Board["current_phase"] }) {
  const [hideSkipped, setHideSkipped] = useState(false);
  const skipped = bar.filter((p) => p.state === "skipped").length;
  const shown = hideSkipped ? bar.filter((p) => p.state !== "skipped") : bar;
  const next = bar.find((p) => current && p.number > current.number && p.state !== "skipped");
  return (
    <div className="phase-bar">
      <div className="phase-bar-head">
        <span>
          Phases{skipped ? ` · ${skipped} skipped` : ""}
        </span>
        {skipped > 0 && (
          <button type="button" onClick={() => setHideSkipped((v) => !v)}>
            {hideSkipped ? "Show skipped" : "Hide skipped"}
          </button>
        )}
      </div>
      <div className="phase-segs">
        {shown.map((p) => (
          <span key={p.number} className={`phase-seg ${p.state}`} title={`Phase ${p.number} ${p.name} · ${p.state}`}>
            {p.number}
            <span className="nm">{p.name}</span>
          </span>
        ))}
      </div>
      <div style={{ fontSize: 12, color: "#c9ccc2" }}>
        {current ? (
          <>
            <b style={{ color: "var(--color-accent)" }}>Now: {current.number} {current.name}</b>
            {next ? ` · Next: ${next.number} ${next.name}` : ""}
          </>
        ) : (
          "No phase yet"
        )}
      </div>
    </div>
  );
}

export function BoardHeader({ board, settingsHref }: { board: Board; settingsHref: string }) {
  const m = board.metrics;
  const d = m.days;
  const pc = m.percent_complete;
  return (
    <section className="board-hero" aria-label="Project status">
      <div className="board-hero-top">
        <div>
          <div className="overline">{board.current_phase ? board.current_phase.label : "Board"}</div>
          <h2>{board.project.name}</h2>
        </div>
        <div className="board-days">
          {d.elapsed !== null ? (
            <>
              <b>Day {d.elapsed}</b>
              {d.target !== null ? ` of ${d.target}` : ""}
              <br />
              {d.remaining !== null ? (d.remaining >= 0 ? `${d.remaining} days left` : `${-d.remaining} days past target`) : "No target finish date"}
            </>
          ) : (
            <Link href={`/projects/${board.project.id}`} style={{ color: "var(--color-accent)" }}>
              Set start &amp; target dates
            </Link>
          )}
          <div>
            <Link href={settingsHref} style={{ color: "var(--color-accent)", fontWeight: 600, display: "inline-block", padding: "8px 0 0" }}>
              Scope &amp; phases ›
            </Link>
          </div>
        </div>
      </div>
      {board.project.phases_set && <PhaseBar bar={board.phase_bar} current={board.current_phase} />}
      {(m.flags.over_budget || m.flags.contingency_in_use || m.flags.finish_at_risk) && (
        <div className="board-flags">
          {m.flags.over_budget && <span className="flag flag-bad">Over budget</span>}
          {m.flags.contingency_in_use && !m.flags.over_budget && <span className="flag flag-warn">Contingency in use</span>}
          {m.overdue_count > 0 && (
            <span className="flag flag-bad">
              {m.overdue_count} overdue card{m.overdue_count === 1 ? "" : "s"}
            </span>
          )}
          {m.flags.finish_at_risk && <span className="flag flag-bad">Finish date at risk</span>}
        </div>
      )}
      <div className="metric-grid">
        <div className="metric">
          <span className="lbl">Complete</span>
          <span className="val">
            {pc.budget_weighted !== null ? `${Math.round(pc.budget_weighted)}%` : "—"} <small>budget</small>
          </span>
          <span className="sub">
            {pc.cards !== null ? `${Math.round(pc.cards)}% cards (${pc.done_cards} of ${pc.total_cards} Done)` : "No cards yet"}
          </span>
        </div>
        <div className={`metric${m.flags.over_budget ? " bad" : ""}`}>
          <span className="lbl">Spent / budget</span>
          <span className="val">{money(m.spent)}</span>
          <span className="sub">
            of {money(m.budget_total)} · {money(m.remaining)} left
          </span>
        </div>
        <div className={`metric${m.flags.contingency_in_use ? " warn" : ""}`} style={{ gridColumn: "span 2" }}>
          <span className="lbl">
            Contingency · {money(m.contingency.budget)}
            {m.contingency.source === "default_10pct" ? " (10% of budget, no Contingency line)" : ""}
          </span>
          <span className="val">
            {money(m.contingency.used)} <small>used · {money(m.contingency.left)} left</small>
          </span>
          <div className="cont-bar">
            <div style={{ width: `${m.contingency.budget > 0 ? Math.min(100, (m.contingency.used / m.contingency.budget) * 100) : 0}%` }} />
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- Card tile ----------

export function CardBadges({ card }: { card: CardView }) {
  const b: React.ReactNode[] = [];
  if (card.overdue) b.push(<span key="o" className="bdg bdg-over">Overdue</span>);
  if (card.blocked_by.length)
    b.push(
      <span key="b" className="bdg bdg-block">
        Blocked by {card.blocked_by.map((x) => x.title).join(", ")}
      </span>
    );
  if (card.waiting_on && !card.done) b.push(<span key="w" className="bdg bdg-wait">Waiting: {card.waiting_on}</span>);
  if (card.over_line) b.push(<span key="l" className="bdg bdg-over">Over line</span>);
  if (card.invoice_not_logged) b.push(<span key="i" className="bdg bdg-inv">Invoice not logged</span>);
  return b.length ? <div className="badges">{b}</div> : null;
}

export function CardTile({ card, projectId, overlay }: { card: CardView; projectId: number; overlay?: boolean }) {
  const line = card.budget_line;
  const dates = card.done
    ? card.completed_at
      ? `Done ${shortDate(card.completed_at.slice(0, 10))}`
      : "Done"
    : card.start_date && card.due_date
      ? `${shortDate(card.start_date)} → ${shortDate(card.due_date)}`
      : card.due_date
        ? `Due ${shortDate(card.due_date)}`
        : "";
  return (
    <div className={`bcard${card.overdue ? " overdue" : ""}${overlay ? " overlay" : ""}`}>
      <div className="bcard-tags">
        {card.phase_id ? <span className="ptag">P{card.phase_id} {card.phase_name}</span> : <span className="ptag">No phase</span>}
        {card.kind !== "work" && <span className="ktag">{card.kind}</span>}
      </div>
      <Link href={`/projects/${projectId}/board/cards/${card.id}`} className="bcard-title" draggable={false}>
        {card.title}
      </Link>
      {(card.vendor_name || card.bid_amount !== null) && (
        <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
          {card.bid_amount !== null ? `Bid ${money(card.bid_amount)}` : ""}
          {card.bid_amount !== null && card.vendor_name ? " · " : ""}
          {card.vendor_name}
        </span>
      )}
      <div className="bcard-meta">
        <span>
          {line
            ? `${money(line.spent)} of ${money(line.budgeted)}`
            : card.kind === "work"
              ? "Not on budget"
              : "No invoice needed"}
          {card.checklist_total ? ` · ☑ ${card.checklist_done}/${card.checklist_total}` : ""}
        </span>
        {dates && <span className="due">{dates}</span>}
      </div>
      <CardBadges card={card} />
    </div>
  );
}

// ---------- Move flow ----------

type Pending = { card: CardView; columnId: number; columnName: string; position: number | null };

// Moves a card, warning first when it's blocked and starting work, and
// offering the invoice sheet when a work card lands in Done.
export function useMoveCard(projectId: number, columns: Board["columns"], onDone?: () => void) {
  const router = useRouter();
  const toast = useToast();
  const [, startTransition] = useTransition();
  const [confirm, setConfirm] = useState<Pending | null>(null);
  const [invoiceFor, setInvoiceFor] = useState<CardView | null>(null);

  const startedIdx = Math.max(0, columns.findIndex((c) => c.role === "in_progress"));
  const rank = (id: number) => columns.findIndex((c) => c.id === id);

  const doMove = useCallback(
    async (p: Pending, revert?: () => void) => {
      const r = await moveCardAction(projectId, p.card.id, p.columnId, p.position);
      if (!r.ok) {
        revert?.();
        toast.show(r.error, true);
        return;
      }
      startTransition(() => router.refresh());
      if (r.invoicePrompt) setInvoiceFor(p.card);
      else if (p.card.column_id !== p.columnId) toast.show(`Moved to ${p.columnName}`);
      onDone?.();
    },
    [projectId, router, toast, onDone]
  );

  // Returns false when the move is waiting on the blocked-card confirmation.
  const move = useCallback(
    (card: CardView, columnId: number, position: number | null, revert?: () => void) => {
      const col = columns.find((c) => c.id === columnId);
      const p: Pending = { card, columnId, columnName: col?.name ?? "", position };
      const starting = rank(columnId) >= startedIdx && rank(card.column_id) < startedIdx;
      if (starting && card.blocked_by.length) {
        revert?.();
        setConfirm(p);
        return false;
      }
      void doMove(p, revert);
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns, startedIdx, doMove]
  );

  const sheets = (
    <>
      {confirm && (
        <Sheet title="This card is blocked" onClose={() => setConfirm(null)}>
          <p className="small">
            “{confirm.card.title}” is waiting on {confirm.card.blocked_by.map((b) => `“${b.title}”`).join(", ")}, which{" "}
            {confirm.card.blocked_by.length === 1 ? "isn't" : "aren't"} Done yet. Move it to {confirm.columnName} anyway?
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              className="btn btn-dark"
              onClick={() => {
                const p = confirm;
                setConfirm(null);
                void doMove(p);
              }}
            >
              Move anyway
            </button>
            <button className="btn btn-ghost" onClick={() => setConfirm(null)}>
              Cancel
            </button>
          </div>
        </Sheet>
      )}
      {invoiceFor && <InvoiceSheet projectId={projectId} card={invoiceFor} onClose={() => setInvoiceFor(null)} toast={toast.show} />}
      {toast.node}
    </>
  );
  return { move, sheets, toast: toast.show };
}

// ---------- Invoice prompt ----------

type Candidate = { id: number; vendor: string; tx_date: string; description: string; category: string; amount: number };

export function InvoiceSheet({
  projectId,
  card,
  onClose,
  toast,
}: {
  projectId: number;
  card: CardView;
  onClose: () => void;
  toast: (m: string, err?: boolean) => void;
}) {
  const router = useRouter();
  const [list, setList] = useState<Candidate[] | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    invoiceCandidatesAction(projectId, card.id).then((r) => {
      if (r.ok) {
        setList(r.transactions);
        setSel(r.transactions[0]?.id ?? null);
      } else setList([]);
    });
  }, [projectId, card.id]);

  const skip = async () => {
    await dismissInvoiceAction(projectId, card.id);
    onClose();
    router.refresh();
  };

  const line = card.budget_line;
  return (
    <Sheet title={`Log the invoice for ${card.title}?`} onClose={skip}>
      <p className="small secondary">
        Moved to Done.{" "}
        {line ? `Budget line ${line.category}: ${money(line.budgeted)} budgeted, ${money(line.spent)} spent. ` : ""}
        Linking the invoice keeps the budget accurate.
      </p>
      {list === null ? (
        <p className="small muted">Loading transactions…</p>
      ) : list.length ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }} role="radiogroup" aria-label="Unlinked transactions">
          <span className="small" style={{ fontWeight: 600 }}>
            Unlinked transactions{line ? `, ${line.category} first` : ""}
          </span>
          {list.map((t) => (
            <label key={t.id} className={`pick-row${sel === t.id ? " on" : ""}`}>
              <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <input type="radio" name="tx" checked={sel === t.id} onChange={() => setSel(t.id)} />
                <span>
                  <b>{t.vendor || "No vendor"}</b>
                  <br />
                  <span className="muted" style={{ fontSize: 12 }}>
                    {t.tx_date} · {t.category}
                    {t.description ? ` · ${t.description}` : ""}
                  </span>
                </span>
              </span>
              <b>{money(t.amount)}</b>
            </label>
          ))}
        </div>
      ) : (
        <p className="small muted">No unlinked transactions on this project yet.</p>
      )}
      {list && list.length > 0 && (
        <button
          className="btn btn-primary"
          disabled={!sel || busy}
          onClick={async () => {
            if (!sel) return;
            setBusy(true);
            const r = await linkTransactionAction(projectId, card.id, sel);
            setBusy(false);
            if (!r.ok) return toast(r.error, true);
            toast("Invoice linked");
            onClose();
            router.refresh();
          }}
        >
          Link selected transaction
        </button>
      )}
      <Link className="btn btn-outline" href={`/projects/${projectId}/transactions`}>
        Log a new invoice (Transactions)
      </Link>
      <button className="btn btn-ghost" onClick={skip}>
        Skip for now
      </button>
      <p className="muted" style={{ fontSize: 12 }}>
        Skipping keeps an “Invoice not logged” badge on the card until a transaction is linked.
      </p>
    </Sheet>
  );
}
