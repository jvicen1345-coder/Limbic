import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/session";
import { ProGate } from "@/components/pro/ProGate";
import { MovementAnalysisWorkspace } from "@/components/pro/movement-analysis/MovementAnalysisWorkspace";

export const metadata: Metadata = {
  title: "Movement Analysis",
};

/** Movement Analysis (/pro/movement-analysis): golf swing video analysis for LimbicPRO.
 *
 *  Gated like Force Lab. Everything past the gate happens in the reader's browser (see
 *  components/pro/movement-analysis/MovementAnalysisWorkspace.tsx): the clip is never
 *  uploaded and nothing is stored, so this page needs no server data and no Server Action. */
export default async function MovementAnalysisPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.isPro) {
    return (
      <div className="screen-pad">
        <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>Movement Analysis</h1>
        <p style={{ fontSize: 13, color: "var(--color-neutral-700)", margin: "0 0 16px" }}>
          Golf swing video analysis: pose tracking, key positions, and one fix with drills. Available with LimbicPRO.
        </p>
        <ProGate toolName="Movement Analysis" />
      </div>
    );
  }

  return (
    <div className="screen-pad mova-page page-enter">
      <MovementAnalysisWorkspace />
    </div>
  );
}
