"use server";

// Server actions behind the income analysis screen: the user must own the
// project and be on a paid plan.
import { revalidatePath } from "next/cache";
import { requireUser, getOwnedProject, canUseIncomeAnalysis } from "./auth";
import { TEMPLATES } from "./income-model";
import { deleteIncomeAnalysis, saveIncomeAnalysis, startIncomeAnalysis } from "./income";

type Result = { ok: true } | { ok: false; error: string };

async function guard(projectId: number): Promise<Result> {
  const user = await requireUser();
  if (!canUseIncomeAnalysis(user)) return { ok: false, error: "Income property analysis is a paid-plan feature." };
  if (!getOwnedProject(Number(projectId), user.id)) return { ok: false, error: "Project not found." };
  return { ok: true };
}

const refresh = (pid: number) => revalidatePath(`/projects/${pid}`, "layout");

export async function startIncomeAnalysisAction(projectId: number, template: string): Promise<Result> {
  const g = await guard(projectId);
  if (!g.ok) return g;
  if (!TEMPLATES.some((t) => t.key === template)) return { ok: false, error: "Pick a template." };
  startIncomeAnalysis(Number(projectId), template);
  refresh(projectId);
  return { ok: true };
}

export async function saveIncomeAnalysisAction(projectId: number, data: unknown): Promise<Result> {
  const g = await guard(projectId);
  if (!g.ok) return g;
  saveIncomeAnalysis(Number(projectId), data);
  refresh(projectId);
  return { ok: true };
}

export async function resetIncomeAnalysisAction(projectId: number): Promise<Result> {
  const g = await guard(projectId);
  if (!g.ok) return g;
  deleteIncomeAnalysis(Number(projectId));
  refresh(projectId);
  return { ok: true };
}
