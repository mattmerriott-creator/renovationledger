import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser, getOwnedProject } from "@/lib/auth";
import { Project } from "@/lib/db";
import { getBoard, getColumns, permitQuestions, suggestPhases } from "@/lib/board";
import SettingsClient from "./SettingsClient";

export const metadata: Metadata = { title: "Scope & phases", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function BoardSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const project = getOwnedProject(Number(id), user.id) as Project | undefined;
  if (!project) notFound();
  const pid = project.id;
  const board = getBoard(pid);
  const counts = new Map<number, number>();
  for (const c of board.cards) if (c.phase_id) counts.set(c.phase_id, (counts.get(c.phase_id) ?? 0) + 1);
  return (
    <SettingsClient
      projectId={pid}
      scopeSummary={project.scope_summary}
      phasesSet={board.project.phases_set}
      gates={board.project.phase_gates_enabled}
      explicitCurrent={board.project.current_phase_explicit}
      computedCurrent={board.current_phase?.number ?? null}
      phases={board.phases}
      suggestions={suggestPhases(pid)}
      cardCounts={Object.fromEntries(counts)}
      questions={permitQuestions(pid)}
      columns={getColumns(pid, true).map((c) => ({ ...c, cards: board.cards.filter((x) => x.column_id === c.id).length }))}
    />
  );
}
