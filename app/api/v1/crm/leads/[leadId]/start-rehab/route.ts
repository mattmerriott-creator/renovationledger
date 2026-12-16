import { NextRequest, NextResponse } from "next/server";
import { withCrm, leadIdParam } from "@/lib/crm-api";
import { startRehabFromLead } from "@/lib/crm";

// POST — the closing hand-off: marks the deal Closed (if it isn't yet) and
// pushes it into the renovation workflow as an Active project with its rehab
// board set up. Safe to repeat; returns the linked project and board_url.
export async function POST(req: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params;
  return withCrm(req, ({ user, actor }) => {
    const r = startRehabFromLead(user.id, leadIdParam(leadId), actor);
    return NextResponse.json(r, { status: r.created ? 201 : 200 });
  });
}
