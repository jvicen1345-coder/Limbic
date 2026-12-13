import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/session";
import { ProGate } from "@/components/pro/ProGate";
import { getActivePatients } from "@/app/actions/clinician-dashboard";
import { MovementAnalysisWorkspace } from "@/components/pro/movement-analysis/MovementAnalysisWorkspace";

export const metadata: Metadata = {
  title: "Movement Analysis",
};

/** Movement Analysis (/pro/movement-analysis): golf swing, squat and lift video
 *  analysis for LimbicPRO.
 *
 *  Gated like Force Lab. The analysis happens in the reader's browser (see
 *  components/pro/movement-analysis/MovementAnalysisWorkspace.tsx) and the clips are never
 *  uploaded; this page only supplies the clinician's active patients, so a session can be
 *  saved to one (app/actions/movement-analysis.ts). */
export default async function MovementAnalysisPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.isPro) {
    return (
      <div className="screen-pad">
        <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>Movement Analysis</h1>
        <p style={{ fontSize: 13, color: "var(--color-neutral-700)", margin: "0 0 16px" }}>
          Golf swing, squat, deadlift, row and bench video analysis: pose tracking, key positions, one fix with drills, and progress over
          time. Available with LimbicPRO.
        </p>
        <ProGate toolName="Movement Analysis" />
      </div>
    );
  }

  const patients = await getActivePatients();

  return (
    <div className="screen-pad mova-page page-enter">
      <MovementAnalysisWorkspace
        patients={patients.map((p) => ({ id: p.id, patientCode: p.patientCode, condition: p.condition }))}
      />
    </div>
  );
}
