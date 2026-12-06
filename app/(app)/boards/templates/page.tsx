import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getTemplate } from "@/lib/board";
import { REHAB_PHASES } from "@/lib/phases";
import TemplateEditor from "./TemplateEditor";

export const metadata: Metadata = { title: "Phase template", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
  const user = await requireUser();
  const items = getTemplate(user.id);
  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/boards" className="small secondary">
            ‹ Boards
          </Link>
          <h1 className="h2">Phase template</h1>
          <p className="small secondary" style={{ marginTop: 4, maxWidth: 640 }}>
            Default cards and checklists for each phase, for your account. Applying the template to a project adds these cards only for the
            phases that are on, and never duplicates. Changing them here doesn&apos;t change cards already on a project.
          </p>
        </div>
      </div>
      <TemplateEditor phases={REHAB_PHASES} items={items} />
    </>
  );
}
