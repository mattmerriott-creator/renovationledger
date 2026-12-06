// Shared plumbing for the /api/v1 board routes: bearer-key auth, project
// ownership, an "agent" actor for the activity log, and BoardError → JSON.
// Every rule (gates, permit flags, read-only money) lives in lib/board.ts so
// the API and the screens enforce exactly the same thing.
import { NextRequest, NextResponse } from "next/server";
import { authenticateApiRequest, requireOwnedProjectForApi } from "./api-auth";
import { getApiKeyName } from "./auth";
import { parseJsonBody } from "./api-validate";
import { Project, User } from "./db";
import { Actor, BoardError, ensureBoard } from "./board";

export type BoardApiCtx = { user: User; project: Project; pid: number; actor: Actor };

export function agentActor(req: NextRequest): Actor {
  const key = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  return { kind: "agent", label: getApiKeyName(key) || "API" };
}

export function boardErrorResponse(e: unknown): NextResponse {
  if (e instanceof BoardError) {
    return NextResponse.json(
      { error: e.message, code: e.code, ...(e.details !== undefined ? { details: e.details } : {}) },
      { status: e.status }
    );
  }
  console.error("board api error", e);
  return NextResponse.json({ error: "Something went wrong.", code: "server_error" }, { status: 500 });
}

export async function withBoard(
  req: NextRequest,
  projectId: string,
  fn: (ctx: BoardApiCtx) => Promise<NextResponse> | NextResponse
): Promise<NextResponse> {
  const auth = authenticateApiRequest(req);
  if ("error" in auth) return auth.error;
  const pid = Number(projectId);
  if (!Number.isInteger(pid)) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const owned = requireOwnedProjectForApi(pid, auth.user.id);
  if ("error" in owned) return owned.error;
  try {
    ensureBoard(pid);
    return await fn({ user: auth.user, project: owned.project, pid, actor: agentActor(req) });
  } catch (e) {
    return boardErrorResponse(e);
  }
}

export async function jsonBody(req: NextRequest): Promise<Record<string, unknown>> {
  const body = await parseJsonBody(req);
  if (body === null) throw new BoardError(400, "invalid_json", "Request body must be JSON.");
  return body;
}

export function cardIdParam(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new BoardError(404, "card_not_found", "Card not found.");
  return n;
}
