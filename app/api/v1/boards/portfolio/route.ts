import { NextRequest, NextResponse } from "next/server";
import { authenticateApiRequest } from "@/lib/api-auth";
import { getPortfolio } from "@/lib/board";

// One row per project: current phase, percent complete, health, days,
// overdue cards, spent vs budget. ?all=1 includes completed projects.
export async function GET(req: NextRequest) {
  const auth = authenticateApiRequest(req);
  if ("error" in auth) return auth.error;
  const all = req.nextUrl.searchParams.get("all") === "1";
  return NextResponse.json({ projects: getPortfolio(auth.user.id, { includeCompleted: all }) });
}
