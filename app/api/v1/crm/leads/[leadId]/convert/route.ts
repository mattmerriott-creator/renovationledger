import { NextRequest, NextResponse } from "next/server";
import { withCrm, leadIdParam } from "@/lib/crm-api";
import { convertLeadToProject } from "@/lib/crm";

// POST — creates a project from the lead (or returns the one already linked).
export async function POST(req: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params;
  return withCrm(req, ({ user, actor }) => {
    const r = convertLeadToProject(user.id, leadIdParam(leadId), actor);
    return NextResponse.json(r, { status: r.created ? 201 : 200 });
  });
}
