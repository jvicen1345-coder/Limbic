import { test, expect } from "@playwright/test";
import { LM, type Landmark, type PoseFrame } from "../src/lib/movement-analysis";
import {
  analyzeSingleLegSquat,
  analyzeSquatFront,
  analyzeSquatSide,
  detectSquatKeyFrames,
  fppa,
} from "../src/lib/squat-analysis";
import { readScreen, relevantScreens, cleanScreen } from "../src/lib/mobility-screen";
import {
  buildReport,
  drillsToHep,
  metricDefs,
  parseDose,
  sessionFix,
  summarizeMetrics,
} from "../src/lib/movement-report";
import { validateSessionInput } from "../src/lib/movement-session";
import type { MovementReport } from "../src/lib/movement-types";

/** Pure-function checks for Movement Analysis beyond the golf swing: squat and single-leg
 *  squat measurements, the mobility screen read, the multi-clip summary, drills into a home
 *  program, and save validation. Synthetic poses on a 1000×1000 frame. */

const W = 1000;
const H = 1000;
const FPS = 30;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** 0 standing, 1 at the bottom (1.5s), back to 0 by 3s. */
const depthAt = (t: number) => Math.max(0, 1 - Math.abs(t - 1.5) / 1.5);

function blank(): Landmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
}

type Pose = Partial<Record<number, [number, number]>>;
function mix(a: Pose, b: Pose, k: number, vis?: (i: number) => number): Landmark[] {
  const lms = blank();
  for (const key of Object.keys(a)) {
    const i = Number(key);
    const [ax, ay] = a[i]!;
    const [bx, by] = b[i] ?? a[i]!;
    lms[i] = { x: lerp(ax, bx, k), y: lerp(ay, by, k), visibility: vis ? vis(i) : 0.9 };
  }
  return lms;
}
const clip = (a: Pose, b: Pose, vis?: (i: number) => number): PoseFrame[] =>
  Array.from({ length: 3 * FPS }, (_, i) => ({ t: i / FPS, landmarks: mix(a, b, depthAt(i / FPS), vis) }));

/** Side view, left side toward the camera. Standing upright; at the bottom the shin leans
 *  35° and the trunk `trunkDeg` from vertical, with the heel optionally lifted. */
function sideSquat(trunkDeg: number, heelLift: number): PoseFrame[] {
  const s = (d: number) => Math.sin((d * Math.PI) / 180);
  const c = (d: number) => Math.cos((d * Math.PI) / 180);
  const knee: [number, number] = [0.5 - 0.2 * s(35), 0.9 - 0.2 * c(35)];
  const hip: [number, number] = [knee[0] + 0.2 * s(80), knee[1] - 0.2 * c(80)];
  const shoulder: [number, number] = [hip[0] - 0.2 * s(trunkDeg), hip[1] - 0.2 * c(trunkDeg)];
  const standing: Pose = {};
  const bottom: Pose = {};
  for (const [l, r] of [
    [LM.leftShoulder, LM.rightShoulder],
    [LM.leftHip, LM.rightHip],
    [LM.leftKnee, LM.rightKnee],
    [LM.leftAnkle, LM.rightAnkle],
    [LM.leftHeel, LM.rightHeel],
    [LM.leftFootIndex, LM.rightFootIndex],
  ]) {
    const up: Record<number, [number, number]> = {
      [LM.leftShoulder]: [0.5, 0.3],
      [LM.leftHip]: [0.5, 0.5],
      [LM.leftKnee]: [0.5, 0.7],
      [LM.leftAnkle]: [0.5, 0.9],
      [LM.leftHeel]: [0.53, 0.92],
      [LM.leftFootIndex]: [0.42, 0.92],
    };
    const down: Record<number, [number, number]> = {
      [LM.leftShoulder]: shoulder,
      [LM.leftHip]: hip,
      [LM.leftKnee]: knee,
      [LM.leftAnkle]: [0.5, 0.9],
      [LM.leftHeel]: [0.53, 0.92 - heelLift],
      [LM.leftFootIndex]: [0.42, 0.92],
    };
    standing[l] = up[l];
    standing[r] = up[l];
    bottom[l] = down[l];
    bottom[r] = down[l];
  }
  standing[LM.nose] = [0.5, 0.25];
  bottom[LM.nose] = [shoulder[0] - 0.02, shoulder[1] - 0.05];
  // The far (right) side is less visible, so the analysis reads the left.
  return clip(standing, bottom, (i) => (i % 2 === 1 ? 0.95 : 0.3));
}

