/** Squat and single-leg squat analysis from pose landmarks, for /pro/movement-analysis.
 *
 *  Same approach as the golf swing (lib/movement-analysis.ts): one phone camera, 2D angles,
 *  inches scaled from the person's height. A side camera sees depth and trunk-versus-shin
 *  angle; a front camera sees knee tracking (frontal plane projection angle), weight shift
 *  and, on one leg, pelvic drop and trunk lean. Nothing here claims what the other camera
 *  would see.
 *
 *  The thresholds are screening flags, labelled as such on the page, not diagnostic cut-offs:
 *  the useful read is one person's sides and sessions against each other. */

import {
  jointAngle,
  LM,
  scaleAtAddress,
  smooth,
  trunkTilt,
  type Landmark,
  type PoseFrame,
} from "./movement-analysis";
import type { MovementReport, ReferenceNote, ReportDrill, ReportFinding, ReportFix } from "./movement-types";

export type SquatView = "side" | "front";
export type LegSide = "left" | "right";

export interface SquatKeyFrames {
  start: number;
  bottom: number;
  finish: number;
}

export interface SquatInput {
  frames: PoseFrame[];
  width: number;
  height: number;
  heightInches: number;
}

export const SQUAT_FLAGS = {
  trunkShinDeg: 15,
  heelLiftIn: 0.5,
  valgusDeg: 10,
  valgusAsymmetryDeg: 5,
  hipShiftIn: 1,
  pelvicDropDeg: 5,
  trunkLeanDeg: 10,
} as const;

export const SQUAT_REFERENCES = {
  trunkShin: {
    title: "Trunk and shin angles",
    points: [
      "In a balanced squat the trunk and the shin stay roughly parallel at the bottom.",
      "A trunk leaning well past the shin, or heels coming up, often goes with limited ankle dorsiflexion. Raising the heels is a quick test of that.",
      "Depth here is the hip relative to the knee, from a side camera.",
    ],
  },
  fppa: {
    title: "Frontal plane projection angle (FPPA)",
    points: [
      "FPPA is the angle between the thigh and shank seen from the front. It stands in for dynamic knee valgus.",
      "2D FPPA from video is reliable between sessions, so it is most useful for tracking one person over time and comparing their sides.",
      "The screening flag used here is 10°, or more than 5° between sides.",
    ],
    cite: "Munro A, Herrington L, Carolan M. J Sport Rehabil. 2012.",
  },
  pelvis: {
    title: "Pelvic drop and trunk lean",
    points: [
      "On a single-leg squat the pelvis should stay level. The free side dropping suggests poor hip abductor control on the stance side.",
      "Leaning the trunk over the stance leg is a common way to make up for the same weakness.",
      "Screening flags used here: more than 5° of pelvic drop or 10° of trunk lean.",
    ],
  },
} satisfies Record<string, ReferenceNote>;

