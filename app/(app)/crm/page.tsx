import type { Metadata } from "next";
import { requireUser, canUseCrm } from "@/lib/auth";
import { getPipeline } from "@/lib/crm";
import CrmBoard from "./CrmBoard";

export const metadata: Metadata = { title: "CRM", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function CrmPage() {
  const user = await requireUser();
  if (!canUseCrm(user)) {
    return (
      <>
        <div className="page-head">
          <div>
            <div className="overline">Acquisitions</div>
            <h1 className="h2">Deal CRM</h1>
          </div>
        </div>
        <div className="card" style={{ maxWidth: 680 }}>
          <div className="empty">
            <p style={{ fontWeight: 600, color: "var(--color-text-primary)", marginBottom: 6 }}>The deal CRM is a paid-plan feature.</p>
            <p className="small">
              Track seller leads from first contact to closing — property details, contact, asking price and ARV — and let your AI
              assistant update the pipeline for you. Upgrade your account to turn it on.
            </p>
          </div>
        </div>
      </>
    );
  }
  return <CrmBoard pipeline={getPipeline(user.id)} />;
}