/** Front view. Facing the camera the person's left is the image's right. */
function frontSquat(leftKneeBottomX: number): PoseFrame[] {
  const standing: Pose = {
    [LM.nose]: [0.5, 0.2],
    [LM.leftShoulder]: [0.58, 0.3],
    [LM.rightShoulder]: [0.42, 0.3],
    [LM.leftHip]: [0.55, 0.5],
    [LM.rightHip]: [0.45, 0.5],
    [LM.leftKnee]: [0.56, 0.7],
    [LM.rightKnee]: [0.44, 0.7],
    [LM.leftAnkle]: [0.57, 0.9],
    [LM.rightAnkle]: [0.43, 0.9],
    [LM.leftHeel]: [0.57, 0.92],
    [LM.rightHeel]: [0.43, 0.92],
    [LM.leftFootIndex]: [0.58, 0.93],
    [LM.rightFootIndex]: [0.42, 0.93],
  };
  const bottom: Pose = {
    ...standing,
    [LM.nose]: [0.5, 0.35],
    [LM.leftShoulder]: [0.58, 0.45],
    [LM.rightShoulder]: [0.42, 0.45],
    [LM.leftHip]: [0.55, 0.66],
    [LM.rightHip]: [0.45, 0.66],
    [LM.leftKnee]: [leftKneeBottomX, 0.76],
    [LM.rightKnee]: [0.44, 0.76],
  };
  return clip(standing, bottom);
}

test.describe("squat analysis", () => {
  test("FPPA is positive when the knee falls toward the midline", () => {
    // Person's left leg, on the image's right of a midline at x = 500.
    expect(fppa({ x: 550, y: 500 }, { x: 500, y: 700 }, { x: 570, y: 900 }, 500)).toBeGreaterThan(10);
    expect(fppa({ x: 550, y: 500 }, { x: 620, y: 700 }, { x: 570, y: 900 }, 500)).toBeLessThan(-10);
    // Person's right leg, on the image's left: medial is now toward larger x.
    expect(fppa({ x: 450, y: 500 }, { x: 500, y: 700 }, { x: 430, y: 900 }, 500)).toBeGreaterThan(10);
  });

  test("finds start, bottom and finish", () => {
    const kf = detectSquatKeyFrames(sideSquat(45, 0), H);
    expect(kf.bottom / FPS).toBeCloseTo(1.5, 1);
    expect(kf.start).toBeLessThan(kf.bottom);
    expect(kf.finish).toBeGreaterThan(kf.bottom);
  });

  test("side view: balanced trunk and shin, heels down, no fault", () => {
    const r = analyzeSquatSide({ frames: sideSquat(40, 0), width: W, height: H, heightInches: 68 });
    expect(r.metrics.trunkShin!).toBeCloseTo(5, 0);
    expect(r.metrics.heelLift!).toBeLessThan(0.1);
    expect(r.findings.find((f) => f.id === "trunk-shin")!.ok).toBe(true);
    expect(r.fix.id).toBe("none");
    expect(r.keyFrames.map((k) => k.key)).toEqual(["start", "bottom", "finish"]);
  });

  test("side view: forward trunk and heel lift give the ankle fix", () => {
    const r = analyzeSquatSide({ frames: sideSquat(65, 0.03), width: W, height: H, heightInches: 68 });
    expect(r.findings.find((f) => f.id === "trunk-shin")!.ok).toBe(false);
    expect(r.findings.find((f) => f.id === "heel")!.ok).toBe(false);
    expect(r.fix.id).toBe("squat-ankle");
    expect(r.fix.drills).toHaveLength(3);
  });

  test("front view: one knee collapsing in gives the valgus fix", () => {
    const bad = analyzeSquatFront({ frames: frontSquat(0.5), width: W, height: H, heightInches: 68 });
    expect(bad.metrics.valgusLeft!).toBeGreaterThan(10);
    expect(Math.abs(bad.metrics.valgusRight!)).toBeLessThan(5);
    expect(bad.fix.id).toBe("squat-valgus");
    const good = analyzeSquatFront({ frames: frontSquat(0.56), width: W, height: H, heightInches: 68 });
    expect(good.fix.id).toBe("none");
  });

  test("single-leg squat: a dropping free hip is flagged", () => {
    const standing: Pose = {
      [LM.nose]: [0.5, 0.2],
      [LM.leftShoulder]: [0.58, 0.3],
      [LM.rightShoulder]: [0.42, 0.3],
      [LM.leftHip]: [0.55, 0.5],
      [LM.rightHip]: [0.45, 0.5],
      [LM.leftKnee]: [0.57, 0.62],
      [LM.rightKnee]: [0.45, 0.7],
      [LM.leftAnkle]: [0.6, 0.7],
      [LM.rightAnkle]: [0.45, 0.9],
      [LM.leftHeel]: [0.6, 0.71],
      [LM.rightHeel]: [0.45, 0.92],
      [LM.leftFootIndex]: [0.61, 0.72],
      [LM.rightFootIndex]: [0.45, 0.93],
    };
    const bottom: Pose = {
      ...standing,
      [LM.leftHip]: [0.55, 0.63], // free (left) side drops
      [LM.rightHip]: [0.45, 0.6],
      [LM.leftShoulder]: [0.58, 0.4],
      [LM.rightShoulder]: [0.42, 0.4],
      [LM.rightKnee]: [0.45, 0.76],
    };
    const r = analyzeSingleLegSquat({ frames: clip(standing, bottom), width: W, height: H, heightInches: 68, stance: "right" });
    expect(r.metrics.pelvicDrop!).toBeGreaterThan(10);
    expect(r.findings.find((f) => f.id === "pelvic-drop")!.ok).toBe(false);
    expect(r.fix.id).toBe("sls-control");
    expect(r.fix.title).toContain("right");
  });
});

