import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody, cardIdParam } from "@/lib/board-api";

// Body: { done: true|false }
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; cardId: string; itemId: string }> }
) {
  const { id, cardId, itemId } = await params;
  return withBoard(req, id, async ({ pid, actor }) => {
    const body = await jsonBody(req);
    if (typeof body.done !== "boolean") throw new Board.BoardError(400, "invalid_field", "'done' must be true or false.");
    const cid = cardIdParam(cardId);
    Board.setChecklistItemDone(pid, cid, Number(itemId), body.done, actor);
    return NextResponse.json({ checklist: Board.getCardDetail(pid, cid).checklist });
  });
}
