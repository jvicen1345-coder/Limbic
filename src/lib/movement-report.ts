/** Movement Analysis across movements: which movements exist, what each measures, and one
 *  report shape for all of them (lib/movement-types.ts). The golf swing keeps its own
 *  analyzer (lib/movement-analysis.ts) and is adapted here; squats come from
 *  lib/squat-analysis.ts and the lifts from lib/lift-analysis.ts, already in the shared shape.
 *
 *  Also the multi-clip pieces: summarizing several clips of one session, picking the
 *  session's fix, and turning drills into home-program exercises. Client-safe. */

import { analyzeSwing, detectKeyFrames as detectGolfKeyFrames, type PoseFrame } from "./movement-analysis";
import { knowledge, type KnowledgeItem } from "./golf-knowledge";
import {
  analyzeSingleLegSquat,
  analyzeSquatFront,
  analyzeSquatSide,
  detectSquatKeyFrames,
} from "./squat-analysis";
import {
  analyzeBenchPress,
  analyzeCableRow,
  analyzeDeadlift,
  detectBenchKeyFrames,
  detectDeadliftKeyFrames,
  detectRowKeyFrames,
} from "./lift-analysis";
import type { HepTemplateExercise } from "./hep-templates";
import type { MetricDef, MovementKind, MovementReport, ReferenceNote, ReportDrill, ReportFix } from "./movement-types";

export interface MovementSettings {
  movement: MovementKind;
  view: string;
  /** Golf: handedness. Single-leg squat: stance leg. Unused for the others. */
  side: "left" | "right";
  heightInches: number;
  slowMotion: boolean;
}

interface MovementDef {
  label: string;
  views: { value: string; label: string }[];
  side?: { label: string; options: { value: "left" | "right"; label: string }[] };
  /** Result tags for each clip: what the ball did, or how the rep felt. */
  outcomes: string[];
  checklist: string[];
}

export const MOVEMENTS: Record<MovementKind, MovementDef> = {
  golf: {
    label: "Golf swing",
    views: [
      { value: "down-the-line", label: "Down the line" },
      { value: "face-on", label: "Face on" },
    ],
    side: {
      label: "Swings",
      options: [
        { value: "right", label: "Right-handed" },
        { value: "left", label: "Left-handed" },
      ],
    },
    outcomes: ["Pure", "Push", "Pull", "Slice", "Hook", "Thin", "Fat", "Top"],
    checklist: [
      "Tripod at hip height. Down the line: behind the hands, pointed at the target. Face on: square to the chest.",
      "Alone in frame, whole body and club in shot, in good light. Fitted clothes help the knee and hip points.",
      "Normal speed for tempo, 240 fps slo-mo for positions. Trim to 3–10 seconds around the swing.",
      "Several swings from the same spot, tagged with what each ball did.",
    ],
  },
  squat: {
    label: "Squat",
    views: [
      { value: "side", label: "Side" },
      { value: "front", label: "Front" },
    ],
    outcomes: ["Comfortable", "Effortful", "Painful"],
    checklist: [
      "Tripod at hip height, 3–4 metres away, whole body in frame with the feet visible.",
      "Side view: camera square to the side. Front view: square to the front, feet in the same spot each time.",
      "Shorts or fitted leggings, shoes off or flat shoes, good light.",
      "Three to five slow reps per clip; the deepest one is analyzed.",
    ],
  },
  "single-leg-squat": {
    label: "Single-leg squat",
    views: [{ value: "front", label: "Front" }],
    side: {
      label: "Stance leg",
      options: [
        { value: "right", label: "Right" },
        { value: "left", label: "Left" },
      ],
    },
    outcomes: ["Comfortable", "Effortful", "Painful"],
    checklist: [
      "Front view only: tripod at knee-to-hip height, square to the person, the whole body in frame.",
      "Shorts or fitted leggings so the knee is easy to see, good light.",
      "Arms crossed or on the hips, three to five slow reps, then film the other leg to compare.",
      "Pick the stance leg above before analyzing.",
    ],
  },
  deadlift: {
    label: "Deadlift",
    views: [{ value: "side", label: "Side" }],
    outcomes: ["Smooth", "Grindy", "Painful"],
    checklist: [
      "Side view only: tripod at hip height, square to the bar, 3–4 metres away, the whole body and the plates in frame.",
      "Film the side nearer the camera with nothing in front of it, in good light. Fitted clothes help the hip and knee points.",
      "One to three reps per clip, normal speed; the highest lockout and the pull before it are analyzed.",
      "Look at the start still yourself for back rounding: it isn't measured.",
    ],
  },
  "cable-row": {
    label: "Cable row",
    views: [{ value: "side", label: "Side" }],
    outcomes: ["Smooth", "Grindy", "Painful"],
    checklist: [
      "Side view only: tripod at shoulder height when seated, square to the machine, the whole body and the handle in frame.",
      "Film the arm nearer the camera; the far arm is hidden behind the body.",
      "Three to five reps per clip at a steady pace; the rep with the hands closest to the body is analyzed.",
      "Same seat, foot position and weight between sessions so the numbers compare.",
    ],
  },
  "bench-press": {
    label: "Bench press",
    views: [{ value: "side", label: "Side" }],
    outcomes: ["Smooth", "Grindy", "Painful"],
    checklist: [
      "Side view only: tripod at bench height, square to the bench, 2–3 metres away, from the head to the feet in frame.",
      "Film the arm nearer the camera, with the rack uprights not hiding the shoulder or the bar.",
      "Three to five reps per clip; the deepest rep is analyzed.",
      "Elbow flare and grip width need a camera at the head end; they are not measured from the side.",
    ],
  },
};

