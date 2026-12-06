import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard } from "@/lib/board-api";

// Full board for one project: phases, phase bar, columns with card order,
// cards (with live budget/spent per linked line) and header metrics.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withBoard(req, id, ({ pid }) => {
    return NextResponse.json(Board.getBoard(pid));
  });
}
