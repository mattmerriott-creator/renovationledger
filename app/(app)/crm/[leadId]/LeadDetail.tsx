"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { LeadActivity, LeadView } from "@/lib/crm";
import { CRM_STAGES } from "@/lib/crm-stages";
import { money } from "@/lib/format";
import { addLeadNoteAction, convertLeadAction, deleteLeadAction, moveLeadAction, updateLeadAction } from "@/lib/crm-actions";
import { useToast } from "../../projects/[id]/board/ui";
import LeadFields, { leadFormData } from "../LeadForm";

function when(ts: string) {
  const d = new Date(ts.includes("T") ? ts : ts.replace(" ", "T") + "Z");
  return isNaN(d.getTime()) ? ts : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function LeadDetail({ lead }: { lead: LeadView & { activity: LeadActivity[] } }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [formKey, setFormKey] = useState(0);

  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (!r.ok) {
      toast.show(r.error ?? "Something went wrong.", true);
      return false;
    }
    toast.show(okMsg);
    router.refresh();
    return true;
  };

  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = leadFormData(e.currentTarget);
    if (await act(() => updateLeadAction(lead.id, data), "Saved")) setFormKey((k) => k + 1);
  };

  const place = [lead.city, lead.state, lead.zip].filter(Boolean).join(", ");
  const phone = lead.contact_phone.replace(/[^\d+]/g, "");

  return (
    <>
      <p className="small" style={{ marginBottom: 8 }}>
        <Link href="/crm">← Pipeline</Link>
      </p>
      <section className="board-hero" aria-label="Lead summary">
        <div className="board-hero-top">
          <div>
            <div className="overline">{lead.stage_name}</div>
            <h2>{lead.address}</h2>
            {place && <div style={{ color: "#c9ccc2", fontSize: 14 }}>{place}</div>}
          </div>
          <div className="board-days">
            <b>{lead.spread !== null ? money(lead.spread) : "—"}</b>
            <br />
            spread · {lead.days_in_stage}d in stage
          </div>
        </div>
        <div className="crm-hero-nums">
          <div>
            <b>{lead.asking_price ? money(lead.asking_price) : "—"}</b>Asking
          </div>
          <div>
            <b>{lead.arv ? money(lead.arv) : "—"}</b>ARV
          </div>
          <div>
            <b>{lead.contact_name || "—"}</b>
            {phone ? (
              <a href={`tel:${phone}`} style={{ color: "var(--color-accent)" }}>
                {lead.contact_phone}
              </a>
            ) : (
              "Contact"
            )}
          </div>
        </div>
      </section>

      <div className="detail-grid">
        <div className="stack">
          <section className="dsec">
            <div className="dsec-h">Move to</div>
            <div className="move-grid">
              {CRM_STAGES.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={lead.stage === s.key}
                  disabled={busy || lead.stage === s.key}
                  onClick={() => act(() => moveLeadAction(lead.id, s.key), `Moved to ${s.name}`)}
                >
                  {s.name}
                </button>
              ))}
            </div>
            {(lead.stage === "contract_won" || lead.stage === "closed" || lead.project_id) && (
              <div>
                {lead.project_id ? (
                  <Link href={`/projects/${lead.project_id}`} className="btn btn-ghost btn-sm">
                    Open project →
                  </Link>
                ) : (
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      const r = await convertLeadAction(lead.id);
                      setBusy(false);
                      if (!r.ok) return toast.show(r.error, true);
                      router.push(`/projects/${r.project_id}`);
                    }}
                  >
                    Create rehab project from this deal
                  </button>
                )}
              </div>
            )}
          </section>

          <section className="dsec">
            <div className="dsec-h">Notes &amp; activity</div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (await act(() => addLeadNoteAction(lead.id, note), "Note added")) setNote("");
              }}
              style={{ display: "flex", flexDirection: "column", gap: 8 }}
            >
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Call notes, walkthrough findings, offer terms…" aria-label="New note" />
              <div>
                <button className="btn btn-dark btn-sm" disabled={busy || !note.trim()} type="submit">
                  Add note
                </button>
              </div>
            </form>
            <ul className="crm-activity">
              {lead.activity.map((a) => (
                <li key={a.id} className={a.type === "note" ? "note" : ""}>
                  <div className="who">
                    {a.actor === "agent" ? `🤖 ${a.actor_label}` : a.actor_label || "You"} · {when(a.created_at)}
                  </div>
                  <div style={{ whiteSpace: "pre-wrap" }}>{a.body}</div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="stack">
          <section className="dsec">
            <form key={formKey} onSubmit={save}>
              <LeadFields lead={lead} />
              <button className="btn btn-primary" disabled={busy} type="submit">
                Save changes
              </button>
            </form>
          </section>
          <section className="dsec">
            <div className="dsec-h">Danger zone</div>
            <p className="small secondary">Deleting removes the lead and its notes for good. To drop a dead deal, move it to Not interested instead.</p>
            <div>
              <button
                className="btn btn-ghost btn-sm"
                style={{ color: "var(--color-danger)" }}
                disabled={busy}
                onClick={async () => {
                  if (!confirm(`Delete ${lead.address}? This can't be undone.`)) return;
                  const r = await deleteLeadAction(lead.id);
                  if (!r.ok) return toast.show(r.error, true);
                  router.push("/crm");
                }}
              >
                Delete lead
              </button>
            </div>
          </section>
        </div>
      </div>
      {toast.node}
    </>
  );
}
