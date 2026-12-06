import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody, cardIdParam } from "@/lib/board-api";

// Body: { depends_on_card_id } — this card can't start until that one is done.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; cardId: string }> }) {
  const { id, cardId } = await params;
  return withBoard(req, id, async ({ pid, actor }) => {
    const body = await jsonBody(req);
    const dep = body.depends_on_card_id;
    if (typeof dep !== "number" || !Number.isInteger(dep)) {
      throw new Board.BoardError(400, "invalid_field", "'depends_on_card_id' must be a card id.");
    }
    const cid = cardIdParam(cardId);
    Board.addDependency(pid, cid, dep, actor);
    return NextResponse.json({ depends_on: Board.getCardDetail(pid, cid).depends_on }, { status: 201 });
  });
}
