import { NextRequest, NextResponse } from "next/server";
import { withCrm, crmJsonBody, leadIdParam } from "@/lib/crm-api";
import { deleteLead, getLead, parseLeadInput, updateLead } from "@/lib/crm";

type Ctx = { params: Promise<{ leadId: string }> };

// GET a lead with its activity log (newest first).
export async function GET(req: NextRequest, { params }: Ctx) {
  const { leadId } = await params;
  return withCrm(req, ({ user }) => NextResponse.json({ lead: getLead(user.id, leadIdParam(leadId)) }));
}

// PATCH any lead field; "stage" moves it (to the bottom of that stage).
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { leadId } = await params;
  return withCrm(req, async ({ user, actor }) => {
    const input = parseLeadInput(await crmJsonBody(req));
    const lead = updateLead(user.id, leadIdParam(leadId), input, actor);
    return NextResponse.json({ lead });
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const { leadId } = await params;
  return withCrm(req, ({ user }) => {
    deleteLead(user.id, leadIdParam(leadId));
    return NextResponse.json({ deleted: true });
  });
}
