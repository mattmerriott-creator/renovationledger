"use client";

// Shown when a deal reaches Closed (dragged on the pipeline or moved on the
// lead page): offers to push it straight into the renovation workflow.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { startRehabAction } from "@/lib/crm-actions";
import { Sheet } from "../projects/[id]/board/ui";

export default function StartRehabSheet({
  leadId,
  address,
  hasProject,
  onClose,
  onError,
}: {
  leadId: number;
  address: string;
  hasProject: boolean;
  onClose: () => void;
  onError: (msg: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    const r = await startRehabAction(leadId);
    setBusy(false);
    if (!r.ok) return onError(r.error);
    router.push(r.board_url);
  };
  return (
    <Sheet title="Deal closed — start the rehab?" onClose={onClose}>
      <p className="small secondary">
        Push <b>{address}</b> into the renovation workflow:{" "}
        {hasProject ? "its linked project" : "a new project (address, property facts, ARV, asking price as purchase price)"} goes Active with
        today as the start date, and its rehab board is ready for scope, phases and cards.
      </p>
      <button className="btn btn-primary" disabled={busy} onClick={start}>
        Start rehab → open board
      </button>
      <button className="btn btn-ghost" onClick={onClose}>
        Not yet
      </button>
    </Sheet>
  );
}
