import { NextRequest, NextResponse } from "next/server";
import { withCrm, crmJsonBody, leadIdParam } from "@/lib/crm-api";
import { moveLead } from "@/lib/crm";

// POST { stage, position? } — stage is a key ("property_walked") or name
// ("Property walked"); position is 0-based within the stage (default: last).
export async function POST(req: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params;
  return withCrm(req, async ({ user, actor }) => {
    const body = await crmJsonBody(req);
    const position = body.position === undefined || body.position === null ? undefined : Number(body.position);
    const lead = moveLead(user.id, leadIdParam(leadId), body.stage, position, actor);
    return NextResponse.json({ lead });
  });
}
