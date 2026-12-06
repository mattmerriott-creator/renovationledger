import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody, cardIdParam } from "@/lib/board-api";

// Body: { column_id | column (id, role like "in_progress", or name), position? }
// Returns warnings (e.g. unfinished dependencies) and invoice_prompt when a
// work card lands in Done with no transaction linked.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; cardId: string }> }) {
  const { id, cardId } = await params;
  return withBoard(req, id, async ({ pid, actor }) => {
    const body = await jsonBody(req);
    const ref = "column_id" in body ? body.column_id : body.column;
    if (ref === undefined || ref === null || ref === "") {
      throw new Board.BoardError(400, "invalid_field", "Send 'column_id' or 'column'.");
    }
    let position: number | null = null;
    if (body.position !== undefined && body.position !== null) {
      if (typeof body.position !== "number" || !Number.isInteger(body.position) || body.position < 0) {
        throw new Board.BoardError(400, "invalid_field", "'position' must be a whole number, 0 for the top.");
      }
      position = body.position;
    }
    return NextResponse.json(Board.moveCard(pid, cardIdParam(cardId), ref, position, actor));
  });
}
