"use server";

// Server actions behind the CRM screens. Each checks the logged-in user is on
// a paid plan, then calls the same lib/crm.ts functions the API and MCP
// server use. They return { ok: false, error } instead of throwing so the
// screens can show the message in place.

import { revalidatePath } from "next/cache";
import { requireUser, canUseCrm } from "./auth";
import * as C from "./crm";

export type CrmActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; code: string };

async function run<T extends object>(fn: (userId: number) => T | Promise<T>): Promise<CrmActionResult<T>> {
  const user = await requireUser();
  if (!canUseCrm(user)) return { ok: false, error: "The CRM is a paid-plan feature.", code: "plan_required" };
  try {
    const out = await fn(user.id);
    revalidatePath("/crm", "layout");
    return { ok: true, ...out };
  } catch (e) {
    if (e instanceof C.CrmError) return { ok: false, error: e.message, code: e.code };
    throw e;
  }
}

const U = C.CRM_USER_ACTOR;

export async function createLeadAction(data: Record<string, unknown>) {
  return run((uid) => ({ leadId: C.createLead(uid, C.parseLeadInput(data), U).lead.id }));
}

export async function updateLeadAction(leadId: number, data: Record<string, unknown>) {
  return run((uid) => {
    C.updateLead(uid, leadId, C.parseLeadInput(data), U);
    return {};
  });
}

export async function moveLeadAction(leadId: number, stage: string, position?: number) {
  return run((uid) => {
    C.moveLead(uid, leadId, stage, position, U);
    return {};
  });
}

export async function addLeadNoteAction(leadId: number, body: string) {
  return run((uid) => {
    C.addLeadNote(uid, leadId, body, U);
    return {};
  });
}

export async function deleteLeadAction(leadId: number) {
  return run((uid) => {
    C.deleteLead(uid, leadId);
    return {};
  });
}

export async function convertLeadAction(leadId: number) {
  return run((uid) => C.convertLeadToProject(uid, leadId, U));
}

// Close the deal (if needed) and push it into the renovation workflow.
export async function startRehabAction(leadId: number) {
  const r = await run((uid) => {
    const out = C.startRehabFromLead(uid, leadId, U);
    return { project_id: out.project_id, board_url: out.board_url, created: out.created };
  });
  if (r.ok) {
    revalidatePath("/boards");
    revalidatePath("/dashboard");
  }
  return r;
}
