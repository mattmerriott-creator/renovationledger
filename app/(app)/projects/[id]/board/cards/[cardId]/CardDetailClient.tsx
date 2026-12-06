"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { Board, getCardDetail } from "@/lib/board";
import { REHAB_PHASES } from "@/lib/phases";
import { money } from "@/lib/format";
import {
  updateCardAction,
  deleteCardAction,
  addNoteAction,
  addCardPhotosAction,
  addDependencyAction,
  removeDependencyAction,
  linkTransactionAction,
  unlinkTransactionAction,
  addChecklistItemAction,
  setChecklistDoneAction,
  deleteChecklistItemAction,
} from "@/lib/board-actions";
import { CardBadges, useMoveCard, shortDate } from "../../ui";

type Detail = ReturnType<typeof getCardDetail>;
type Line = { id: number; category: string; budgeted: number; taken_by: number | null };
type Candidate = { id: number; vendor: string; tx_date: string; category: string; amount: number };

function when(ts: string) {
  const d = new Date(ts.includes("T") ? ts : ts.replace(" ", "T") + "Z");
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function CardDetailClient({
  board,
  detail,
  lines,
  candidates,
}: {
  board: Board;
  detail: Detail;
  lines: Line[];
  candidates: Candidate[];
}) {
  const pid = board.project.id;
  const card = detail.card;
  const router = useRouter();
  const [, startTransition] = useTransition();
  const refresh = () => startTransition(() => router.refresh());
  const { move, sheets, toast } = useMoveCard(pid, board.columns);
  const [busy, setBusy] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const photoRef = useRef<HTMLDivElement>(null);

  const call = async (p: Promise<{ ok: boolean; error?: string }>, okMsg?: string) => {
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (!r.ok) {
      toast((r as { error: string }).error, true);
      return false;
    }
    if (okMsg) toast(okMsg);
    refresh();
    return true;
  };

  const phases = REHAB_PHASES.filter(
    (p) => !board.project.phases_set || board.phases.find((x) => x.number === p.number)?.status !== "skipped" || p.number === card.phase_id
  );
  const col = board.columns.find((c) => c.id === card.column_id);
  const others = board.cards.filter((c) => c.id !== card.id && !detail.depends_on.some((d) => d.id === c.id));
  const before = detail.photos.filter((p) => p.kind === "before");
  const after = detail.photos.filter((p) => p.kind === "after");

  const saveDetails = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => String(fd.get(k) ?? "");
    const bid = s("bid_amount").replace(/[$,]/g, "").trim();
    const data: Record<string, unknown> = {
      title: s("title"),
      kind: s("kind"),
      vendor_name: s("vendor_name"),
      bid_amount: bid === "" ? null : Number(bid),
      start_date: s("start_date"),
      due_date: s("due_date"),
      waiting_on: s("waiting_on"),
      notes: s("notes"),
      budget_item_id: s("budget_item_id") ? Number(s("budget_item_id")) : null,
      phase: s("phase") ? Number(s("phase")) : null,
    };
    if (bid !== "" && isNaN(data.bid_amount as number)) return toast("Bid must be a number.", true);
    await call(updateCardAction(pid, card.id, data), "Saved");
  };

  return (
    <>
      <div style={{ marginBottom: 12, display: "flex", flexDirection: "column", gap: 8 }}>
        <Link href={`/projects/${pid}/board`} className="small secondary" style={{ padding: "6px 0" }}>
          ‹ Board
        </Link>
        <h2 className="h3" style={{ fontSize: 24 }}>
          {card.title}
        </h2>
        <div className="bcard-tags" style={{ gap: 6 }}>
          <span className="tag tag-outline">{col?.name}</span>
          {card.phase_id ? <span className="tag" style={{ background: "#f4f8e2", color: "#3d4a0c" }}>Phase {card.phase_id} · {card.phase_name}</span> : <span className="tag tag-outline">No phase</span>}
          <span className="tag tag-outline" style={{ textTransform: "capitalize" }}>{card.kind}</span>
        </div>
        <CardBadges card={card} />
      </div>

      <div className="detail-grid">
        <div className="stack">
          <section className="dsec" aria-label="Move card">
            <div className="dsec-h">Move to</div>
            <div className="move-grid">
              {board.columns.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={c.id === card.column_id}
                  disabled={busy}
                  onClick={() => c.id !== card.column_id && move(card, c.id, null)}
                >
                  {c.name}
                </button>
              ))}
            </div>
            {board.project.phase_gates_enabled && <p className="muted" style={{ fontSize: 12 }}>Phase gates are on for this project.</p>}
          </section>

          <div className="grid-2" style={{ gap: 8 }}>
            <button className="btn btn-primary" onClick={() => photoRef.current?.scrollIntoView({ behavior: "smooth" })}>
              + Photo
            </button>
            <button className="btn btn-dark" onClick={() => noteRef.current?.focus()}>
              + Note
            </button>
          </div>

          <section className="dsec" aria-label="Budget">
            <div className="dsec-h">
              Budget line
              {card.budget_line && <Link href={`/projects/${pid}/budget`}>{card.budget_line.category} ›</Link>}
            </div>
            {card.budget_line ? (
              <>
                <div className="grid-3" style={{ gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700 }}>{money(card.budget_line.budgeted)}</div>
                    <div className="muted" style={{ fontSize: 12 }}>budgeted</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: card.over_line ? "var(--color-danger)" : undefined }}>{money(card.budget_line.spent)}</div>
                    <div className="muted" style={{ fontSize: 12 }}>spent</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700 }}>{card.bid_amount !== null ? money(card.bid_amount) : "—"}</div>
                    <div className="muted" style={{ fontSize: 12 }}>bid</div>
                  </div>
                </div>
                <p className="muted" style={{ fontSize: 12 }}>Live from the Budget and Transactions tabs. Read-only here.</p>
              </>
            ) : (
              <p className="small muted">Not linked to a budget line. Pick one under Details to see budgeted vs spent.</p>
            )}
          </section>

          <section className="dsec" aria-label="Details">
            <div className="dsec-h">Details</div>
            <form onSubmit={saveDetails}>
              <div className="field">
                <label htmlFor="cd-title">Title</label>
                <input id="cd-title" name="title" defaultValue={card.title} required />
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="cd-phase">Phase</label>
                  <select id="cd-phase" name="phase" defaultValue={card.phase_id ?? ""} required={board.project.phases_set}>
                    {!board.project.phases_set && <option value="">No phase</option>}
                    {phases.map((p) => (
                      <option key={p.number} value={p.number}>
                        {p.number} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cd-kind">Kind</label>
                  <select id="cd-kind" name="kind" defaultValue={card.kind}>
                    <option value="work">Work</option>
                    <option value="permit">Permit</option>
                    <option value="inspection">Inspection</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="cd-line">Budget line</label>
                <select id="cd-line" name="budget_item_id" defaultValue={card.budget_item_id ?? ""}>
                  <option value="">None (ad-hoc card)</option>
                  {lines.map((l) => (
                    <option key={l.id} value={l.id} disabled={!!l.taken_by && l.taken_by !== card.id}>
                      {l.category} · {money(l.budgeted)}
                      {l.taken_by && l.taken_by !== card.id ? " (has a card)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="cd-vendor">Vendor / crew</label>
                  <input id="cd-vendor" name="vendor_name" defaultValue={card.vendor_name} />
                </div>
                <div className="field">
                  <label htmlFor="cd-bid">Bid amount</label>
                  <input id="cd-bid" name="bid_amount" inputMode="decimal" defaultValue={card.bid_amount ?? ""} />
                </div>
                <div className="field">
                  <label htmlFor="cd-start">Start</label>
                  <input id="cd-start" name="start_date" type="date" defaultValue={card.start_date} />
                </div>
                <div className="field">
                  <label htmlFor="cd-due">Due</label>
                  <input id="cd-due" name="due_date" type="date" defaultValue={card.due_date} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="cd-wait">Waiting on</label>
                <input id="cd-wait" name="waiting_on" defaultValue={card.waiting_on} placeholder="e.g. electrical inspection" />
              </div>
              <div className="field">
                <label htmlFor="cd-notes">Card notes</label>
                <textarea id="cd-notes" name="notes" rows={3} defaultValue={card.notes} />
              </div>
              <button className="btn btn-dark btn-sm" disabled={busy} type="submit">
                Save details
              </button>
            </form>
          </section>
        </div>

        <div className="stack">
          <section className="dsec" aria-label="Checklist">
            <div className="dsec-h">
              Checklist · {detail.checklist.filter((c) => c.completed_at).length} of {detail.checklist.length}
            </div>
            {detail.checklist.map((it) => (
              <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <label className={`check-row${it.completed_at ? " done" : ""}`} style={{ flex: 1 }}>
                  <input
                    type="checkbox"
                    checked={!!it.completed_at}
                    onChange={(e) => call(setChecklistDoneAction(pid, card.id, it.id, e.target.checked))}
                  />
                  <span>{it.body}</span>
                </label>
                <button
                  type="button"
                  aria-label={`Remove “${it.body}”`}
                  onClick={() => call(deleteChecklistItemAction(pid, card.id, it.id))}
                  style={{ background: "none", border: 0, color: "var(--color-text-muted)", fontSize: 20, minWidth: 44, minHeight: 44, cursor: "pointer" }}
                >
                  ×
                </button>
              </div>
            ))}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const input = e.currentTarget.elements.namedItem("item") as HTMLInputElement;
                if (await call(addChecklistItemAction(pid, card.id, input.value))) input.value = "";
              }}
              style={{ display: "flex", gap: 8 }}
            >
              <input name="item" placeholder="Add an item" aria-label="New checklist item" required />
              <button className="btn btn-ghost btn-sm" type="submit" disabled={busy}>
                Add
              </button>
            </form>
          </section>

          <section className="dsec" aria-label="Dependencies">
            <div className="dsec-h">Can&apos;t start until</div>
            {detail.depends_on.length === 0 && <p className="small muted">No dependencies.</p>}
            {detail.depends_on.map((d) => (
              <div key={d.id} className="kv" style={{ alignItems: "center" }}>
                <span style={{ color: "var(--color-text-primary)" }}>
                  <Link href={`/projects/${pid}/board/cards/${d.id}`} style={{ fontWeight: 600 }}>
                    {d.title}
                  </Link>
                  <br />
                  <span className="muted" style={{ fontSize: 12 }}>
                    {d.phase_id ? `P${d.phase_id} · ` : ""}
                    {board.columns.find((c) => c.id === d.column_id)?.name}
                    {d.done ? " · done" : ""}
                  </span>
                </span>
                <button className="btn btn-ghost btn-sm" onClick={() => call(removeDependencyAction(pid, card.id, d.id))}>
                  Remove
                </button>
              </div>
            ))}
            {others.length > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = Number((e.currentTarget.elements.namedItem("dep") as HTMLSelectElement).value);
                  if (v) void call(addDependencyAction(pid, card.id, v), "Dependency added");
                }}
                style={{ display: "flex", gap: 8 }}
              >
                <select name="dep" aria-label="Add a card this one waits on" defaultValue="">
                  <option value="" disabled>
                    Add a card this waits on…
                  </option>
                  {others.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.phase_id ? `P${o.phase_id} · ` : ""}
                      {o.title}
                    </option>
                  ))}
                </select>
                <button className="btn btn-ghost btn-sm" type="submit" disabled={busy}>
                  Add
                </button>
              </form>
            )}
            {detail.blocks.length > 0 && (
              <p className="small secondary">Blocks: {detail.blocks.map((b) => b.title).join(", ")}</p>
            )}
          </section>

          <section className="dsec" aria-label="Photos" ref={photoRef as React.RefObject<HTMLElement>}>
            <div className="dsec-h">Photos</div>
            <span className="small" style={{ fontWeight: 600 }}>Before · {before.length}</span>
            <PhotoGrid pid={pid} photos={before} />
            <span className="small" style={{ fontWeight: 600 }}>After · {after.length}</span>
            <PhotoGrid pid={pid} photos={after} />
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                if (await call(addCardPhotosAction(pid, card.id, new FormData(form)), "Photo added")) form.reset();
              }}
              style={{ display: "flex", flexDirection: "column", gap: 8 }}
            >
              <div className="form-grid">
                <div className="field" style={{ marginBottom: 8 }}>
                  <label htmlFor="cd-photos">Add photos</label>
                  <input id="cd-photos" name="photos" type="file" accept="image/*" multiple required />
                </div>
                <div className="field" style={{ marginBottom: 8 }}>
                  <label htmlFor="cd-pkind">Before or after</label>
                  <select id="cd-pkind" name="kind" defaultValue={card.done ? "after" : "before"}>
                    <option value="before">Before</option>
                    <option value="after">After</option>
                  </select>
                </div>
              </div>
              <input name="caption" placeholder="Caption (optional)" aria-label="Caption" />
              <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
                Upload
              </button>
            </form>
          </section>

          <section className="dsec" aria-label="Invoices">
            <div className="dsec-h">
              Invoices
              <Link href={`/projects/${pid}/transactions`}>Log new ›</Link>
            </div>
            {detail.transactions.length === 0 && (
              <p className="small muted">{card.kind === "work" ? "None linked yet." : "Permit and inspection cards don't need one."}</p>
            )}
            {detail.transactions.map((t) => (
              <div key={t.id} className="kv" style={{ alignItems: "center" }}>
                <span style={{ color: "var(--color-text-primary)" }}>
                  <b>{t.vendor || "No vendor"}</b> · {money(t.amount)}
                  <br />
                  <span className="muted" style={{ fontSize: 12 }}>
                    {t.tx_date} · {t.category}
                  </span>
                </span>
                <button className="btn btn-ghost btn-sm" onClick={() => call(unlinkTransactionAction(pid, card.id, t.id))}>
                  Unlink
                </button>
              </div>
            ))}
            {candidates.length > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = Number((e.currentTarget.elements.namedItem("tx") as HTMLSelectElement).value);
                  if (v) void call(linkTransactionAction(pid, card.id, v), "Invoice linked");
                }}
                style={{ display: "flex", gap: 8 }}
              >
                <select name="tx" aria-label="Link an existing transaction" defaultValue="">
                  <option value="" disabled>
                    Link an existing transaction…
                  </option>
                  {candidates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.tx_date} · {t.vendor || "No vendor"} · {money(t.amount)} · {t.category}
                    </option>
                  ))}
                </select>
                <button className="btn btn-ghost btn-sm" type="submit" disabled={busy}>
                  Link
                </button>
              </form>
            )}
          </section>

          <section className="dsec" aria-label="Notes and activity">
            <div className="dsec-h">Notes &amp; activity</div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ta = noteRef.current!;
                if (await call(addNoteAction(pid, card.id, ta.value), "Note added")) ta.value = "";
              }}
              style={{ display: "flex", flexDirection: "column", gap: 8 }}
            >
              <textarea ref={noteRef} rows={2} placeholder="Add a note from the site" aria-label="New note" required />
              <button className="btn btn-dark btn-sm" type="submit" disabled={busy} style={{ alignSelf: "flex-start" }}>
                Add note
              </button>
            </form>
            {detail.activity.map((a) => (
              <div key={a.id} className="act">
                <span className={`dot ${a.type}`} />
                <div>
                  <div style={{ whiteSpace: "pre-wrap" }}>{a.type === "note" ? `“${a.body}”` : a.body}</div>
                  <div className="who">
                    {a.actor === "agent" ? `${a.actor_label} (API)` : a.actor_label} · {when(a.created_at)}
                  </div>
                </div>
              </div>
            ))}
          </section>

          <button
            className="btn btn-danger-ghost btn-sm"
            style={{ alignSelf: "flex-start" }}
            onClick={async () => {
              if (!confirm(`Delete “${card.title}”? Its budget line, invoices and photos stay; only the card goes.`)) return;
              const r = await deleteCardAction(pid, card.id);
              if (r.ok) router.push(`/projects/${pid}/board`);
              else toast(r.error, true);
            }}
          >
            Delete card
          </button>
          <p className="muted" style={{ fontSize: 12 }}>
            {card.due_date ? `Due ${shortDate(card.due_date)}. ` : ""}Created {when(card.created_at)}.
          </p>
        </div>
      </div>
      {sheets}
    </>
  );
}

function PhotoGrid({ pid, photos }: { pid: number; photos: { id: number; filename: string; caption: string; original_name: string }[] }) {
  if (!photos.length) return <p className="small muted">None yet.</p>;
  return (
    <div className="photo-grid">
      {photos.map((p) => (
        <a key={p.id} href={`/api/files/${pid}/${p.filename}`} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/files/${pid}/${p.filename}`} alt={p.caption || p.original_name || "Card photo"} loading="lazy" />
        </a>
      ))}
    </div>
  );
}
