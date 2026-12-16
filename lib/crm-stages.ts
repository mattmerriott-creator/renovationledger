// CRM pipeline stages. Kept free of database imports so client components
// (the pipeline board, the lead screen) can import them too.

export const CRM_STAGES = [
  { key: "lead", name: "Lead" },
  { key: "contacted", name: "Contacted" },
  { key: "property_walked", name: "Property walked" },
  { key: "contract_sent", name: "Contract sent" },
  { key: "contract_won", name: "Contract won" },
  { key: "closed", name: "Closed" },
  { key: "not_interested", name: "Not interested" },
] as const;

export type CrmStage = (typeof CRM_STAGES)[number]["key"];

export const CRM_STAGE_KEYS = CRM_STAGES.map((s) => s.key) as CrmStage[];

export function isCrmStage(v: unknown): v is CrmStage {
  return typeof v === "string" && (CRM_STAGE_KEYS as string[]).includes(v);
}

export function stageName(key: string): string {
  return CRM_STAGES.find((s) => s.key === key)?.name ?? key;
}

// Accepts a stage key ("property_walked"), its display name ("Property
// walked"), or loose spellings an agent might send ("property-walked",
// "Contract Won"). Returns null when nothing matches.
export function normalizeStage(v: unknown): CrmStage | null {
  if (typeof v !== "string") return null;
  const k = v.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (isCrmStage(k)) return k;
  const byName = CRM_STAGES.find((s) => s.name.toLowerCase().replace(/\s+/g, "_") === k);
  return byName ? byName.key : null;
}

export const CRM_PROPERTY_TYPES = [
  { key: "single_family", name: "Single family" },
  { key: "multi_family", name: "Multi family" },
  { key: "condo", name: "Condo / townhouse" },
  { key: "mobile", name: "Mobile home" },
  { key: "land", name: "Land" },
  { key: "commercial", name: "Commercial" },
] as const;
