// Analysis tab for commercial (income) projects: paid-plan gate, template
// picker on first visit, then the editable analysis.
import { canUseIncomeAnalysis } from "@/lib/auth";
import { User } from "@/lib/db";
import { getIncomeAnalysis, incomeContext } from "@/lib/income";
import IncomeAnalysisClient, { StartIncomeAnalysis } from "./IncomeAnalysisClient";

export default function IncomeAnalysisSection({ user, projectId, projectName = "" }: { user: User; projectId: number; projectName?: string }) {
  if (!canUseIncomeAnalysis(user)) {
    return (
      <div className="card" style={{ maxWidth: 680 }}>
        <div className="empty">
          <p style={{ fontWeight: 600, color: "var(--color-text-primary)", marginBottom: 6 }}>
            Income property analysis is a paid-plan feature.
          </p>
          <p className="small">
            Underwrite storage facilities, RV and mobile home parks and apartment buildings: unit mix, occupancy, NOI, debt, value,
            and investor returns. Upgrade your account to turn it on.
          </p>
        </div>
      </div>
    );
  }
  const analysis = getIncomeAnalysis(projectId);
  if (!analysis) return <StartIncomeAnalysis projectId={projectId} />;
  return <IncomeAnalysisClient key={projectId} projectId={projectId} projectName={projectName} initial={analysis} budgetTotal={incomeContext(projectId).budgetTotal} />;
}
