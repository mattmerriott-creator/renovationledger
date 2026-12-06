import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody, cardIdParam } from "@/lib/board-api";

// Links an existing transaction (invoice/receipt) to the card. Link only:
// amounts are never changed here. Create transactions with the
// /projects/{id}/transactions endpoint first.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; cardId: string }> }) {
  const { id, cardId } = await params;
  return withBoard(req, id, async ({ pid, actor }) => {
    const body = await jsonBody(req);
    Board.rejectMoneyFields(body);
    const tx = body.transaction_id;
    if (typeof tx !== "number" || !Number.isInteger(tx)) {
      throw new Board.BoardError(400, "invalid_field", "'transaction_id' must be a transaction id.");
    }
    const cid = cardIdParam(cardId);
    Board.linkTransaction(pid, cid, tx, actor);
    return NextResponse.json({ transactions: Board.getCardDetail(pid, cid).transactions }, { status: 201 });
  });
}
