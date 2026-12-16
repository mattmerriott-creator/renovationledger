"use client";

// The lead fields, shared by "Add lead" and the lead screen's edit form.
import type { LeadView } from "@/lib/crm";
import { CRM_PROPERTY_TYPES, CRM_STAGES } from "@/lib/crm-stages";

const num = (v: number | undefined) => (v ? String(v) : "");

export function leadFormData(form: HTMLFormElement): Record<string, unknown> {
  const fd = new FormData(form);
  const out: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) out[k] = String(v);
  return out;
}

export default function LeadFields({ lead, withStage = false }: { lead?: Partial<LeadView>; withStage?: boolean }) {
  const l = lead ?? {};
  return (
    <>
      <div className="dsec-h">Property</div>
      <div className="field">
        <label htmlFor="lf-address">Address</label>
        <input id="lf-address" name="address" required defaultValue={l.address ?? ""} placeholder="e.g. 1412 N Elm St" />
      </div>
      <div className="form-grid-3">
        <div className="field">
          <label htmlFor="lf-city">City</label>
          <input id="lf-city" name="city" defaultValue={l.city ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="lf-state">State</label>
          <input id="lf-state" name="state" maxLength={2} defaultValue={l.state ?? ""} placeholder="OK" />
        </div>
        <div className="field">
          <label htmlFor="lf-zip">ZIP</label>
          <input id="lf-zip" name="zip" inputMode="numeric" defaultValue={l.zip ?? ""} />
        </div>
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="lf-type">Property type</label>
          <select id="lf-type" name="property_type" defaultValue={l.property_type ?? "single_family"}>
            {CRM_PROPERTY_TYPES.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="lf-year">Year built</label>
          <input id="lf-year" name="year_built" inputMode="numeric" defaultValue={num(l.year_built)} />
        </div>
      </div>
      <div className="form-grid-3">
        <div className="field">
          <label htmlFor="lf-beds">Beds</label>
          <input id="lf-beds" name="beds" inputMode="decimal" defaultValue={num(l.beds)} />
        </div>
        <div className="field">
          <label htmlFor="lf-baths">Baths</label>
          <input id="lf-baths" name="baths" inputMode="decimal" defaultValue={num(l.baths)} />
        </div>
        <div className="field">
          <label htmlFor="lf-sqft">Sq ft</label>
          <input id="lf-sqft" name="sqft" inputMode="numeric" defaultValue={num(l.sqft)} />
        </div>
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="lf-lot">Lot size</label>
          <input id="lf-lot" name="lot_size" defaultValue={l.lot_size ?? ""} placeholder="e.g. 0.25 ac" />
        </div>
        <div className="field">
          <label htmlFor="lf-cond">Condition</label>
          <input id="lf-cond" name="condition" defaultValue={l.condition ?? ""} placeholder="e.g. Needs roof, dated kitchen" />
        </div>
      </div>

      <div className="dsec-h">Contact</div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="lf-cname">Contact name</label>
          <input id="lf-cname" name="contact_name" defaultValue={l.contact_name ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="lf-phone">Phone</label>
          <input id="lf-phone" name="contact_phone" type="tel" defaultValue={l.contact_phone ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="lf-email">Email</label>
          <input id="lf-email" name="contact_email" type="email" defaultValue={l.contact_email ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="lf-source">Lead source</label>
          <input id="lf-source" name="source" defaultValue={l.source ?? ""} placeholder="e.g. Direct mail" />
        </div>
      </div>

      <div className="dsec-h">Numbers</div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="lf-ask">Asking price</label>
          <input id="lf-ask" name="asking_price" inputMode="decimal" defaultValue={num(l.asking_price)} placeholder="$" />
        </div>
        <div className="field">
          <label htmlFor="lf-arv">ARV</label>
          <input id="lf-arv" name="arv" inputMode="decimal" defaultValue={num(l.arv)} placeholder="$" />
        </div>
      </div>
      {withStage && (
        <div className="field">
          <label htmlFor="lf-stage">Stage</label>
          <select id="lf-stage" name="stage" defaultValue={l.stage ?? "lead"}>
            {CRM_STAGES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor="lf-notes">Notes</label>
        <textarea id="lf-notes" name="notes" rows={3} defaultValue={l.notes ?? ""} />
      </div>
    </>
  );
}
