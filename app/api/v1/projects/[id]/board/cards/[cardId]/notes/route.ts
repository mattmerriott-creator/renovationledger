import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody, cardIdParam } from "@/lib/board-api";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; cardId: string }> }) {
  const { id, cardId } = await params;
  return withBoard(req, id, async ({ pid, actor }) => {
    const body = await jsonBody(req);
    if (typeof body.body !== "string" || !body.body.trim()) {
      throw new Board.BoardError(400, "invalid_field", "'body' must be a non-empty string.");
    }
    const cid = cardIdParam(cardId);
    Board.addNote(pid, cid, body.body, actor);
    return NextResponse.json({ ok: true, card: Board.getCardDetail(pid, cid).card }, { status: 201 });
  });
}
