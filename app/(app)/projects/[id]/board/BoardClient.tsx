"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Board, CardView } from "@/lib/board";
import { REHAB_PHASES } from "@/lib/phases";
import { money } from "@/lib/format";
import { createCardAction, seedFromBudgetAction } from "@/lib/board-actions";
import { BoardHeader, CardTile, Sheet, useMoveCard } from "./ui";

export type SeedLine = {
  budget_item_id: number;
  title: string;
  category: string;
  budgeted: number;
  spent: number;
  suggested_phase: number | null;
  existing_card_id: number | null;
  recommended: boolean;
};

type Order = Record<number, number[]>;

const cardKey = (id: number) => `k-${id}`;
const containerKey = (colId: number) => `c-${colId}`;

function orderFromBoard(board: Board): Order {
  const o: Order = {};
  for (const c of board.columns) o[c.id] = [...c.card_ids];
  return o;
}

export default function BoardClient({ board, seedLines }: { board: Board; seedLines: SeedLine[] }) {
  const pid = board.project.id;
  const router = useRouter();
  const [order, setOrder] = useState<Order>(() => orderFromBoard(board));
  const [grouped, setGrouped] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { move, sheets, toast } = useMoveCard(pid, board.columns);

  useEffect(() => setOrder(orderFromBoard(board)), [board]);
  useEffect(() => {
    setGrouped(localStorage.getItem(`board-group-${pid}`) === "1");
  }, [pid]);
  const toggleGrouped = () => {
    setGrouped((g) => {
      localStorage.setItem(`board-group-${pid}`, g ? "0" : "1");
      return !g;
    });
  };

  const cards = useMemo(() => new Map(board.cards.map((c) => [c.id, c])), [board.cards]);
  const columns = board.columns;
  const colOf = (cardId: number) => Number(Object.keys(order).find((k) => order[Number(k)].includes(cardId)));

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Lanes: phases that have cards (skipped phases can't hold cards), plus
  // "No phase" if anything is untagged.
  const lanes = useMemo(() => {
    const nums = [...new Set(board.cards.map((c) => c.phase_id))];
    return nums.sort((a, b) => (a ?? 99) - (b ?? 99)) as (number | null)[];
  }, [board.cards]);

  const onDragStart = (e: DragStartEvent) => setActiveId(Number(String(e.active.id).slice(2)));

  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;
    const cardId = Number(String(active.id).slice(2));
    const card = cards.get(cardId);
    if (!card) return;
    const fromCol = colOf(cardId);
    const overId = String(over.id);
    let toCol: number;
    let idx: number;
    if (overId.startsWith("k-")) {
      const overCard = Number(overId.slice(2));
      if (overCard === cardId) return;
      toCol = colOf(overCard);
      idx = order[toCol].indexOf(overCard);
    } else {
      const m = overId.match(/^c-(\d+)(?:-p(\d+|null))?$/);
      if (!m) return;
      toCol = Number(m[1]);
      const lanePhase = m[2] === undefined ? undefined : m[2] === "null" ? null : Number(m[2]);
      const list = order[toCol].filter((id) => id !== cardId);
      if (lanePhase === undefined) idx = list.length;
      else {
        // Drop on a lane cell: after the last card of that phase in the column.
        let last = -1;
        list.forEach((id, i) => {
          if ((cards.get(id)?.phase_id ?? null) === lanePhase) last = i;
        });
        idx = last === -1 ? list.length : last + 1;
      }
    }
    const prev = order;
    const next: Order = { ...order, [fromCol]: order[fromCol].filter((id) => id !== cardId) };
    const target = [...(toCol === fromCol ? next[fromCol] : order[toCol])];
    target.splice(Math.min(idx, target.length), 0, cardId);
    next[toCol] = target;
    if (toCol === fromCol && target.join() === prev[fromCol].join()) return;
    setOrder(next);
    move({ ...card, column_id: fromCol }, toCol, Math.min(idx, target.length - 1), () => setOrder(prev));
  };

  const jumpTo = (colId: number) => {
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-col="${colId}"]`);
    if (el && scrollRef.current) scrollRef.current.scrollTo({ left: el.offsetLeft - scrollRef.current.offsetLeft, behavior: "smooth" });
  };

  const showSeedOffer = !board.seed.cards_exist && board.seed.unlinked_line_count > 0;
  const activeCard = activeId ? cards.get(activeId) : undefined;
  const colWidth = "var(--board-col-w, 272px)";

  return (
    <>
      <BoardHeader board={board} settingsHref={`/projects/${pid}/board/settings`} />

      {!board.project.phases_set && (
        <div className="card card-cream" style={{ padding: "12px 16px", marginBottom: 12 }}>
          <p className="small">
            <strong>Set which phases apply to this job.</strong> Phases come from the budget scope; you can skip the ones this job
            doesn&apos;t need and answer permit/inspection questions.{" "}
            <Link href={`/projects/${pid}/board/settings`} style={{ textDecoration: "underline" }}>
              Review scope &amp; phases
            </Link>
          </p>
        </div>
      )}

      {showSeedOffer && (
        <div className="card" style={{ padding: 16, marginBottom: 12, borderStyle: "dashed", borderColor: "#8fa82a", borderWidth: 1.5 }}>
          <p style={{ fontWeight: 600 }}>
            This project has {board.seed.unlinked_line_count} budget line{board.seed.unlinked_line_count === 1 ? "" : "s"} and no cards yet.
          </p>
          <p className="small secondary" style={{ margin: "4px 0 10px" }}>
            Create one card per line in Scope &amp; Bid, linked to the line and tagged with a suggested phase you can change. Lines that
            already have a card are skipped, so it never duplicates.
          </p>
          <button className="btn btn-primary btn-sm" onClick={() => setSeeding(true)}>
            Review &amp; create cards
          </button>
        </div>
      )}

      <div className="col-jump" aria-label="Jump to column">
        {columns.map((c) => (
          <button key={c.id} type="button" onClick={() => jumpTo(c.id)}>
            {c.name} <span>{order[c.id]?.length ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="board-toolbar">
        <div className="left">
          <label className="switch">
            <input type="checkbox" checked={grouped} onChange={toggleGrouped} />
            <span className="switch-track" />
            Group by phase
          </label>
        </div>
        <div className="right">
          {board.seed.cards_exist && board.seed.unlinked_line_count > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={() => setSeeding(true)}>
              Cards from budget ({board.seed.unlinked_line_count})
            </button>
          )}
          <button className="btn btn-dark btn-sm" onClick={() => setAdding(true)}>
            + Add card
          </button>
        </div>
      </div>

      <DndContext id={`board-dnd-${pid}`} sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
        {!grouped ? (
          <div className="board-scroll" ref={scrollRef}>
            {columns.map((c) => (
              <div className="board-col" key={c.id} data-col={c.id}>
                <div className="board-col-head">
                  {c.name} <span>{order[c.id]?.length ?? 0}</span>
                </div>
                <Container id={containerKey(c.id)} ids={order[c.id] ?? []} cards={cards} projectId={pid} />
              </div>
            ))}
          </div>
        ) : (
          <div
            className="board-scroll"
            ref={scrollRef}
            style={{ display: "grid", gridTemplateColumns: `repeat(${columns.length}, ${colWidth})`, alignItems: "start", columnGap: 10, rowGap: 6 }}
          >
            {columns.map((c) => (
              <div key={c.id} data-col={c.id} className="board-col-head" style={{ scrollSnapAlign: "start" }}>
                {c.name} <span>{order[c.id]?.length ?? 0}</span>
              </div>
            ))}
            {lanes.length === 0 && (
              <p className="small muted" style={{ gridColumn: "1 / -1" }}>
                No cards yet.
              </p>
            )}
            {lanes.map((ph) => {
              const n = board.cards.filter((x) => x.phase_id === ph).length;
              const isCurrent = ph !== null && board.current_phase?.number === ph;
              return [
                <div key={`h-${ph}`} className={`lane-head${isCurrent ? " current" : ""}`} style={{ gridColumn: "1 / -1", position: "sticky", left: 0, marginTop: 8 }}>
                  {ph ? `Phase ${ph} · ${REHAB_PHASES[ph - 1].name}` : "No phase"}
                  <span>
                    {n} card{n === 1 ? "" : "s"}
                    {isCurrent ? " · current" : ""}
                  </span>
                </div>,
                ...columns.map((c) => (
                  <div key={`${ph}-${c.id}`} className="board-col" style={{ padding: 6 }}>
                    <Container
                      id={`c-${c.id}-p${ph === null ? "null" : ph}`}
                      ids={(order[c.id] ?? []).filter((id) => (cards.get(id)?.phase_id ?? null) === ph)}
                      cards={cards}
                      projectId={pid}
                    />
                  </div>
                )),
              ];
            })}
          </div>
        )}
        <DragOverlay>{activeCard ? <CardTile card={activeCard} projectId={pid} overlay /> : null}</DragOverlay>
      </DndContext>

      <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
        Drag cards between columns or reorder them. On a phone, press and hold a card to drag it, or open it and use Move.
      </p>

      {adding && <AddCardSheet board={board} onClose={() => setAdding(false)} toast={toast} />}
      {seeding && (
        <SeedSheet
          board={board}
          lines={seedLines}
          onClose={() => setSeeding(false)}
          onDone={(msg) => {
            setSeeding(false);
            toast(msg);
            router.refresh();
          }}
          toast={toast}
        />
      )}
      {sheets}
    </>
  );
}

function Container({ id, ids, cards, projectId }: { id: string; ids: number[]; cards: Map<number, CardView>; projectId: number }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <SortableContext id={id} items={ids.map(cardKey)} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} className={`board-col-body${isOver ? " drop-over" : ""}`}>
        {ids.map((cid) => {
          const c = cards.get(cid);
          return c ? <SortableCard key={cid} card={c} projectId={projectId} /> : null;
        })}
      </div>
    </SortableContext>
  );
}

function SortableCard({ card, projectId }: { card: CardView; projectId: number }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: cardKey(card.id) });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-roledescription="Draggable card"
    >
      <div style={{ opacity: isDragging ? 0.35 : 1 }}>
        <CardTile card={card} projectId={projectId} />
      </div>
    </div>
  );
}

function phaseOptions(board: Board) {
  return REHAB_PHASES.filter((p) => !board.project.phases_set || board.phases.find((x) => x.number === p.number)?.status !== "skipped");
}

function AddCardSheet({ board, onClose, toast }: { board: Board; onClose: () => void; toast: (m: string, e?: boolean) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const phases = phaseOptions(board);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const data: Record<string, unknown> = {
      title: String(fd.get("title") ?? ""),
      column_id: Number(fd.get("column_id")),
      kind: String(fd.get("kind") ?? "work"),
    };
    const ph = String(fd.get("phase") ?? "");
    if (ph) data.phase = Number(ph);
    const due = String(fd.get("due_date") ?? "");
    if (due) data.due_date = due;
    setBusy(true);
    const r = await createCardAction(board.project.id, data);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    toast("Card added");
    onClose();
    router.refresh();
  };
  return (
    <Sheet title="Add a card" onClose={onClose}>
      {err && <div className="form-error">{err}</div>}
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="ac-title">Title</label>
          <input id="ac-title" name="title" required placeholder="e.g. Exterior paint" autoFocus />
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="ac-phase">Phase{board.project.phases_set ? "" : " (optional)"}</label>
            <select id="ac-phase" name="phase" required={board.project.phases_set} defaultValue={board.current_phase?.number ?? ""}>
              {!board.project.phases_set && <option value="">No phase</option>}
              {phases.map((p) => (
                <option key={p.number} value={p.number}>
                  {p.number} · {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ac-col">Column</label>
            <select id="ac-col" name="column_id" defaultValue={board.columns[0]?.id}>
              {board.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ac-kind">Kind</label>
            <select id="ac-kind" name="kind" defaultValue="work">
              <option value="work">Work</option>
              <option value="permit">Permit</option>
              <option value="inspection">Inspection</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="ac-due">Due (optional)</label>
            <input id="ac-due" name="due_date" type="date" />
          </div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
          To link a budget line, use “Cards from budget” or open the card after adding it.
        </p>
        <button className="btn btn-primary" disabled={busy} type="submit">
          Add card
        </button>
      </form>
    </Sheet>
  );
}

function SeedSheet({
  board,
  lines,
  onClose,
  onDone,
  toast,
}: {
  board: Board;
  lines: SeedLine[];
  onClose: () => void;
  onDone: (msg: string) => void;
  toast: (m: string, e?: boolean) => void;
}) {
  const open = lines.filter((l) => !l.existing_card_id);
  const [picks, setPicks] = useState<Record<number, { on: boolean; phase: number | null }>>(() =>
    Object.fromEntries(open.map((l) => [l.budget_item_id, { on: l.recommended, phase: l.suggested_phase }]))
  );
  const [busy, setBusy] = useState(false);
  const phases = phaseOptions(board);
  const chosen = open.filter((l) => picks[l.budget_item_id]?.on);
  const missingPhase = board.project.phases_set && chosen.some((l) => !picks[l.budget_item_id].phase);

  const submit = async () => {
    setBusy(true);
    const r = await seedFromBudgetAction(
      board.project.id,
      chosen.map((l) => ({ budget_item_id: l.budget_item_id, phase: picks[l.budget_item_id].phase }))
    );
    setBusy(false);
    if (!r.ok) return toast(r.error, true);
    onDone(`Created ${r.created} card${r.created === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} already had one)` : ""}`);
  };

  return (
    <Sheet title="Create cards from budget lines" onClose={onClose}>
      <p className="small secondary">
        One card per line, in {board.columns[0]?.name ?? "the first column"}, linked to the line. Check the suggested phase for each.
        Lines with no budget yet start unchecked.
      </p>
      {!board.project.phases_set && (
        <p className="small">
          <Link href={`/projects/${board.project.id}/board/settings`} style={{ textDecoration: "underline" }}>
            Set the job&apos;s phases first
          </Link>{" "}
          to skip ones this job doesn&apos;t need.
        </p>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {open.map((l) => {
          const p = picks[l.budget_item_id];
          return (
            <div key={l.budget_item_id} className={`pick-row${p.on ? " on" : ""}`} style={{ cursor: "default" }}>
              <label style={{ display: "flex", gap: 10, alignItems: "center", margin: 0, fontWeight: 400, cursor: "pointer", flex: 1, minWidth: 0 }}>
                <input
                  type="checkbox"
                  checked={p.on}
                  onChange={(e) => setPicks({ ...picks, [l.budget_item_id]: { ...p, on: e.target.checked } })}
                  style={{ width: 20, height: 20 }}
                />
                <span style={{ minWidth: 0 }}>
                  <b>{l.title}</b>
                  <br />
                  <span className="muted" style={{ fontSize: 12 }}>
                    {money(l.budgeted)} budgeted
                  </span>
                </span>
              </label>
              <select
                aria-label={`Phase for ${l.title}`}
                value={p.phase ?? ""}
                onChange={(e) =>
                  setPicks({ ...picks, [l.budget_item_id]: { ...p, phase: e.target.value ? Number(e.target.value) : null } })
                }
                style={{ width: 150, padding: "8px 10px", fontSize: 13 }}
              >
                <option value="">{board.project.phases_set ? "Pick phase" : "No phase"}</option>
                {phases.map((ph) => (
                  <option key={ph.number} value={ph.number}>
                    {ph.number} · {ph.name}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
        {lines.filter((l) => l.existing_card_id).length > 0 && (
          <p className="muted" style={{ fontSize: 12 }}>
            {lines.filter((l) => l.existing_card_id).length} line(s) already have a card and are left alone.
          </p>
        )}
      </div>
      {missingPhase && <div className="form-error">Pick a phase for every checked line.</div>}
      <button className="btn btn-primary" disabled={busy || !chosen.length || missingPhase} onClick={submit}>
        Create {chosen.length} card{chosen.length === 1 ? "" : "s"}
      </button>
      <button className="btn btn-ghost" onClick={onClose}>
        Not now
      </button>
    </Sheet>
  );
}
