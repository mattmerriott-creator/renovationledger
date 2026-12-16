import { NextRequest, NextResponse } from "next/server";
import { withCrm, leadIdParam } from "@/lib/crm-api";
import { convertLeadToProject } from "@/lib/crm";
import { parseJsonBody } from "@/lib/api-validate";

// POST — creates a project from the lead (or returns the one already linked).
// Body { start: true } also makes it Active on the renovation board; see
// .../start-rehab for the one-step close-and-start.
export async function POST(req: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params;
  return withCrm(req, async ({ user, actor }) => {
    const body = (await parseJsonBody(req)) ?? {};
    const r = convertLeadToProject(user.id, leadIdParam(leadId), actor, { start: body.start === true });
    return NextResponse.json(r, { status: r.created ? 201 : 200 });
  });
}
