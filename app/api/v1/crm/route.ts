import { NextRequest, NextResponse } from "next/server";
import { withCrm } from "@/lib/crm-api";
import { getPipeline } from "@/lib/crm";

// GET /api/v1/crm — the whole pipeline: stages (in order, with counts,
// asking/ARV totals and lead ids), every lead, and headline totals.
export async function GET(req: NextRequest) {
  return withCrm(req, ({ user }) => NextResponse.json(getPipeline(user.id)));
}
