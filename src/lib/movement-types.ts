/** Shared shapes for Movement Analysis (/pro/movement-analysis): what every movement's
 *  analyzer returns, so the page, the saved sessions and the Patient Brief can treat a golf
 *  swing, a squat or a lift the same way. Types only, no logic. */

export type MovementKind = "golf" | "squat" | "single-leg-squat" | "deadlift" | "cable-row" | "bench-press";

/** A reference shown with a finding or fix: a knowledge-bank item, or a squat reference. */
export interface ReferenceNote {
  title: string;
  points: string[];
  cite?: string;
}

export interface ReportFinding {
  id: string;
  label: string;
  value: string;
  /** Within the reference, outside it, or null where there is no pass or fail. */
  ok: boolean | null;
  detail: string;
  reference?: ReferenceNote;
}

export interface ReportDrill {
  name: string;
  how: string;
  dose: string;
}

export interface ReportFix {
  /** Stable id of the fault the fix addresses ("none" when nothing was flagged); the
   *  mobility screen reads it to decide which screens matter. */
  id: string;
  title: string;
  why: string;
  drills: ReportDrill[];
  screen?: string;
  references: ReferenceNote[];
}

export interface KeyFrameSlot {
  key: string;
  label: string;
  index: number;
}

export interface MetricDef {
  key: string;
  label: string;
  unit: string;
  digits: number;
  /** Which way is better, for progress arrows. Undefined when neither is. */
  lowerIsBetter?: boolean;
}

export interface MovementReport {
  movement: MovementKind;
  /** The positions shown as stills, in order, with the frame each sits on. */
  keyFrames: KeyFrameSlot[];
  /** Three headline numbers. */
  stats: { label: string; value: string }[];
  findings: ReportFinding[];
  fix: ReportFix;
  /** Numeric values by MetricDef key, for multi-clip summaries, progress and comparison. */
  metrics: Record<string, number | null>;
  /** Share of sampled frames with a person found. */
  coverage: number;
}
