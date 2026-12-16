import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireUser, canUseCrm } from "@/lib/auth";
import getDb from "@/lib/db";
import { CrmError, getLead } from "@/lib/crm";
import LeadDetail from "./LeadDetail";

export const metadata: Metadata = { title: "Lead", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function LeadPage({ params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params;
  const user = await requireUser();
  if (!canUseCrm(user)) redirect("/crm");
  const id = Number(leadId);
  if (!Number.isInteger(id) || id <= 0) notFound();
  try {
    const lead = getLead(user.id, id);
    const project = lead.project_id
      ? ((getDb().prepare("SELECT id, status FROM projects WHERE id = ? AND user_id = ?").get(lead.project_id, user.id) as
          | { id: number; status: string }
          | undefined) ?? null)
      : null;
    return <LeadDetail lead={lead} project={project} />;
  } catch (e) {
    if (e instanceof CrmError && e.status === 404) notFound();
    throw e;
  }
}