const DEG = "°";
const IN = '"';

export function metricDefs(movement: MovementKind, view: string): MetricDef[] {
  if (movement === "golf") {
    const common: MetricDef[] = [
      { key: "headTop", label: "Head movement at the top", unit: IN, digits: 1, lowerIsBetter: true },
      { key: "headImpact", label: "Head movement at impact", unit: IN, digits: 1, lowerIsBetter: true },
      { key: "heelImpact", label: "Trail heel lift at impact", unit: IN, digits: 1, lowerIsBetter: true },
      { key: "tempo", label: "Tempo", unit: ":1", digits: 1 },
    ];
    return view === "face-on"
      ? [{ key: "sideBend", label: "Trunk side-bend at impact", unit: DEG, digits: 0 }, ...common]
      : [
          { key: "postureLost", label: "Spine tilt lost by impact", unit: DEG, digits: 0, lowerIsBetter: true },
          { key: "kneeAddress", label: "Knee flex at address", unit: DEG, digits: 0 },
          ...common,
        ];
  }
  if (movement === "squat") {
    return view === "front"
      ? [
          { key: "valgusLeft", label: "Left knee angle (FPPA)", unit: DEG, digits: 0, lowerIsBetter: true },
          { key: "valgusRight", label: "Right knee angle (FPPA)", unit: DEG, digits: 0, lowerIsBetter: true },
          { key: "hipShift", label: "Hip shift (+ left)", unit: IN, digits: 1 },
        ]
      : [
          { key: "depth", label: "Hip below knee", unit: IN, digits: 1 },
          { key: "kneeFlex", label: "Knee flexion at the bottom", unit: DEG, digits: 0 },
          { key: "trunkShin", label: "Trunk lean past the shin", unit: DEG, digits: 0, lowerIsBetter: true },
          { key: "heelLift", label: "Heel lift", unit: IN, digits: 1, lowerIsBetter: true },
        ];
  }
  if (movement === "deadlift") {
    return [
      { key: "hipShoot", label: "Hips rise ahead of shoulders", unit: IN, digits: 1, lowerIsBetter: true },
      { key: "barDrift", label: "Bar drift from mid-foot", unit: IN, digits: 1, lowerIsBetter: true },
      { key: "lockoutLean", label: "Lean back at lockout", unit: DEG, digits: 0, lowerIsBetter: true },
      { key: "lockoutHip", label: "Hip angle at lockout", unit: DEG, digits: 0 },
      { key: "startBack", label: "Back angle at the start", unit: DEG, digits: 0 },
    ];
  }
  if (movement === "cable-row") {
    return [
      { key: "trunkSwing", label: "Trunk swing", unit: DEG, digits: 0, lowerIsBetter: true },
      { key: "leanBack", label: "Lean back at the pull", unit: DEG, digits: 0, lowerIsBetter: true },
      { key: "shrug", label: "Shoulder shrug", unit: IN, digits: 1, lowerIsBetter: true },
      { key: "elbowTravel", label: "Elbow behind the shoulder", unit: IN, digits: 1 },
    ];
  }
  if (movement === "bench-press") {
    return [
      { key: "touchPoint", label: "Touch point below the shoulder", unit: IN, digits: 1 },
      { key: "forearm", label: "Forearm off vertical", unit: DEG, digits: 0, lowerIsBetter: true },
      { key: "lockoutOffset", label: "Lockout from over the shoulder", unit: IN, digits: 1 },
      { key: "hipLift", label: "Hip lift", unit: IN, digits: 1, lowerIsBetter: true },
      { key: "elbowBottom", label: "Elbow angle at the bottom", unit: DEG, digits: 0 },
    ];
  }
  return [
    { key: "valgus", label: "Stance knee angle (FPPA)", unit: DEG, digits: 0, lowerIsBetter: true },
    { key: "pelvicDrop", label: "Pelvic drop", unit: DEG, digits: 0, lowerIsBetter: true },
    { key: "trunkLean", label: "Trunk lean", unit: DEG, digits: 0, lowerIsBetter: true },
  ];
}

