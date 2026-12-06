import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser, getOwnedProject } from "@/lib/auth";
import { getBoard, seedPreview } from "@/lib/board";
import BoardClient from "./BoardClient";

export const metadata: Metadata = { title: "Board", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function BoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  if (!getOwnedProject(Number(id), user.id)) notFound();
  const board = getBoard(Number(id));
  const seedLines = seedPreview(Number(id));
  return <BoardClient board={board} seedLines={seedLines} />;
}
