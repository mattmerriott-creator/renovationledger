"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PhaseDef } from "@/lib/phases";
import type { TemplateItem } from "@/lib/board";
import { saveTemplateItemAction, deleteTemplateItemAction } from "@/lib/board-actions";

export default function TemplateEditor({ phases, items }: { phases: PhaseDef[]; items: TemplateItem[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 760 }}>
      {phases.map((p) => (
        <section key={p.number} className="dsec">
          <div className="dsec-h">
            Phase {p.number} · {p.name}
          </div>
          <p className="small secondary">{p.description}</p>
          {items
            .filter((i) => i.phase_id === p.number)
            .map((i) => (
              <ItemForm key={i.id} phase={p.number} item={i} />
            ))}
          <ItemForm phase={p.number} />
        </section>
      ))}
    </div>
  );
}

function ItemForm({ phase, item }: { phase: number; item?: TemplateItem }) {
  const router = useRouter();
  const [open, setOpen] = useState(!!item);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>
        + Add a default card
      </button>
    );
  return (
    <form
      style={{ border: "1px solid var(--color-cream-alt)", borderRadius: 8, padding: 12 }}
      onSubmit={async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setBusy(true);
        const r = await saveTemplateItemAction({
          id: item?.id,
          phase,
          title: String(fd.get("title") ?? ""),
          checklist: String(fd.get("checklist") ?? ""),
        });
        setBusy(false);
        if (!r.ok) return setErr(r.error);
        setErr("");
        if (!item) {
          e.currentTarget?.reset?.();
          setOpen(false);
        }
        router.refresh();
      }}
    >
      {err && <div className="form-error">{err}</div>}
      <div className="field">
        <label htmlFor={`t-${item?.id ?? "new"}-${phase}`}>Card title</label>
        <input id={`t-${item?.id ?? "new"}-${phase}`} name="title" defaultValue={item?.title} required />
      </div>
      <div className="field">
        <label htmlFor={`c-${item?.id ?? "new"}-${phase}`}>Checklist (one per line)</label>
        <textarea id={`c-${item?.id ?? "new"}-${phase}`} name="checklist" rows={4} defaultValue={item?.checklist.map((c) => c.body).join("\n")} />
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-dark btn-sm" type="submit" disabled={busy}>
          {item ? "Save" : "Add"}
        </button>
        {item ? (
          <button
            className="btn btn-danger-ghost btn-sm"
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!confirm(`Remove “${item.title}” from the template?`)) return;
              await deleteTemplateItemAction(item.id);
              router.refresh();
            }}
          >
            Remove
          </button>
        ) : (
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(false)}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
