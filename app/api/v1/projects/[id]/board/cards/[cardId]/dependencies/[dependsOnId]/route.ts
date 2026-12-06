import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody, cardIdParam } from "@/lib/board-api";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; cardId: string; dependsOnId: string }> }
) {
  const { id, cardId, dependsOnId } = await params;
  return withBoard(req, id, ({ pid, actor }) => {
    const cid = cardIdParam(cardId);
    Board.removeDependency(pid, cid, cardIdParam(dependsOnId), actor);
    return NextResponse.json({ depends_on: Board.getCardDetail(pid, cid).depends_on });
  });
}
