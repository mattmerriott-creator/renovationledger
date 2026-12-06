import { NextRequest, NextResponse } from "next/server";
import * as Board from "@/lib/board";
import { withBoard, jsonBody } from "@/lib/board-api";

// Idempotent create-or-update. Matches an existing card by external_id first,
// then by budget_item_id (one card per budget line), so retries never
// duplicate. 201 when created, 200 when an existing card was updated.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withBoard(req, id, async ({ pid, actor }) => {
    const input = Board.parseCardInput(await jsonBody(req));
    const { card, created } = Board.upsertCard(pid, input, actor);
    return NextResponse.json({ card, created }, { status: created ? 201 : 200 });
  });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withBoard(req, id, ({ pid }) => {
    return NextResponse.json({ cards: Board.buildCardViews(pid) });
  });
}