test.describe("mobility screen", () => {
  const ctx = { movement: "golf" as const, fixId: "posture", side: "right" as const };

  test("a right-handed golfer's lead hip is the left", () => {
    const keys = relevantScreens(ctx).map((r) => r.key);
    expect(keys[0]).toBe("hipIrLeft");
    expect(keys[1]).toBe("hipIrRight");
  });

  test("limited lead hip IR reads as a mobility cause", () => {
    const r = readScreen(ctx, { hipIrLeft: 20 });
    expect(r.verdict).toBe("mobility");
    expect(r.summary).toContain("left hip internal rotation");
  });

  test("partial normal values are incomplete, complete normal values are technique", () => {
    expect(readScreen(ctx, { hipIrLeft: 40 }).verdict).toBe("incomplete");
    const all = { hipIrLeft: 40, hipIrRight: 42, thoracicLeft: 50, thoracicRight: 52, akeLeft: 10, akeRight: 12 };
    expect(readScreen(ctx, all).verdict).toBe("technique");
  });

  test("a side-to-side difference counts even when both sides pass", () => {
    const r = readScreen(ctx, { hipIrLeft: 32, hipIrRight: 48 });
    expect(r.verdict).toBe("mobility");
    expect(r.summary).toMatch(/differs 16°/);
  });

  test("no fault means a baseline only", () => {
    expect(readScreen({ movement: "squat", fixId: "none" }, {}).verdict).toBe("not-applicable");
  });

  test("cleanScreen keeps only known, sensible values", () => {
    expect(cleanScreen({ hipIrLeft: 35, bogus: 4, dfRight: -3, akeLeft: "x" })).toEqual({ hipIrLeft: 35 });
  });
});

