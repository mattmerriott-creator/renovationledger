import { NextRequest, NextResponse } from "next/server";
import { withCrm, crmJsonBody, leadIdParam } from "@/lib/crm-api";
import { addLeadNote } from "@/lib/crm";

// POST { body } — adds a note to the lead's activity log.
export async function POST(req: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params;
  return withCrm(req, async ({ user, actor }) => {
    const body = await crmJsonBody(req);
    const note = addLeadNote(user.id, leadIdParam(leadId), body.body, actor);
    return NextResponse.json({ note }, { status: 201 });
  });
}