export function detectKeyFramesFor(
  settings: MovementSettings,
  frames: PoseFrame[],
  height: number,
  width: number,
): Record<string, number> {
  if (settings.movement === "golf") return { ...detectGolfKeyFrames(frames, height) };
  if (settings.movement === "deadlift") return { ...detectDeadliftKeyFrames(frames, width, height) };
  if (settings.movement === "cable-row") return { ...detectRowKeyFrames(frames, width, height) };
  if (settings.movement === "bench-press") return { ...detectBenchKeyFrames(frames, width, height) };
  return { ...detectSquatKeyFrames(frames, height) };
}

const note = (k: KnowledgeItem): ReferenceNote => ({ title: k.title, points: k.points, cite: k.cite });

const fmt = (n: number | null | undefined, digits = 1) => (n != null && Number.isFinite(n) ? n.toFixed(digits) : "–");

export function buildReport(
  settings: MovementSettings,
  frames: PoseFrame[],
  size: { w: number; h: number },
  keyFrames: Record<string, number>,
): MovementReport {
  const base = { frames, width: size.w, height: size.h, heightInches: settings.heightInches };
  if (settings.movement === "squat") {
    const kf = { start: keyFrames.start, bottom: keyFrames.bottom, finish: keyFrames.finish };
    return settings.view === "front" ? analyzeSquatFront(base, kf) : analyzeSquatSide(base, kf);
  }
  if (settings.movement === "deadlift") {
    return analyzeDeadlift(base, { start: keyFrames.start, knee: keyFrames.knee, lockout: keyFrames.lockout });
  }
  if (settings.movement === "cable-row") {
    return analyzeCableRow(base, { reach: keyFrames.reach, pull: keyFrames.pull, return: keyFrames.return });
  }
  if (settings.movement === "bench-press") {
    return analyzeBenchPress(base, { start: keyFrames.start, bottom: keyFrames.bottom, lockout: keyFrames.lockout });
  }
  if (settings.movement === "single-leg-squat") {
    return analyzeSingleLegSquat(
      { ...base, stance: settings.side },
      { start: keyFrames.start, bottom: keyFrames.bottom, finish: keyFrames.finish },
    );
  }

  const view = settings.view === "face-on" ? "face-on" : "down-the-line";
  const r = analyzeSwing(
    { ...base, handedness: settings.side, view, slowMotion: settings.slowMotion },
    { address: keyFrames.address, top: keyFrames.top, impact: keyFrames.impact, finish: keyFrames.finish },
  );
  const { address, top, impact } = r.positions;
  const metrics: Record<string, number | null> = {
    postureLost: view === "down-the-line" && address && impact ? address.spineTilt - impact.spineTilt : null,
    sideBend: view === "face-on" && impact ? impact.spineTilt : null,
    kneeAddress: view === "down-the-line" && address ? address.trailKneeFlex : null,
    headTop: top?.headTotal ?? null,
    headImpact: impact?.headTotal ?? null,
    heelImpact: impact?.trailHeelLift ?? null,
    tempo: r.tempo?.ratio ?? null,
  };
  const fix: ReportFix = {
    id: r.fix.id,
    title: r.fix.title,
    why: r.fix.why,
    drills: r.fix.drills,
    screen: r.fix.screen,
    references: r.fix.knowledge.map((k) => note(knowledge(k))),
  };
  return {
    movement: "golf",
    keyFrames: [
      { key: "address", label: "Address", index: r.keyFrames.address },
      { key: "top", label: "Top", index: r.keyFrames.top },
      { key: "impact", label: "Impact", index: r.keyFrames.impact },
    ],
    stats: [
      view === "face-on"
        ? { label: "trunk side-bend at impact", value: `${fmt(metrics.sideBend, 0)}°` }
        : { label: "spine tilt lost by impact", value: `${fmt(metrics.postureLost, 0)}°` },
      { label: "head movement at the top", value: `${fmt(metrics.headTop)}"` },
      { label: "trail heel lift at impact", value: `${fmt(metrics.heelImpact)}"` },
    ],
    findings: [
      ...r.findings.map((f) => ({ ...f, reference: note(knowledge(f.knowledge)) })),
      {
        id: "tempo",
        label: "Tempo",
        value: r.tempo ? `${fmt(r.tempo.ratio)} : 1` : "–",
        ok: null,
        detail: r.tempo
          ? `Backswing ${fmt(r.tempo.backswing, 2)}s, downswing ${fmt(r.tempo.downswing, 2)}s. Tour players average about 3 : 1.`
          : "Not timed: film at normal speed (not slo-mo) to measure it.",
      },
    ],
    fix,
    metrics,
    coverage: r.coverage,
  };
}

