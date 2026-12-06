import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser, getOwnedProject } from "@/lib/auth";
import { getBoard, getCardDetail, getBudgetLines, invoiceCandidates, BoardError } from "@/lib/board";
import getDb from "@/lib/db";
import CardDetailClient from "./CardDetailClient";

export const metadata: Metadata = { title: "Card", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function CardPage({ params }: { params: Promise<{ id: string; cardId: string }> }) {
  const { id, cardId } = await params;
  const user = await requireUser();
  const pid = Number(id);
  if (!getOwnedProject(pid, user.id)) notFound();
  let detail;
  try {
    detail = getCardDetail(pid, Number(cardId));
  } catch (e) {
    if (e instanceof BoardError) notFound();
    throw e;
  }
  const board = getBoard(pid);
  const topLevel = new Set(
    (getDb().prepare("SELECT id FROM budget_items WHERE project_id = ? AND parent_id IS NULL").all(pid) as { id: number }[]).map((r) => r.id)
  );
  const taken = new Map(board.cards.filter((c) => c.budget_item_id).map((c) => [c.budget_item_id!, c.id]));
  const lines = getBudgetLines(pid)
    .filter((l) => topLevel.has(l.id))
    .map((l) => ({ id: l.id, category: l.category, budgeted: l.budgeted, taken_by: taken.get(l.id) ?? null }));
  const candidates = invoiceCandidates(pid, detail.card.id).map((t) => ({
    id: t.id,
    vendor: t.vendor,
    tx_date: t.tx_date,
    category: t.category,
    amount: t.amount,
  }));
  return <CardDetailClient board={board} detail={detail} lines={lines} candidates={candidates} />;
}