test.describe("sessions of several clips", () => {
  const fake = (id: string, fixId: string, v: number): MovementReport => ({
    movement: "golf",
    keyFrames: [],
    stats: [],
    findings: [{ id: "posture", label: "Posture", value: "", ok: fixId === "none", detail: "" }],
    fix: { id: fixId, title: fixId, why: "", drills: [], references: [] },
    metrics: { postureLost: v },
    coverage: 1,
  });

  test("averages and spread", () => {
    const defs = metricDefs("golf", "down-the-line");
    const s = summarizeMetrics([fake("a", "posture", 6), fake("b", "posture", 8), fake("c", "none", 10)], defs);
    expect(s.postureLost!.mean).toBeCloseTo(8);
    expect(s.postureLost!.sd).toBeCloseTo(2);
    expect(s.postureLost!.n).toBe(3);
    expect(s.tempo).toBeNull();
  });

  test("the session fix is the fault in the most clips", () => {
    expect(sessionFix([fake("a", "heel", 1), fake("b", "posture", 1), fake("c", "posture", 1)])!.id).toBe("posture");
    expect(sessionFix([fake("a", "none", 1), fake("b", "none", 1)])!.id).toBe("none");
    expect(sessionFix([])).toBeNull();
  });

  test("metric definitions follow the camera view", () => {
    expect(metricDefs("golf", "face-on").map((d) => d.key)).toContain("sideBend");
    expect(metricDefs("golf", "face-on").map((d) => d.key)).not.toContain("postureLost");
    expect(metricDefs("squat", "front").map((d) => d.key)).toEqual(["valgusLeft", "valgusRight", "hipShift"]);
  });

  test("buildReport routes a squat to the squat analysis", () => {
    const frames = sideSquat(40, 0);
    const kf = detectSquatKeyFrames(frames, H);
    const r = buildReport(
      { movement: "squat", view: "side", side: "right", heightInches: 68, slowMotion: false },
      frames,
      { w: W, h: H },
      { ...kf },
    );
    expect(r.movement).toBe("squat");
    expect(r.metrics.trunkShin).not.toBeNull();
  });
});

test.describe("drills into a home program", () => {
  test("parses doses", () => {
    expect(parseDose("3 sets of 10")).toEqual({ sets: "3", reps: "10" });
    expect(parseDose("2 sets of 10 each side")).toEqual({ sets: "2", reps: "10 each side" });
    expect(parseDose("3 holds of 20–30 seconds each side")).toEqual({ sets: "3", reps: "20–30 seconds each side" });
    expect(parseDose("10 reps")).toEqual({ sets: "1", reps: "10" });
    expect(parseDose("5 slow swings before each session")).toEqual({ sets: "1", reps: "5 slow swings before each session" });
  });

  test("keeps the how-to as the exercise notes", () => {
    const [ex] = drillsToHep([{ name: "Wall drill", how: "Back to the wall.", dose: "3 sets of 10" }]);
    expect(ex).toMatchObject({ name: "Wall drill", sets: "3", reps: "10", notes: "Back to the wall." });
  });
});

test.describe("save validation", () => {
  const points = Array.from({ length: 33 }, () => [0.5, 0.5]);
  const valid = {
    movement: "squat",
    view: "front",
    heightInches: 68,
    clipCount: 2,
    headline: "Something",
    fixTitle: "Keep your knees over your toes",
    metrics: { valgusLeft: { mean: 12, sd: 1, min: 11, max: 13, n: 2 } },
    findings: [{ id: "valgus", label: "Knee tracking", value: "12°", ok: false }],
    drills: [{ name: "Banded squat", how: "Band above the knees.", dose: "3 sets of 10" }],
    screen: { dfLeft: 8, junk: 1 },
    outcomes: ["Comfortable", ""],
    keyFrames: [{ key: "bottom", label: "Bottom", points }],
    aspect: 0.5625,
  };

  test("accepts a well-formed session and drops unknown screen keys", () => {
    const r = validateSessionInput(valid);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.screen).toEqual({ dfLeft: 8 });
      expect(r.value.side).toBeNull();
      expect(r.value.keyFrames[0].points).toHaveLength(33);
    }
  });

  test("rejects the wrong movement, view, height or landmarks", () => {
    expect(validateSessionInput({ ...valid, movement: "deadlift" }).ok).toBe(false);
    expect(validateSessionInput({ ...valid, view: "down-the-line" }).ok).toBe(false);
    expect(validateSessionInput({ ...valid, heightInches: 12 }).ok).toBe(false);
    expect(validateSessionInput({ ...valid, keyFrames: [{ key: "bottom", label: "Bottom", points: points.slice(1) }] }).ok).toBe(false);
    expect(validateSessionInput({ ...valid, keyFrames: [] }).ok).toBe(false);
    expect(validateSessionInput(null).ok).toBe(false);
  });

  test("trims long text", () => {
    const r = validateSessionInput({ ...valid, label: "x".repeat(500), note: "  hello  " });
    expect(r.ok && r.value.label!.length).toBe(60);
    expect(r.ok && r.value.note).toBe("hello");
  });
});
