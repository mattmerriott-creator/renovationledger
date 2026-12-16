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
import type { LeadView, Pipeline } from "@/lib/crm";
import { CRM_STAGES, type CrmStage } from "@/lib/crm-stages";
import { money } from "@/lib/format";
import { createLeadAction, moveLeadAction } from "@/lib/crm-actions";
import { Sheet, useToast } from "../projects/[id]/board/ui";
import LeadFields, { leadFormData } from "./LeadForm";
import StartRehabSheet from "./StartRehabSheet";

type Order = Record<CrmStage, number[]>;

const leadKey = (id: number) => `l-${id}`;
const stageKey = (s: CrmStage) => `s-${s}`;

function orderFrom(p: Pipeline): Order {
  return Object.fromEntries(p.stages.map((s) => [s.key, [...s.lead_ids]])) as Order;
}

function matches(l: LeadView, q: string) {
  if (!q) return true;
  const t = q.toLowerCase();
  return [l.address, l.city, l.zip, l.contact_name, l.contact_phone, l.notes].some((v) => v.toLowerCase().includes(t));
}

export default function CrmBoard({ pipeline }: { pipeline: Pipeline }) {
  const router = useRouter();
  const [order, setOrder] = useState<Order>(() => orderFrom(pipeline));
  const [activeId, setActiveId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [closing, setClosing] = useState<LeadView | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  useEffect(() => setOrder(orderFrom(pipeline)), [pipeline]);

  const leads = useMemo(() => new Map(pipeline.leads.map((l) => [l.id, l])), [pipeline.leads]);
  const stageOf = (id: number) => (Object.keys(order) as CrmStage[]).find((k) => order[k].includes(id))!;
  const visible = (ids: number[]) => ids.filter((id) => matches(leads.get(id)!, q));

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const onDragStart = (e: DragStartEvent) => setActiveId(Number(String(e.active.id).slice(2)));

  const onDragEnd = async (e: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;
    const id = Number(String(active.id).slice(2));
    const from = stageOf(id);
    const overId = String(over.id);
    let to: CrmStage;
    let idx: number;
    if (overId.startsWith("l-")) {
      const overLead = Number(overId.slice(2));
      if (overLead === id) return;
      to = stageOf(overLead);
      idx = order[to].indexOf(overLead);
    } else {
      to = overId.slice(2) as CrmStage;
      idx = order[to].filter((x) => x !== id).length;
    }
    const prev = order;
    const next: Order = { ...order, [from]: order[from].filter((x) => x !== id) };
    const target = [...(to === from ? next[from] : order[to])];
    const at = Math.min(idx, target.length);
    target.splice(at, 0, id);
    next[to] = target;
    if (to === from && target.join() === prev[from].join()) return;
    setOrder(next);
    const r = await moveLeadAction(id, to, at);
    if (!r.ok) {
      setOrder(prev);
      toast.show(r.error, true);
      return;
    }
    if (to !== from) toast.show(`Moved to ${CRM_STAGES.find((s) => s.key === to)!.name}`);
    router.refresh();
    // A deal that just closed: offer the hand-off to the renovation workflow.
    if (to === "closed" && from !== "closed") setClosing(leads.get(id) ?? null);
  };

  const jumpTo = (s: CrmStage) => {
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-stage="${s}"]`);
    if (el && scrollRef.current) scrollRef.current.scrollTo({ left: el.offsetLeft - scrollRef.current.offsetLeft, behavior: "smooth" });
  };

  const t = pipeline.totals;
  const active = activeId ? leads.get(activeId) : undefined;

  return (
    <>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <div className="overline">Acquisitions</div>
          <h1 className="h2">Deal CRM</h1>
        </div>
        <button className="btn btn-dark btn-sm" onClick={() => setAdding(true)}>
          + Add lead
        </button>
      </div>

      <div className="grid-4 crm-stats">
        <div className="card card-dark" style={{ padding: 14 }}>
          <div className="crm-stat">{t.open}</div>
          <div className="small muted">open leads</div>
        </div>
        <div className="card card-dark" style={{ padding: 14 }}>
          <div className="crm-stat">{t.under_contract}</div>
          <div className="small muted">under contract</div>
        </div>
        <div className="card card-dark" style={{ padding: 14 }}>
          <div className="crm-stat">{t.closed}</div>
          <div className="small muted">closed</div>
        </div>
        <div className="card card-dark" style={{ padding: 14 }}>
          <div className="crm-stat">{money(t.open_spread)}</div>
          <div className="small muted">open spread (ARV − asking)</div>
        </div>
      </div>

      <div className="col-jump" aria-label="Jump to stage">
        {CRM_STAGES.map((s) => (
          <button key={s.key} type="button" onClick={() => jumpTo(s.key)}>
            {s.name} <span>{order[s.key]?.length ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="board-toolbar">
        <div className="left" style={{ flex: 1, maxWidth: 360 }}>
          <input type="search" placeholder="Search address, seller, phone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leads" />
        </div>
      </div>

      {pipeline.leads.length === 0 && (
        <div className="card" style={{ padding: 16, marginBottom: 12, borderStyle: "dashed", borderColor: "#8fa82a", borderWidth: 1.5 }}>
          <p style={{ fontWeight: 600 }}>No leads yet.</p>
          <p className="small secondary" style={{ margin: "4px 0 10px" }}>
            Add a seller lead by hand, or have your AI assistant add them through the API or the MCP connector (Settings → API access).
          </p>
          <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)}>
            Add your first lead
          </button>
        </div>
      )}

      <DndContext id="crm-dnd" sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
        <div className="board-scroll" ref={scrollRef}>
          {pipeline.stages.map((s) => {
            const ids = order[s.key] ?? [];
            const shown = visible(ids);
            const asking = ids.reduce((sum, id) => sum + (leads.get(id)?.asking_price ?? 0), 0);
            return (
              <div className={`board-col${s.key === "not_interested" ? " crm-col-dead" : ""}`} key={s.key} data-stage={s.key}>
                <div className="board-col-head">
                  {s.name} <span>{ids.length}</span>
                </div>
                {asking > 0 && <div className="crm-col-sub">{money(asking)} asking</div>}
                <StageColumn stage={s.key} ids={shown} leads={leads} />
              </div>
            );
          })}
        </div>
        <DragOverlay>{active ? <LeadTile lead={active} overlay /> : null}</DragOverlay>
      </DndContext>

      <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
        Drag leads between stages. On a phone, press and hold a lead to drag it, or open it and use Move.
      </p>

      {adding && (
        <AddLeadSheet
          onClose={() => setAdding(false)}
          onDone={(msg) => {
            setAdding(false);
            toast.show(msg);
            router.refresh();
          }}
        />
      )}
      {closing && (
        <StartRehabSheet
          leadId={closing.id}
          address={closing.address}
          hasProject={!!closing.project_id}
          onClose={() => setClosing(null)}
          onError={(m) => {
            setClosing(null);
            toast.show(m, true);
          }}
        />
      )}
      {toast.node}
    </>
  );
}

function StageColumn({ stage, ids, leads }: { stage: CrmStage; ids: number[]; leads: Map<number, LeadView> }) {
  const { setNodeRef, isOver } = useDroppable({ id: stageKey(stage) });
  return (
    <SortableContext id={stageKey(stage)} items={ids.map(leadKey)} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} className={`board-col-body${isOver ? " drop-over" : ""}`}>
        {ids.map((id) => {
          const l = leads.get(id);
          return l ? <SortableLead key={id} lead={l} /> : null;
        })}
      </div>
    </SortableContext>
  );
}

function SortableLead({ lead }: { lead: LeadView }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: leadKey(lead.id) });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} {...attributes} {...listeners} aria-roledescription="Draggable lead">
      <div style={{ opacity: isDragging ? 0.35 : 1 }}>
        <LeadTile lead={lead} />
      </div>
    </div>
  );
}

function LeadTile({ lead, overlay = false }: { lead: LeadView; overlay?: boolean }) {
  const place = [lead.city, lead.state].filter(Boolean).join(", ");
  const facts = [lead.beds ? `${lead.beds} bd` : "", lead.baths ? `${lead.baths} ba` : "", lead.sqft ? `${lead.sqft.toLocaleString()} sf` : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={`bcard${overlay ? " overlay" : ""}`}>
      <Link href={`/crm/${lead.id}`} className="bcard-title" onClick={(e) => overlay && e.preventDefault()}>
        {lead.address}
      </Link>
      {(place || facts) && <div className="muted" style={{ fontSize: 12 }}>{[place, facts].filter(Boolean).join(" · ")}</div>}
      {(lead.contact_name || lead.contact_phone) && (
        <div className="bcard-meta">
          <span>{lead.contact_name || "—"}</span>
          {lead.contact_phone && (
            <a href={`tel:${lead.contact_phone.replace(/[^\d+]/g, "")}`} onPointerDown={(e) => e.stopPropagation()} style={{ whiteSpace: "nowrap" }}>
              {lead.contact_phone}
            </a>
          )}
        </div>
      )}
      <div className="crm-nums">
        <span>
          <b>{lead.asking_price ? money(lead.asking_price) : "—"}</b> ask
        </span>
        <span>
          <b>{lead.arv ? money(lead.arv) : "—"}</b> ARV
        </span>
      </div>
      <div className="badges">
        {lead.spread !== null && <span className={`bdg ${lead.spread > 0 ? "bdg-spread" : "bdg-over"}`}>{money(lead.spread)} spread</span>}
        {lead.days_in_stage > 0 && <span className="bdg bdg-muted">{lead.days_in_stage}d in stage</span>}
        {lead.project_id && (
          <Link href={`/projects/${lead.project_id}/board`} className="bdg bdg-inv" onPointerDown={(e) => e.stopPropagation()}>
            Rehab board →
          </Link>
        )}
      </div>
    </div>
  );
}

function AddLeadSheet({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    const r = await createLeadAction(leadFormData(e.currentTarget));
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    onDone("Lead added");
  };
  return (
    <Sheet title="Add a lead" onClose={onClose}>
      {err && <div className="form-error">{err}</div>}
      <form onSubmit={submit}>
        <LeadFields withStage />
        <button className="btn btn-primary" disabled={busy} type="submit">
          Add lead
        </button>
      </form>
    </Sheet>
  );
}
