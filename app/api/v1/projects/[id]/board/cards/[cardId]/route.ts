import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody, cardIdParam } from "@/lib/board-api";

type P = { params: Promise<{ id: string; cardId: string }> };

export async function GET(req: NextRequest, { params }: P) {
  const { id, cardId } = await params;
  return withBoard(req, id, ({ pid }) => NextResponse.json(Board.getCardDetail(pid, cardIdParam(cardId))));
}

// Edits card fields. Money fields (amount, spent, ...) are refused: cards only
// link to budget lines and transactions. Column changes go through /move.
export async function PATCH(req: NextRequest, { params }: P) {
  const { id, cardId } = await params;
  return withBoard(req, id, async ({ pid, actor }) => {
    const body = await jsonBody(req);
    if ("column" in body || "column_id" in body) {
      throw new Board.BoardError(400, "use_move", "Change a card's column with POST .../move so warnings and invoice prompts apply.");
    }
    const card = Board.updateCard(pid, cardIdParam(cardId), Board.parseCardInput(body), actor);
    return NextResponse.json({ card });
  });
}
