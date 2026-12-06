import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody } from "@/lib/board-api";

// Settings only the owner may change from the app. An API key can't touch
// them, even on the owner's own projects.
const OWNER_ONLY = ["phase_gates_enabled", "gates", "gates_enabled", "permit_needed", "inspection_needed", "permits", "inspections"];

function phaseList(body: Record<string, unknown>, key: string): number[] {
  if (!(key in body)) return [];
  const v = body[key];
  const arr = Array.isArray(v) ? v : [v];
  for (const n of arr) {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 12) {
      throw new Board.BoardError(400, "unknown_phase", `'${key}' must be phase numbers 1–12.`);
    }
  }
  return arr as number[];
}

function phasesPayload(pid: number) {
  const b = Board.getBoard(pid);
  return { current_phase: b.current_phase, phases: b.phases, phase_bar: b.phase_bar };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withBoard(req, id, ({ pid }) => NextResponse.json(phasesPayload(pid)));
}

// Body (all optional):
//   current_phase: 1–12, or null for automatic
//   skip / unskip: phase number or list
//   complete / reopen: phase number or list
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withBoard(req, id, async ({ pid, actor }) => {
    const body = await jsonBody(req);
    const blocked = OWNER_ONLY.filter((k) => k in body);
    if (blocked.length) {
      throw new Board.BoardError(
        403,
        "owner_only",
        `Only the owner can change ${blocked.join(", ")} in the app. API keys can't change phase gates or permit/inspection flags.`
      );
    }
    const skip = phaseList(body, "skip");
    const unskip = phaseList(body, "unskip");
    const complete = phaseList(body, "complete");
    const reopen = phaseList(body, "reopen");
    for (const n of unskip) Board.setPhaseSkipped(pid, n, false, actor);
    for (const n of skip) Board.setPhaseSkipped(pid, n, true, actor);
    for (const n of complete) Board.setPhaseCompleted(pid, n, true);
    for (const n of reopen) Board.setPhaseCompleted(pid, n, false);
    if ("current_phase" in body) {
      const v = body.current_phase;
      if (v !== null && (typeof v !== "number" || !Number.isInteger(v))) {
        throw new Board.BoardError(400, "unknown_phase", "'current_phase' must be 1–12 or null.");
      }
      Board.ensurePhasesSet(pid, actor);
      Board.setCurrentPhase(pid, v as number | null, actor);
    }
    return NextResponse.json(phasesPayload(pid));
  });
}
