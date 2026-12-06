"use server";

// Server actions behind the board screens. Each one checks the logged-in
// user owns the project, then calls the same lib/board.ts rules the API uses.
// They return { ok: false, error } instead of throwing, so the screens can
// show the message (gate blocked, cycle, etc.) in place.

import { revalidatePath } from "next/cache";
import getDb from "./db";
import { requireUser, getOwnedProject } from "./auth";
import { saveUpload } from "./files";
import * as B from "./board";

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; code: string; details?: unknown };

async function owned(projectId: number) {
  const user = await requireUser();
  const project = getOwnedProject(Number(projectId), user.id);
  if (!project) throw new B.BoardError(404, "not_found", "Project not found.");
  return { user, projectId: Number(projectId) };
}

async function run<T extends object>(projectId: number, fn: (ctx: { userId: number; projectId: number }) => T | Promise<T>): Promise<ActionResult<T>> {
  try {
    const { user, projectId: pid } = await owned(projectId);
    const out = await fn({ userId: user.id, projectId: pid });
    revalidatePath(`/projects/${pid}/board`, "layout");
    revalidatePath("/boards");
    return { ok: true, ...out };
  } catch (e) {
    if (e instanceof B.BoardError) return { ok: false, error: e.message, code: e.code, details: e.details };
    throw e;
  }
}

const U = B.USER_ACTOR;

// ---------- Cards ----------

export async function createCardAction(projectId: number, data: Record<string, unknown>) {
  return run(projectId, ({ projectId: pid }) => {
    const input = B.parseCardInput(data);
    const r = B.upsertCard(pid, input, U);
    return { cardId: r.card.id, created: r.created };
  });
}

export async function updateCardAction(projectId: number, cardId: number, data: Record<string, unknown>) {
  return run(projectId, ({ projectId: pid }) => {
    B.updateCard(pid, cardId, B.parseCardInput(data), U);
    return {};
  });
}

export async function deleteCardAction(projectId: number, cardId: number) {
  return run(projectId, ({ projectId: pid }) => {
    B.deleteCard(pid, cardId);
    return {};
  });
}

export async function moveCardAction(projectId: number, cardId: number, columnId: number, position: number | null) {
  return run(projectId, ({ projectId: pid }) => {
    const r = B.moveCard(pid, cardId, columnId, position, U);
    return { warnings: r.warnings, invoicePrompt: r.invoice_prompt };
  });
}

export async function addNoteAction(projectId: number, cardId: number, body: string) {
  return run(projectId, ({ projectId: pid }) => {
    B.addNote(pid, cardId, body, U);
    return {};
  });
}

export async function addCardPhotosAction(projectId: number, cardId: number, fd: FormData) {
  return run(projectId, async ({ projectId: pid }) => {
    const kind = fd.get("kind") === "after" ? "after" : "before";
    const caption = String(fd.get("caption") ?? "").trim();
    const files = fd.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new B.BoardError(400, "invalid_field", "Choose at least one photo.");
    let added = 0;
    for (const f of files) {
      const saved = await saveUpload(f, pid);
      if (!saved) throw new B.BoardError(400, "invalid_file", `${f.name}: photos must be JPG, PNG, WebP, HEIC or GIF, up to 15 MB.`);
      B.addCardPhoto(pid, cardId, { filename: saved, original_name: f.name }, kind, caption, U);
      added++;
    }
    return { added };
  });
}

export async function addDependencyAction(projectId: number, cardId: number, dependsOnId: number) {
  return run(projectId, ({ projectId: pid }) => {
    B.addDependency(pid, cardId, dependsOnId, U);
    return {};
  });
}

export async function removeDependencyAction(projectId: number, cardId: number, dependsOnId: number) {
  return run(projectId, ({ projectId: pid }) => {
    B.removeDependency(pid, cardId, dependsOnId, U);
    return {};
  });
}

export async function invoiceCandidatesAction(projectId: number, cardId: number) {
  return run(projectId, ({ projectId: pid }) => ({
    transactions: B.invoiceCandidates(pid, cardId).map((t) => ({
      id: t.id,
      vendor: t.vendor,
      tx_date: t.tx_date,
      description: t.description,
      category: t.category,
      amount: t.amount,
    })),
  }));
}

export async function linkTransactionAction(projectId: number, cardId: number, transactionId: number) {
  return run(projectId, ({ projectId: pid }) => {
    B.linkTransaction(pid, cardId, transactionId, U);
    return {};
  });
}