const DRILLS = {
  heelElevated: {
    name: "Heel-elevated goblet squat",
    how: "Heels on a 1-inch plate or wedge, a weight held at the chest. Sit straight down between the heels, chest tall.",
    dose: "3 sets of 8",
  },
  kneeToWall: {
    name: "Knee-to-wall ankle rocks",
    how: "Half-kneeling facing a wall, drive the front knee toward the wall over the second toe without the heel lifting.",
    dose: "2 sets of 10 each side",
  },
  boxSquat: {
    name: "Box squat",
    how: "Squat to a box at a depth you control, pause without relaxing, then stand.",
    dose: "3 sets of 8",
  },
  bandedSquat: {
    name: "Banded squat",
    how: "Mini band just above the knees. Keep tension on it so the knees track over the second and third toes.",
    dose: "3 sets of 10",
  },
  bandWalk: {
    name: "Lateral band walk",
    how: "Band around the ankles or above the knees, half squat, step sideways without the feet coming together.",
    dose: "3 sets of 10 steps each way",
  },
  stepDown: {
    name: "Mirror step-down",
    how: "Facing a mirror, step down slowly from a 4–6 inch box. Keep the knee over the second toe and the pelvis level.",
    dose: "3 sets of 8 each side",
  },
  sideLyingAbduction: {
    name: "Side-lying hip abduction",
    how: "Lying on your side, top leg slightly behind you, toes forward. Lift without rolling the pelvis back.",
    dose: "3 sets of 12 each side",
  },
  sidePlank: {
    name: "Side plank",
    how: "On the forearm and the side of the bottom foot (or knee), hips in line with the shoulders.",
    dose: "3 holds of 20–30 seconds each side",
  },
  mirrorSquat: {
    name: "Mirror squat",
    how: "Facing a mirror with a line on the floor between the feet, squat keeping the belt buckle over the line.",
    dose: "3 sets of 8",
  },
  tempoSquat: {
    name: "Tempo squat",
    how: "Three seconds down, a one-second pause at the bottom, then stand. Keeps the pattern you already have under control.",
    dose: "3 sets of 6",
  },
} satisfies Record<string, ReportDrill>;

export interface Pt {
  x: number;
  y: number;
}

const fmt = (n: number, digits = 0) => (Number.isFinite(n) ? n.toFixed(digits) : "–");

export function px(lm: Landmark, w: number, h: number): Pt {
  return { x: lm.x * w, y: lm.y * h };
}

