import { NextRequest, NextResponse } from "next/server";
import { withCrm, crmJsonBody } from "@/lib/crm-api";
import { CrmError, createLead, listLeads, parseLeadInput } from "@/lib/crm";
import { normalizeStage } from "@/lib/crm-stages";

// GET /api/v1/crm/leads?stage=contacted&q=brewer&limit=50
export async function GET(req: NextRequest) {
  return withCrm(req, ({ user }) => {
    const sp = req.nextUrl.searchParams;
    const stageParam = sp.get("stage");
    const stage = stageParam ? normalizeStage(stageParam) : undefined;
    if (stageParam && !stage) throw new CrmError(400, "invalid_stage", "Unknown stage.");
    const limit = sp.get("limit") ? Number(sp.get("limit")) : undefined;
    return NextResponse.json({ leads: listLeads(user.id, { stage: stage ?? undefined, q: sp.get("q") ?? undefined, limit }) });
  });
}

// POST /api/v1/crm/leads — create a lead (201). With an external_id that
// matches an existing lead, updates that lead instead (200), so retries
// never duplicate.
export async function POST(req: NextRequest) {
  return withCrm(req, async ({ user, actor }) => {
    const input = parseLeadInput(await crmJsonBody(req));
    const { lead, created } = createLead(user.id, input, actor);
    return NextResponse.json({ lead, created }, { status: created ? 201 : 200 });
  });
}