export async function unlinkTransactionAction(projectId: number, cardId: number, transactionId: number) {
  return run(projectId, ({ projectId: pid }) => {
    B.unlinkTransaction(pid, cardId, transactionId, U);
    return {};
  });
}

export async function dismissInvoiceAction(projectId: number, cardId: number) {
  return run(projectId, ({ projectId: pid }) => {
    B.dismissInvoicePrompt(pid, cardId);
    return {};
  });
}

export async function addChecklistItemAction(projectId: number, cardId: number, body: string) {
  return run(projectId, ({ projectId: pid }) => {
    B.addChecklistItem(pid, cardId, body, U);
    return {};
  });
}

export async function setChecklistDoneAction(projectId: number, cardId: number, itemId: number, done: boolean) {
  return run(projectId, ({ projectId: pid }) => {
    B.setChecklistItemDone(pid, cardId, itemId, done, U);
    return {};
  });
}

export async function deleteChecklistItemAction(projectId: number, cardId: number, itemId: number) {
  return run(projectId, ({ projectId: pid }) => {
    B.deleteChecklistItem(pid, cardId, itemId);
    return {};
  });
}

// ---------- Seeding, phases, template ----------

export async function seedFromBudgetAction(projectId: number, picks: { budget_item_id: number; phase: number | null }[]) {
  return run(projectId, ({ projectId: pid }) => B.seedFromBudget(pid, picks, U));
}

export async function saveScopeAction(
  projectId: number,
  data: { scope_summary: string; active: number[]; current_phase: number | null }
) {
  return run(projectId, ({ projectId: pid }) => {
    getDb().prepare("UPDATE projects SET scope_summary = ? WHERE id = ?").run(data.scope_summary.slice(0, 4000), pid);
    B.setPhases(pid, data.active, U);
    B.setCurrentPhase(pid, data.current_phase, U);
    return {};
  });
}

export async function setPermitFlagsAction(
  projectId: number,
  phase: number,
  flags: { permit_needed: boolean | null; inspection_needed: boolean | null }
) {
  return run(projectId, ({ projectId: pid }) => {
    B.setPermitFlags(pid, phase, flags, U);
    return {};
  });
}

export async function setGatesAction(projectId: number, enabled: boolean) {
  return run(projectId, ({ projectId: pid }) => {
    B.setGates(pid, enabled);
    return {};
  });
}

export async function applyTemplateAction(projectId: number) {
  return run(projectId, ({ projectId: pid, userId }) => B.applyTemplate(pid, userId, U));
}

// ---------- Columns ----------

export async function addColumnAction(projectId: number, name: string) {
  return run(projectId, ({ projectId: pid }) => {
    B.addColumn(pid, name);
    return {};
  });
}

export async function renameColumnAction(projectId: number, columnId: number, name: string) {
  return run(projectId, ({ projectId: pid }) => {
    B.renameColumn(pid, columnId, name);
    return {};
  });
}

export async function shiftColumnAction(projectId: number, columnId: number, dir: -1 | 1) {
  return run(projectId, ({ projectId: pid }) => {
    B.shiftColumn(pid, columnId, dir);
    return {};
  });
}

export async function archiveColumnAction(projectId: number, columnId: number) {
  return run(projectId, ({ projectId: pid }) => {
    B.archiveColumn(pid, columnId);
    return {};
  });
}

export async function restoreColumnAction(projectId: number, columnId: number) {
  return run(projectId, ({ projectId: pid }) => {
    B.restoreColumn(pid, columnId);
    return {};
  });
}

// ---------- Account phase template ----------

export async function saveTemplateItemAction(data: { id?: number; phase: number; title: string; checklist: string }) {
  const user = await requireUser();
  try {
    B.saveTemplateItem(user.id, { id: data.id, phase: data.phase, title: data.title, checklist: data.checklist.split("\n") });
    revalidatePath("/boards/templates");
    return { ok: true as const };
  } catch (e) {
    if (e instanceof B.BoardError) return { ok: false as const, error: e.message, code: e.code };
    throw e;
  }
}

export async function deleteTemplateItemAction(id: number) {
  const user = await requireUser();
  B.deleteTemplateItem(user.id, id);
  revalidatePath("/boards/templates");
  return { ok: true as const };
}