/* ── Several clips in one session ─────────────────────────────────────────────────────── */

export interface MetricSummary {
  mean: number;
  sd: number;
  min: number;
  max: number;
  n: number;
}

export function summarizeMetrics(reports: MovementReport[], defs: MetricDef[]): Record<string, MetricSummary | null> {
  const out: Record<string, MetricSummary | null> = {};
  for (const d of defs) {
    const vals = reports.map((r) => r.metrics[d.key]).filter((v): v is number => v != null && Number.isFinite(v));
    if (vals.length === 0) {
      out[d.key] = null;
      continue;
    }
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = vals.length > 1 ? Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1)) : 0;
    out[d.key] = { mean, sd, min: Math.min(...vals), max: Math.max(...vals), n: vals.length };
  }
  return out;
}

/** How many clips flagged each finding, in the order the findings first appear. */
export function flagCounts(reports: MovementReport[]): { id: string; label: string; flagged: number; n: number }[] {
  const out: { id: string; label: string; flagged: number; n: number }[] = [];
  for (const r of reports) {
    for (const f of r.findings) {
      if (f.ok === null) continue;
      let row = out.find((x) => x.id === f.id);
      if (!row) {
        row = { id: f.id, label: f.label, flagged: 0, n: 0 };
        out.push(row);
      }
      row.n++;
      if (f.ok === false) row.flagged++;
    }
  }
  return out;
}

/** The session's one fix: the fault flagged in the most clips, so a single bad swing doesn't
 *  set the plan. Ties go to the fault found first; with nothing flagged, the first clip's. */
export function sessionFix(reports: MovementReport[]): ReportFix | null {
  if (reports.length === 0) return null;
  const counts = new Map<string, { n: number; fix: ReportFix }>();
  for (const r of reports) {
    if (r.fix.id === "none") continue;
    const c = counts.get(r.fix.id);
    if (c) c.n++;
    else counts.set(r.fix.id, { n: 1, fix: r.fix });
  }
  let best: { n: number; fix: ReportFix } | null = null;
  for (const c of counts.values()) if (!best || c.n > best.n) best = c;
  return best?.fix ?? reports[0].fix;
}

/* ── Drills into a home program ───────────────────────────────────────────────────────── */

/** "3 sets of 10" → sets 3, reps 10. Anything else keeps the whole dose as the reps text. */
export function parseDose(dose: string): { sets: string; reps: string } {
  const sets = dose.match(/^(\d+)\s+(?:sets|holds)\s+of\s+(.+)$/i);
  if (sets) return { sets: sets[1], reps: sets[2] };
  const reps = dose.match(/^(\d+)\s+reps?$/i);
  if (reps) return { sets: "1", reps: reps[1] };
  return { sets: "1", reps: dose };
}

export function drillsToHep(drills: ReportDrill[]): HepTemplateExercise[] {
  return drills.map((d) => {
    const { sets, reps } = parseDose(d.dose);
    return {
      name: d.name,
      sets,
      reps,
      weight: "",
      frequency: "",
      hold: "",
      equipment: "",
      notes: d.how,
      imageUrl: "",
      videoUrl: "",
    };
  });
}
