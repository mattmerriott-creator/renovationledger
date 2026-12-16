// Shared plumbing for the /api/v1/crm routes: bearer-key auth (paid plans
// only, via authenticateApiRequest), an "agent" actor labelled with the key's
// name for the activity log, and CrmError → JSON.
import { NextRequest, NextResponse } from "next/server";
import { authenticateApiRequest } from "./api-auth";
import { getApiKeyName } from "./auth";
import { parseJsonBody } from "./api-validate";
import { User } from "./db";
import { CrmActor, CrmError } from "./crm";

export type CrmApiCtx = { user: User; actor: CrmActor };

export function crmAgentActor(req: Request): CrmActor {
  const key = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  return { kind: "agent", label: getApiKeyName(key) || "API" };
}

export function crmErrorResponse(e: unknown): NextResponse {
  if (e instanceof CrmError) {
    return NextResponse.json(
      { error: e.message, code: e.code, ...(e.details !== undefined ? { details: e.details } : {}) },
      { status: e.status }
    );
  }
  console.error("crm api error", e);
  return NextResponse.json({ error: "Something went wrong.", code: "server_error" }, { status: 500 });
}

export async function withCrm(
  req: NextRequest,
  fn: (ctx: CrmApiCtx) => Promise<NextResponse> | NextResponse
): Promise<NextResponse> {
  const auth = authenticateApiRequest(req);
  if ("error" in auth) return auth.error;
  try {
    return await fn({ user: auth.user, actor: crmAgentActor(req) });
  } catch (e) {
    return crmErrorResponse(e);
  }
}

export async function crmJsonBody(req: NextRequest): Promise<Record<string, unknown>> {
  const body = await parseJsonBody(req);
  if (body === null) throw new CrmError(400, "invalid_json", "Request body must be JSON.");
  return body;
}

export function leadIdParam(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new CrmError(404, "lead_not_found", "Lead not found.");
  return n;
}
