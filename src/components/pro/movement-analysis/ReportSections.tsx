"use client";

import { GOLF_KNOWLEDGE, LECTURE_SOURCE } from "@/lib/golf-knowledge";
import { SQUAT_REFERENCES } from "@/lib/squat-analysis";
import { LIFT_REFERENCES } from "@/lib/lift-analysis";
import { MOVEMENTS } from "@/lib/movement-report";
import type { MovementKind, ReferenceNote, ReportFinding, ReportFix } from "@/lib/movement-types";

/** The read-only parts of a Movement Analysis report: findings, the fix with its drills, and
 *  the reference library for the movement. */

export function ReferenceDetails({ note, prefix = "Reference" }: { note: ReferenceNote; prefix?: string }) {
  return (
    <details className="mova-kb-note">
      <summary>
        {prefix}: {note.title}
      </summary>
      <ul>
        {note.points.map((pt) => (
          <li key={pt}>{pt}</li>
        ))}
      </ul>
      {note.cite && <p className="mova-kb-cite">{note.cite}</p>}
    </details>
  );
}

export function FindingsList({
  findings,
  movement,
  flagged,
}: {
  findings: ReportFinding[];
  movement: MovementKind;
  /** Per finding id, "2 of 5" when the session has several clips. */
  flagged?: Record<string, string>;
}) {
  const prefix = movement === "golf" ? "From the lecture" : "Reference";
  return (
    <ul className="mova-findings">
      {findings.map((f) => (
        <li key={f.id} className={f.ok === null ? "is-neutral" : f.ok ? "is-ok" : "is-bad"}>
          <div className="mova-finding-top">
            <b>{f.label}</b>
            <span>{f.value}</span>
          </div>
          <p>{f.detail}</p>
          {flagged?.[f.id] && <p className="mova-flagged">Flagged in {flagged[f.id]} clips</p>}
          {f.reference && <ReferenceDetails note={f.reference} prefix={prefix} />}
        </li>
      ))}
    </ul>
  );
}

export function FixSection({ fix, movement, clipNote }: { fix: ReportFix; movement: MovementKind; clipNote?: string }) {
  return (
    <section className="mova-section">
      <h2 className="mova-h2">The one fix: {fix.title}</h2>
      {clipNote && <p className="mova-fine">{clipNote}</p>}
      <p className="mova-why">{fix.why}</p>
      <ol className="mova-drills">
        {fix.drills.map((d) => (
          <li key={d.name}>
            <b>{d.name}</b> <span className="mova-dose">{d.dose}</span>
            <p>{d.how}</p>
          </li>
        ))}
      </ol>
      {fix.screen && (
        <div className="mova-screen">
          <b>Before coaching it as technique</b>
          <p>{fix.screen}</p>
        </div>
      )}
      <div className="mova-kb-related">
        {fix.references.map((r) => (
          <ReferenceDetails key={r.title} note={r} prefix={movement === "golf" ? "From the lecture" : "Reference"} />
        ))}
      </div>
    </section>
  );
}

const KNOWLEDGE_GROUPS = ["Phases", "Sequencing", "Load and injury"] as const;

export function ReferenceLibrary({ movement }: { movement: MovementKind }) {
  if (movement !== "golf") {
    const isSquat = movement === "squat" || movement === "single-leg-squat";
    const refs: ReferenceNote[] = isSquat
      ? Object.values(SQUAT_REFERENCES)
      : [
          movement === "deadlift"
            ? LIFT_REFERENCES.deadlift
            : movement === "cable-row"
              ? LIFT_REFERENCES.row
              : LIFT_REFERENCES.bench,
        ];
    return (
      <details className="card mova-section mova-kb mova-noprint">
        <summary>References: {isSquat ? "squats" : MOVEMENTS[movement].label.toLowerCase()}</summary>
        <p className="mova-fine">
          The angles and flags this analysis uses. They are screening flags for one camera, best used to compare one
          person&rsquo;s sides and sessions.
        </p>
        <div className="mova-kb-grid">
          {refs.map((k) => (
            <div key={k.title} className="mova-kb-card">
              <b>{k.title}</b>
              <ul>
                {k.points.map((pt) => (
                  <li key={pt}>{pt}</li>
                ))}
              </ul>
              {k.cite && <p className="mova-kb-cite">{k.cite}</p>}
            </div>
          ))}
        </div>
      </details>
    );
  }
  return (
    <details className="card mova-section mova-kb mova-noprint">
      <summary>Knowledge bank: the golf swing</summary>
      <p className="mova-fine">
        Reference values and clinical points used in this analysis, for a right-handed golfer (swap sides for a
        left-handed one). Items marked &ldquo;not measured&rdquo; need more than one phone camera.
      </p>
      {KNOWLEDGE_GROUPS.map((g) => (
        <div key={g} className="mova-kb-group">
          <h3>{g}</h3>
          <div className="mova-kb-grid">
            {GOLF_KNOWLEDGE.filter((k) => k.group === g).map((k) => (
              <div key={k.id} className="mova-kb-card">
                <b>
                  {k.title}
                  {k.notMeasured && <span className="mova-kb-tag">not measured</span>}
                </b>
                <ul>
                  {k.points.map((pt) => (
                    <li key={pt}>{pt}</li>
                  ))}
                </ul>
                {k.cite && <p className="mova-kb-cite">{k.cite}</p>}
              </div>
            ))}
          </div>
        </div>
      ))}
      <p className="mova-kb-cite">Source: {LECTURE_SOURCE}</p>
    </details>
  );
}
