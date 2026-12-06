// The 12 rehab phases, in order, plus the default per-phase card templates
// and the budget-category → phase suggestions. Kept free of server-only
// imports so client components can use the names and order too.

export type PhaseDef = { number: number; name: string; short: string; description: string };

export const REHAB_PHASES: PhaseDef[] = [
  { number: 1, name: "Planning", short: "Planning", description: "Before closing: highest and best use, run the numbers. No physical work until the property is owned." },
  { number: 2, name: "Demo", short: "Demo", description: "Everything not staying is removed, including outlets, switches, fans, and blinds. Pull all nails and screws from the studs." },
  { number: 3, name: "Exterior", short: "Exterior", description: "Foundation, structure, roof, siding. Gutters and downspouts wait until Punch Out." },
  { number: 4, name: "Interior Framing/Windows", short: "Framing/Windows", description: "Interior framing and windows." },
  { number: 5, name: "Rough-In", short: "Rough-In", description: "HVAC, then plumbing, then electric; insulation and fire caulking." },
  { number: 6, name: "Drywall/Backerboard", short: "Drywall", description: "Mold-resistant board in bathrooms; cement board plus RedGard in showers." },
  { number: 7, name: "Doors & Casings", short: "Doors & Casings", description: "Interior doors and casings." },
  { number: 8, name: "Paint & Tile", short: "Paint & Tile", description: "One color and one sheen throughout; bath tile and backsplash." },
  { number: 9, name: "Carpentry & Cabinets", short: "Cabinets", description: "Cabinets, vanities, hardware, mirrors." },
  { number: 10, name: "Finish Work", short: "Finish Work", description: "Faucets, light fixtures, plate covers, countertops." },
  { number: 11, name: "Flooring & Baseboards", short: "Flooring", description: "Quarter round if the baseboards went in earlier." },
  { number: 12, name: "Punch Out", short: "Punch Out", description: "Deep clean, test smoke alarms, check windows, fix contractor damage, install gutters." },
];

export function phaseName(n: number | null | undefined): string {
  return REHAB_PHASES.find((p) => p.number === n)?.name ?? "";
}

export function phaseLabel(n: number | null | undefined): string {
  const p = REHAB_PHASES.find((x) => x.number === n);
  return p ? `Phase ${p.number} ${p.name}` : "";
}

// Default cards (with checklists) per phase, drawn from the phase notes.
// These seed each account's editable template the first time it's used.
export const DEFAULT_PHASE_TEMPLATE: { phase: number; title: string; checklist: string[] }[] = [
  { phase: 1, title: "Planning & numbers", checklist: ["Decide highest and best use", "Run the numbers", "No physical work until the property is owned"] },
  { phase: 2, title: "Demo & cleanout", checklist: ["Remove everything that isn't staying", "Remove outlets, switches, fans, and blinds", "Pull nails and screws from studs"] },
  { phase: 3, title: "Exterior: foundation, structure, roof, siding", checklist: ["Foundation", "Structure", "Roof", "Siding", "Leave gutters and downspouts for Punch Out"] },
  { phase: 4, title: "Interior framing & windows", checklist: ["Interior framing", "Windows"] },
  { phase: 5, title: "Rough-in", checklist: ["HVAC rough-in", "Plumbing rough-in", "Electrical rough-in", "Insulation", "Fire caulking"] },
  { phase: 6, title: "Drywall & backerboard", checklist: ["Mold-resistant board in bathrooms", "Cement board in showers", "RedGard in showers", "Hang and finish drywall"] },
  { phase: 7, title: "Doors & casings", checklist: ["Hang interior doors", "Install casings"] },
  { phase: 8, title: "Paint & tile", checklist: ["One color and one sheen throughout", "Bath tile", "Backsplash"] },
  { phase: 9, title: "Carpentry & cabinets", checklist: ["Cabinets", "Vanities", "Hardware", "Mirrors"] },
  { phase: 10, title: "Finish work", checklist: ["Faucets", "Light fixtures", "Plate covers", "Countertops"] },
  { phase: 11, title: "Flooring & baseboards", checklist: ["Flooring", "Baseboards", "Quarter round if baseboards went in earlier"] },
  { phase: 12, title: "Punch out", checklist: ["Deep clean", "Test smoke alarms", "Check windows", "Fix contractor damage", "Install gutters"] },
];

// Budget category → suggested phase. Exact matches for the default budget
// template first, then keyword fallbacks for custom lines. null = no card
// suggestion (Contingency) or no guess (the user picks).
const CATEGORY_PHASE: Record<string, number | null> = {
  "demo & cleanout": 2,
  "foundation & structural": 3,
  framing: 4,
  roof: 3,
  "windows & doors": 4,
  "siding & exterior": 3,
  electrical: 5,
  plumbing: 5,
  hvac: 5,
  "insulation & drywall": 6,
  paint: 8,
  flooring: 11,
  kitchen: 9,
  bathrooms: 8,
  "trim & interior doors": 7,
  "landscaping & concrete": 12,
  "permits & fees": 1,
  contingency: null,
};

const KEYWORD_PHASE: [RegExp, number][] = [
  [/demo|cleanout|dumpster|haul/i, 2],
  [/foundation|structur|roof|siding|exterior|gutter/i, 3],
  [/fram|window/i, 4],
  [/electric|plumb|hvac|furnace|a\/c|water heater|insulat|rough/i, 5],
  [/drywall|sheetrock|backer/i, 6],
  [/door|casing|trim/i, 7],
  [/paint|tile|backsplash/i, 8],
  [/cabinet|vanit|mirror|carpent/i, 9],
  [/counter|fixture|faucet|appliance|finish/i, 10],
  [/floor|lvp|carpet|baseboard|quarter round/i, 11],
  [/clean|punch|landscap|concrete/i, 12],
  [/permit|fee|inspection|survey|appraisal/i, 1],
];

export function isContingencyCategory(category: string): boolean {
  return /contingenc/i.test(category);
}

export function suggestPhaseForCategory(category: string): number | null {
  const key = category.trim().toLowerCase();
  if (key in CATEGORY_PHASE) return CATEGORY_PHASE[key];
  if (isContingencyCategory(key)) return null;
  for (const [re, n] of KEYWORD_PHASE) if (re.test(key)) return n;
  return null;
}

// Scope lines that should prompt a permit / inspection question.
export function needsPermitQuestion(category: string): boolean {
  return /electric|plumb|hvac|furnace|structur|foundation|roof/i.test(category);
}

export const CARD_KINDS = ["work", "permit", "inspection"] as const;
export type CardKind = (typeof CARD_KINDS)[number];

export const COLUMN_ROLES = ["scope", "scheduled", "in_progress", "waiting", "punch", "done"] as const;
export type ColumnRole = (typeof COLUMN_ROLES)[number];

export const DEFAULT_COLUMNS: { name: string; role: ColumnRole }[] = [
  { name: "Scope & Bid", role: "scope" },
  { name: "Scheduled", role: "scheduled" },
  { name: "In Progress", role: "in_progress" },
  { name: "Waiting", role: "waiting" },
  { name: "Punch List", role: "punch" },
  { name: "Done", role: "done" },
];