export function mid(a: Pt, b: Pt): Pt {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Start, bottom and finish: the deepest hip position in the clip, and the most upright
 *  frames on either side of it. With several reps in one clip this picks the deepest. */
export function detectSquatKeyFrames(frames: PoseFrame[], height: number): SquatKeyFrames {
  const found = frames.map((f, i) => (f.landmarks ? i : -1)).filter((i) => i >= 0);
  if (found.length < 3) {
    const last = Math.max(0, frames.length - 1);
    return { start: 0, bottom: Math.floor(last / 2), finish: last };
  }
  const hips = smooth(
    frames.map((f) => (f.landmarks ? ((f.landmarks[LM.leftHip].y + f.landmarks[LM.rightHip].y) / 2) * height : null)),
    2,
  );
  let bottom = found[0];
  for (const i of found) if ((hips[i] as number) > (hips[bottom] as number)) bottom = i;
  let start = found[0];
  for (const i of found) {
    if (i >= bottom) break;
    if ((hips[i] as number) < (hips[start] as number)) start = i;
  }
  const after = found.filter((i) => i > bottom);
  let finish = after.length ? after[0] : bottom;
  for (const i of after) if ((hips[i] as number) < (hips[finish] as number)) finish = i;
  return { start, bottom, finish };
}

/** Frontal plane projection angle at the knee, degrees. Positive is valgus (the knee inside
 *  the hip-to-ankle line, toward the body's midline), negative is varus. */
export function fppa(hip: Pt, knee: Pt, ankle: Pt, midlineX: number): number {
  const deviation = 180 - jointAngle(hip, knee, ankle);
  const t = ankle.y === hip.y ? 0 : (knee.y - hip.y) / (ankle.y - hip.y);
  const lineX = hip.x + (ankle.x - hip.x) * t;
  const towardMidline = Math.sign(midlineX - lineX) || 1;
  return (knee.x - lineX) * towardMidline >= 0 ? deviation : -deviation;
}

/** The side of the body nearer a side camera: whichever hip, knee and ankle the model is
 *  more sure of across the clip. */
export function visibleSide(frames: PoseFrame[]): LegSide {
  let left = 0;
  let right = 0;
  for (const f of frames) {
    if (!f.landmarks) continue;
    for (const [l, r] of [
      [LM.leftHip, LM.rightHip],
      [LM.leftKnee, LM.rightKnee],
      [LM.leftAnkle, LM.rightAnkle],
    ]) {
      left += f.landmarks[l].visibility ?? 0;
      right += f.landmarks[r].visibility ?? 0;
    }
  }
  return left >= right ? "left" : "right";
}

export const sideIdx = (s: LegSide) =>
  s === "left"
    ? { shoulder: LM.leftShoulder, hip: LM.leftHip, knee: LM.leftKnee, ankle: LM.leftAnkle, heel: LM.leftHeel, toe: LM.leftFootIndex }
    : {
        shoulder: LM.rightShoulder,
        hip: LM.rightHip,
        knee: LM.rightKnee,
        ankle: LM.rightAnkle,
        heel: LM.rightHeel,
        toe: LM.rightFootIndex,
      };

function slots(kf: SquatKeyFrames) {
  return [
    { key: "start", label: "Start", index: kf.start },
    { key: "bottom", label: "Bottom", index: kf.bottom },
    { key: "finish", label: "Finish", index: kf.finish },
  ];
}

export function coverageOf(frames: PoseFrame[]) {
  return frames.length ? frames.filter((f) => f.landmarks).length / frames.length : 0;
}

/** Squat, side camera: depth, trunk versus shin, heel lift. */
export function analyzeSquatSide(input: SquatInput, keyFrames?: SquatKeyFrames): MovementReport {
  const { frames, width: w, height: h, heightInches } = input;
  const kf = keyFrames ?? detectSquatKeyFrames(frames, h);
  const startL = frames[kf.start]?.landmarks;
  const bottomL = frames[kf.bottom]?.landmarks;
  const s = sideIdx(visibleSide(frames));
  const findings: ReportFinding[] = [];
  const metrics: Record<string, number | null> = { kneeFlex: null, trunkShin: null, heelLift: null, depth: null };

  if (startL && bottomL) {
    const p = (lms: Landmark[], i: number) => px(lms[i], w, h);
    const ppi = scaleAtAddress(startL, w, h, heightInches);
    const inches = (v: number) => (ppi ? v / ppi : NaN);
    const hip = p(bottomL, s.hip);
    const knee = p(bottomL, s.knee);
    const ankle = p(bottomL, s.ankle);
    const kneeFlex = 180 - jointAngle(hip, knee, ankle);
    const hipFlex = 180 - jointAngle(p(bottomL, s.shoulder), hip, knee);
    const trunk = trunkTilt(hip, p(bottomL, s.shoulder));
    const shin = trunkTilt(ankle, knee);
    const trunkShin = trunk - shin;
    const depth = inches(hip.y - knee.y);
    const heelRise = (p(startL, s.heel).y - p(startL, s.toe).y) - (p(bottomL, s.heel).y - p(bottomL, s.toe).y);
    const heelLift = Math.max(0, inches(heelRise));
    Object.assign(metrics, { kneeFlex, trunkShin, heelLift, depth });

    findings.push({
      id: "depth",
      label: "Depth",
      value: depth >= 0 ? "Below parallel" : "Above parallel",
      ok: null,
      detail: `At the bottom the hip is ${fmt(Math.abs(depth), 1)}" ${depth >= 0 ? "below" : "above"} the knee, with ${fmt(
        kneeFlex,
      )}° of knee flexion and ${fmt(hipFlex)}° of hip flexion.`,
      reference: SQUAT_REFERENCES.trunkShin,
    });
    findings.push({
      id: "trunk-shin",
      label: "Trunk vs shin",
      value: `${fmt(trunkShin)}°`,
      ok: trunkShin <= SQUAT_FLAGS.trunkShinDeg,
      detail: `Trunk ${fmt(trunk)}° and shin ${fmt(shin)}° from vertical at the bottom. Within about ${
        SQUAT_FLAGS.trunkShinDeg
      }° of each other reads as balanced.`,
      reference: SQUAT_REFERENCES.trunkShin,
    });
    findings.push({
      id: "heel",
      label: "Heel lift",
      value: `${fmt(heelLift, 1)}"`,
      ok: !(heelLift > SQUAT_FLAGS.heelLiftIn),
      detail: `The heel rose ${fmt(heelLift, 1)}" relative to the toes by the bottom. Heels should stay down.`,
      reference: SQUAT_REFERENCES.trunkShin,
    });
  }

  const failed = (id: string) => findings.some((f) => f.id === id && f.ok === false);
  const fix: ReportFix =
    failed("heel") || failed("trunk-shin")
      ? {
          id: "squat-ankle",
          title: "Sit down between your heels",
          why: "The trunk tips forward or the heels come up to find depth, which usually means the ankles or hips are running out of room.",
          drills: [DRILLS.heelElevated, DRILLS.kneeToWall, DRILLS.boxSquat],
          screen:
            "Screen ankle dorsiflexion (knee-to-wall) on both sides and hip flexion. If a heel wedge fixes the pattern straight away, mobility is the likely limit; if not, coach it as technique and control.",
          references: [SQUAT_REFERENCES.trunkShin],
        }
      : {
          id: "none",
          title: "No major fault flagged",
          why: "Trunk and shin stay balanced and the heels stay down on this clip. Add load or tempo before changing the pattern.",
          drills: [DRILLS.tempoSquat, DRILLS.boxSquat],
          references: [SQUAT_REFERENCES.trunkShin],
        };

  return {
    movement: "squat",
    keyFrames: slots(kf),
    stats: [
      { label: "hip vs knee at the bottom", value: metrics.depth == null ? "–" : `${fmt(metrics.depth, 1)}"` },
      { label: "trunk lean past the shin", value: metrics.trunkShin == null ? "–" : `${fmt(metrics.trunkShin)}°` },
      { label: "heel lift", value: metrics.heelLift == null ? "–" : `${fmt(metrics.heelLift, 1)}"` },
    ],
    findings,
    fix,
    metrics,
    coverage: coverageOf(frames),
  };
}

/** Squat, front camera: knee tracking on each side and weight shift. */
export function analyzeSquatFront(input: SquatInput, keyFrames?: SquatKeyFrames): MovementReport {
  const { frames, width: w, height: h, heightInches } = input;
  const kf = keyFrames ?? detectSquatKeyFrames(frames, h);
  const startL = frames[kf.start]?.landmarks;
  const bottomL = frames[kf.bottom]?.landmarks;
  const findings: ReportFinding[] = [];
  const metrics: Record<string, number | null> = { valgusLeft: null, valgusRight: null, hipShift: null };

  if (startL && bottomL) {
    const p = (lms: Landmark[], i: number) => px(lms[i], w, h);
    const ppi = scaleAtAddress(startL, w, h, heightInches);
    const inches = (v: number) => (ppi ? v / ppi : NaN);
    const midX = mid(p(bottomL, LM.leftHip), p(bottomL, LM.rightHip)).x;
    const valgusLeft = fppa(p(bottomL, LM.leftHip), p(bottomL, LM.leftKnee), p(bottomL, LM.leftAnkle), midX);
    const valgusRight = fppa(p(bottomL, LM.rightHip), p(bottomL, LM.rightKnee), p(bottomL, LM.rightAnkle), midX);
    const offset = (lms: Landmark[]) =>
      mid(p(lms, LM.leftHip), p(lms, LM.rightHip)).x - mid(p(lms, LM.leftAnkle), p(lms, LM.rightAnkle)).x;
    // Facing the camera, the person's left is the image's right.
    const hipShift = inches(offset(bottomL) - offset(startL));
    Object.assign(metrics, { valgusLeft, valgusRight, hipShift });

    findings.push({
      id: "valgus",
      label: "Knee tracking",
      value: `L ${fmt(valgusLeft)}° · R ${fmt(valgusRight)}°`,
      ok:
        Math.max(valgusLeft, valgusRight) <= SQUAT_FLAGS.valgusDeg &&
        Math.abs(valgusLeft - valgusRight) <= SQUAT_FLAGS.valgusAsymmetryDeg,
      detail: `Frontal plane projection angle at the bottom: left ${fmt(valgusLeft)}°, right ${fmt(
        valgusRight,
      )}° (positive means the knee falls inside the hip-to-ankle line).`,
      reference: SQUAT_REFERENCES.fppa,
    });
    findings.push({
      id: "shift",
      label: "Weight shift",
      value: `${fmt(Math.abs(hipShift), 1)}" ${hipShift >= 0 ? "left" : "right"}`,
      ok: !(Math.abs(hipShift) > SQUAT_FLAGS.hipShiftIn),
      detail: `The hips moved ${fmt(Math.abs(hipShift), 1)}" toward the ${
        hipShift >= 0 ? "left" : "right"
      } side by the bottom, relative to the feet. More than about 1" is a shift worth looking at.`,
      reference: SQUAT_REFERENCES.fppa,
    });
  }

  const failed = (id: string) => findings.some((f) => f.id === id && f.ok === false);
  let fix: ReportFix;
  if (failed("valgus")) {
    fix = {
      id: "squat-valgus",
      title: "Keep your knees over your toes",
      why: "One or both knees fall inside the line from hip to ankle at the bottom, so the load shifts onto the inside of the knee.",
      drills: [DRILLS.bandedSquat, DRILLS.bandWalk, DRILLS.stepDown],
      screen:
        "Screen ankle dorsiflexion on both sides and hip abductor and external rotator strength (Force Lab can measure these). Limited dorsiflexion often shows up as the knee collapsing in.",
      references: [SQUAT_REFERENCES.fppa],
    };
  } else if (failed("shift")) {
    fix = {
      id: "squat-shift",
      title: "Sit down evenly",
      why: "The hips drift to one side on the way down, which usually means one side is avoiding load or running out of range.",
      drills: [DRILLS.mirrorSquat, DRILLS.stepDown, DRILLS.sidePlank],
      screen:
        "Compare ankle dorsiflexion and hip flexion and rotation side to side, and ask about pain on either side. A shift away from a painful or stiff side is common.",
      references: [SQUAT_REFERENCES.fppa],
    };
  } else {
    fix = {
      id: "none",
      title: "No major fault flagged",
      why: "The knees track over the feet and the hips stay centred on this clip.",
      drills: [DRILLS.tempoSquat, DRILLS.bandedSquat],
      references: [SQUAT_REFERENCES.fppa],
    };
  }

  return {
    movement: "squat",
    keyFrames: slots(kf),
    stats: [
      { label: "left knee angle (FPPA)", value: metrics.valgusLeft == null ? "–" : `${fmt(metrics.valgusLeft)}°` },
      { label: "right knee angle (FPPA)", value: metrics.valgusRight == null ? "–" : `${fmt(metrics.valgusRight)}°` },
      { label: "hip shift", value: metrics.hipShift == null ? "–" : `${fmt(Math.abs(metrics.hipShift), 1)}"` },
    ],
    findings,
    fix,
    metrics,
    coverage: coverageOf(frames),
  };
}

/** Single-leg squat, front camera: stance knee tracking, pelvic drop, trunk lean. */
export function analyzeSingleLegSquat(
  input: SquatInput & { stance: LegSide },
  keyFrames?: SquatKeyFrames,
): MovementReport {
  const { frames, width: w, height: h, stance } = input;
  const kf = keyFrames ?? detectSquatKeyFrames(frames, h);
  const startL = frames[kf.start]?.landmarks;
  const bottomL = frames[kf.bottom]?.landmarks;
  const s = sideIdx(stance);
  const other = sideIdx(stance === "left" ? "right" : "left");
  const findings: ReportFinding[] = [];
  const metrics: Record<string, number | null> = { valgus: null, pelvicDrop: null, trunkLean: null };

  if (startL && bottomL) {
    const p = (lms: Landmark[], i: number) => px(lms[i], w, h);
    const midX = mid(p(bottomL, LM.leftHip), p(bottomL, LM.rightHip)).x;
    const valgus = fppa(p(bottomL, s.hip), p(bottomL, s.knee), p(bottomL, s.ankle), midX);
    const tilt = (lms: Landmark[]) => {
      const a = p(lms, s.hip);
      const b = p(lms, other.hip);
      return (Math.atan2(b.y - a.y, Math.abs(b.x - a.x) || 1e-6) * 180) / Math.PI;
    };
    const pelvicDrop = tilt(bottomL) - tilt(startL);
    const trunkLean = trunkTilt(
      mid(p(bottomL, LM.leftHip), p(bottomL, LM.rightHip)),
      mid(p(bottomL, LM.leftShoulder), p(bottomL, LM.rightShoulder)),
    );
    Object.assign(metrics, { valgus, pelvicDrop, trunkLean });

    findings.push({
      id: "valgus",
      label: "Stance knee tracking",
      value: `${fmt(valgus)}°`,
      ok: valgus <= SQUAT_FLAGS.valgusDeg,
      detail: `Frontal plane projection angle of the ${stance} knee at the bottom: ${fmt(
        valgus,
      )}° (positive means the knee falls inside the hip-to-ankle line).`,
      reference: SQUAT_REFERENCES.fppa,
    });
    findings.push({
      id: "pelvic-drop",
      label: "Pelvic drop",
      value: `${fmt(pelvicDrop)}°`,
      ok: pelvicDrop <= SQUAT_FLAGS.pelvicDropDeg,
      detail: `The free (${stance === "left" ? "right" : "left"}) side of the pelvis dropped ${fmt(
        pelvicDrop,
      )}° from the start to the bottom.`,
      reference: SQUAT_REFERENCES.pelvis,
    });
    findings.push({
      id: "trunk-lean",
      label: "Trunk lean",
      value: `${fmt(trunkLean)}°`,
      ok: trunkLean <= SQUAT_FLAGS.trunkLeanDeg,
      detail: `The trunk leaned ${fmt(trunkLean)}° from vertical at the bottom.`,
      reference: SQUAT_REFERENCES.pelvis,
    });
  }

  const anyFailed = findings.some((f) => f.ok === false);
  const fix: ReportFix = anyFailed
    ? {
        id: "sls-control",
        title: `Control the ${stance} hip and knee over the foot`,
        why: "On one leg, the knee falls in, the pelvis drops or the trunk leans over the stance leg: signs the hip isn't controlling the leg yet.",
        drills: [DRILLS.sideLyingAbduction, DRILLS.sidePlank, DRILLS.stepDown],
        screen: `Test ${stance} hip abductor and external rotator strength against the other side (Force Lab can measure these), and screen ankle dorsiflexion. Ask about knee or hip pain on the stance side.`,
        references: [SQUAT_REFERENCES.pelvis, SQUAT_REFERENCES.fppa],
      }
    : {
        id: "none",
        title: "No major fault flagged",
        why: "The knee tracks over the foot, the pelvis stays level and the trunk stays upright on this clip. Test the other leg to compare.",
        drills: [DRILLS.stepDown, DRILLS.sidePlank],
        references: [SQUAT_REFERENCES.pelvis],
      };

  return {
    movement: "single-leg-squat",
    keyFrames: slots(kf),
    stats: [
      { label: `${stance} knee angle (FPPA)`, value: metrics.valgus == null ? "–" : `${fmt(metrics.valgus)}°` },
      { label: "pelvic drop", value: metrics.pelvicDrop == null ? "–" : `${fmt(metrics.pelvicDrop)}°` },
      { label: "trunk lean", value: metrics.trunkLean == null ? "–" : `${fmt(metrics.trunkLean)}°` },
    ],
    findings,
    fix,
    metrics,
    coverage: coverageOf(frames),
  };
}
