import { test, expect } from "@playwright/test";
import { LM, type Landmark, type PoseFrame } from "../src/lib/movement-analysis";
import {
  analyzeBenchPress,
  analyzeCableRow,
  analyzeDeadlift,
  detectBenchKeyFrames,
  detectDeadliftKeyFrames,
  detectRowKeyFrames,
} from "../src/lib/lift-analysis";
import { readScreen, relevantScreens } from "../src/lib/mobility-screen";
import { buildReport, MOVEMENTS, metricDefs } from "../src/lib/movement-report";
import { validateSessionInput } from "../src/lib/movement-session";

/** Pure-function checks for the lifts in Movement Analysis: deadlift, cable row and bench
 *  press from a side camera. Synthetic poses on a 1000×1000 frame, both sides of the body
 *  drawn on the same points. */

const W = 1000;
const H = 1000;
const FPS = 30;
const HEIGHT_IN = 70;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

type Joint = "ear" | "shoulder" | "elbow" | "wrist" | "hip" | "knee" | "ankle" | "heel" | "toe";
type Pose = Record<Joint, [number, number]>;
const PAIRS: Record<Joint, [number, number]> = {
  ear: [7, 8],
  shoulder: [LM.leftShoulder, LM.rightShoulder],
  elbow: [LM.leftElbow, LM.rightElbow],
  wrist: [LM.leftWrist, LM.rightWrist],
  hip: [LM.leftHip, LM.rightHip],
  knee: [LM.leftKnee, LM.rightKnee],
  ankle: [LM.leftAnkle, LM.rightAnkle],
  heel: [LM.leftHeel, LM.rightHeel],
  toe: [LM.leftFootIndex, LM.rightFootIndex],
};

/** One frame between two poses, each joint with its own progress k(joint). */
function frameAt(a: Pose, b: Pose, k: (j: Joint) => number): Landmark[] {
  const lms: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  for (const j of Object.keys(PAIRS) as Joint[]) {
    const kk = Math.min(1, Math.max(0, k(j)));
    const pt = { x: lerp(a[j][0], b[j][0], kk), y: lerp(a[j][1], b[j][1], kk), visibility: 0.9 };
    lms[PAIRS[j][0]] = pt;
    lms[PAIRS[j][1]] = { ...pt };
  }
  return lms;
}

/** Holds a for 1s, moves to b over 1s (joint progress shaped by `shape`), holds b for 1s. */
function oneWay(a: Pose, b: Pose, shape: (j: Joint, k: number) => number = (_, k) => k): PoseFrame[] {
  return Array.from({ length: 3 * FPS }, (_, i) => {
    const t = i / FPS;
    const k = Math.min(1, Math.max(0, t - 1));
    return { t, landmarks: frameAt(a, b, (j) => shape(j, k)) };
  });
}

/** a at 0s, b at 1.5s, back to a at 3s. */
function there(a: Pose, b: Pose): PoseFrame[] {
  return Array.from({ length: 3 * FPS }, (_, i) => {
    const t = i / FPS;
    const k = Math.max(0, 1 - Math.abs(t - 1.5) / 1.5);
    return { t, landmarks: frameAt(a, b, () => k) };
  });
}

const input = (frames: PoseFrame[]) => ({ frames, width: W, height: H, heightInches: HEIGHT_IN });
const ok = (r: { findings: { id: string; ok: boolean | null }[] }, id: string) => r.findings.find((f) => f.id === id)?.ok;

/* ── Deadlift: facing left (toes to the left of the heel) ─────────────────────────────── */

const DL_START: Pose = {
  ear: [0.38, 0.42],
  shoulder: [0.42, 0.45],
  elbow: [0.43, 0.59],
  wrist: [0.46, 0.73],
  hip: [0.58, 0.6],
  knee: [0.47, 0.72],
  ankle: [0.5, 0.9],
  heel: [0.53, 0.92],
  toe: [0.42, 0.92],
};
const DL_LOCKOUT: Pose = {
  ear: [0.49, 0.25],
  shoulder: [0.5, 0.3],
  elbow: [0.5, 0.41],
  wrist: [0.49, 0.52],
  hip: [0.5, 0.5],
  knee: [0.5, 0.7],
  ankle: [0.5, 0.9],
  heel: [0.53, 0.92],
  toe: [0.42, 0.92],
};

test.describe("deadlift", () => {
  test("finds start, knee height and lockout", () => {
    const kf = detectDeadliftKeyFrames(oneWay(DL_START, DL_LOCKOUT), W, H);
    expect(kf.start).toBeLessThan(35);
    expect(kf.lockout).toBeGreaterThanOrEqual(58);
    expect(kf.knee).toBeGreaterThan(kf.start);
    expect(kf.knee).toBeLessThan(kf.lockout);
  });

  test("hips and shoulders together, bar close, tall lockout: no fault", () => {
    const r = analyzeDeadlift(input(oneWay(DL_START, DL_LOCKOUT)));
    expect(r.movement).toBe("deadlift");
    expect(ok(r, "hips")).toBe(true);
    expect(ok(r, "bar")).toBe(true);
    expect(ok(r, "lockout")).toBe(true);
    expect(r.fix.id).toBe("none");
    expect(r.keyFrames.map((k) => k.key)).toEqual(["start", "knee", "lockout"]);
  });

  test("hips rising first gives the hips fix", () => {
    const frames = oneWay(DL_START, DL_LOCKOUT, (j, k) =>
      // The hips and knees straighten first; the shoulders, and the bar hanging from them, lag.
      j === "hip" || j === "knee" ? Math.min(1, k * 2.5) : ["shoulder", "ear", "elbow", "wrist"].includes(j) ? k * k : k,
    );
    const r = analyzeDeadlift(input(frames));
    expect(r.metrics.hipShoot).toBeGreaterThan(3);
    expect(ok(r, "hips")).toBe(false);
    expect(r.fix.id).toBe("dl-hips");
  });

  test("the bar swinging away from mid-foot is flagged", () => {
    const frames = oneWay(DL_START, DL_LOCKOUT);
    for (const f of frames.slice(40, 52)) {
      for (const i of [LM.leftWrist, LM.rightWrist]) f.landmarks![i].x = 0.38;
    }
    const r = analyzeDeadlift(input(frames));
    expect(r.metrics.barDrift).toBeGreaterThan(3);
    expect(r.fix.id).toBe("dl-bar");
  });

  test("leaning back at lockout is flagged", () => {
    const lean: Pose = { ...DL_LOCKOUT, shoulder: [0.57, 0.31], ear: [0.58, 0.26], elbow: [0.55, 0.42] };
    const r = analyzeDeadlift(input(oneWay(DL_START, lean)));
    expect(r.metrics.lockoutLean).toBeGreaterThan(10);
    expect(ok(r, "lockout")).toBe(false);
    expect(r.fix.id).toBe("dl-lockout");
  });
});

/* ── Cable row: seated, facing right ──────────────────────────────────────────────────── */

const ROW_LOWER = {
  hip: [0.4, 0.7] as [number, number],
  knee: [0.6, 0.65] as [number, number],
  ankle: [0.75, 0.7] as [number, number],
  heel: [0.76, 0.72] as [number, number],
  toe: [0.8, 0.7] as [number, number],
};
const ROW_REACH: Pose = { ...ROW_LOWER, ear: [0.47, 0.36], shoulder: [0.45, 0.42], elbow: [0.58, 0.45], wrist: [0.7, 0.47] };
const ROW_PULL: Pose = { ...ROW_LOWER, ear: [0.41, 0.36], shoulder: [0.4, 0.42], elbow: [0.3, 0.5], wrist: [0.46, 0.52] };

test.describe("cable row", () => {
  test("finds reach, pull and return", () => {
    const kf = detectRowKeyFrames(there(ROW_REACH, ROW_PULL), W, H);
    expect(kf.reach).toBeLessThan(5);
    expect(Math.abs(kf.pull - 45)).toBeLessThanOrEqual(3);
    expect(kf.return).toBeGreaterThan(85);
  });

  test("still trunk and shoulders down: no fault", () => {
    const r = analyzeCableRow(input(there(ROW_REACH, ROW_PULL)));
    expect(r.movement).toBe("cable-row");
    expect(ok(r, "trunk")).toBe(true);
    expect(ok(r, "shrug")).toBe(true);
    expect(r.metrics.elbowTravel).toBeGreaterThan(0);
    expect(r.fix.id).toBe("none");
  });

  test("rocking back to pull gives the trunk fix", () => {
    const swing: Pose = { ...ROW_PULL, shoulder: [0.33, 0.43], ear: [0.32, 0.37], elbow: [0.24, 0.52] };
    const r = analyzeCableRow(input(there(ROW_REACH, swing)));
    expect(r.metrics.trunkSwing).toBeGreaterThan(15);
    expect(r.fix.id).toBe("row-trunk");
  });

  test("the shoulder rising to the ear gives the shrug fix", () => {
    const shrug: Pose = { ...ROW_PULL, shoulder: [0.4, 0.4] };
    const r = analyzeCableRow(input(there(ROW_REACH, shrug)));
    expect(r.metrics.shrug).toBeGreaterThan(1);
    expect(ok(r, "trunk")).toBe(true);
    expect(r.fix.id).toBe("row-shrug");
  });
});

/* ── Bench press: lying, head to the left ─────────────────────────────────────────────── */

const BENCH_BODY = {
  ear: [0.24, 0.58] as [number, number],
  shoulder: [0.3, 0.6] as [number, number],
  hip: [0.6, 0.62] as [number, number],
  knee: [0.75, 0.5] as [number, number],
  ankle: [0.85, 0.75] as [number, number],
  heel: [0.84, 0.77] as [number, number],
  toe: [0.9, 0.77] as [number, number],
};
const BENCH_TOP: Pose = { ...BENCH_BODY, elbow: [0.3, 0.45], wrist: [0.3, 0.3] };
const BENCH_BOTTOM: Pose = { ...BENCH_BODY, elbow: [0.34, 0.64], wrist: [0.34, 0.52] };

test.describe("bench press", () => {
  test("finds start, bottom and lockout", () => {
    const kf = detectBenchKeyFrames(there(BENCH_TOP, BENCH_BOTTOM), W, H);
    expect(kf.start).toBeLessThan(5);
    expect(Math.abs(kf.bottom - 45)).toBeLessThanOrEqual(3);
    expect(kf.lockout).toBeGreaterThan(85);
  });

  test("lower-chest touch, stacked forearm, hips down: no fault", () => {
    const r = analyzeBenchPress(input(there(BENCH_TOP, BENCH_BOTTOM)));
    expect(r.movement).toBe("bench-press");
    expect(r.metrics.touchPoint).toBeGreaterThan(0.5);
    expect(ok(r, "touch")).toBe(true);
    expect(ok(r, "forearm")).toBe(true);
    expect(ok(r, "lockout")).toBe(true);
    expect(ok(r, "hips")).toBe(true);
    expect(r.fix.id).toBe("none");
  });

  test("touching at the shoulder gives the bar path fix", () => {
    const high: Pose = { ...BENCH_BOTTOM, wrist: [0.29, 0.52], elbow: [0.29, 0.64] };
    const r = analyzeBenchPress(input(there(BENCH_TOP, high)));
    expect(ok(r, "touch")).toBe(false);
    expect(r.fix.id).toBe("bench-path");
  });

  test("an angled forearm gives the stack fix", () => {
    const angled: Pose = { ...BENCH_BOTTOM, elbow: [0.28, 0.62] };
    const r = analyzeBenchPress(input(there(BENCH_TOP, angled)));
    expect(r.metrics.forearm).toBeGreaterThan(15);
    expect(r.fix.id).toBe("bench-stack");
  });

  test("hips leaving the bench come first", () => {
    const bridge: Pose = { ...BENCH_BOTTOM, hip: [0.6, 0.57], wrist: [0.29, 0.52], elbow: [0.29, 0.64] };
    const r = analyzeBenchPress(input(there(BENCH_TOP, bridge)));
    expect(r.metrics.hipLift).toBeGreaterThan(1);
    expect(r.fix.id).toBe("bench-hips");
  });
});

/* ── Wiring ───────────────────────────────────────────────────────────────────────────── */

test.describe("lifts in the movement registry", () => {
  test("each lift is side-view only with metric definitions", () => {
    for (const m of ["deadlift", "cable-row", "bench-press"] as const) {
      expect(MOVEMENTS[m].views.map((v) => v.value)).toEqual(["side"]);
      expect(MOVEMENTS[m].side).toBeUndefined();
      expect(metricDefs(m, "side").length).toBeGreaterThanOrEqual(4);
    }
  });

  test("buildReport routes each lift to its analysis", () => {
    const settings = { view: "side", side: "right" as const, heightInches: HEIGHT_IN, slowMotion: false };
    const dl = buildReport({ ...settings, movement: "deadlift" }, oneWay(DL_START, DL_LOCKOUT), { w: W, h: H }, {
      ...detectDeadliftKeyFrames(oneWay(DL_START, DL_LOCKOUT), W, H),
    });
    expect(dl.movement).toBe("deadlift");
    const row = there(ROW_REACH, ROW_PULL);
    expect(buildReport({ ...settings, movement: "cable-row" }, row, { w: W, h: H }, { ...detectRowKeyFrames(row, W, H) }).movement).toBe(
      "cable-row",
    );
    const bench = there(BENCH_TOP, BENCH_BOTTOM);
    expect(
      buildReport({ ...settings, movement: "bench-press" }, bench, { w: W, h: H }, { ...detectBenchKeyFrames(bench, W, H) }).movement,
    ).toBe("bench-press");
  });

  test("the mobility screen marks hamstrings and ankles for hips shooting up", () => {
    const keys = relevantScreens({ movement: "deadlift", fixId: "dl-hips" }).map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(["akeLeft", "akeRight", "dfLeft", "dfRight"]));
    expect(readScreen({ movement: "deadlift", fixId: "dl-hips" }, { akeLeft: 30 }).verdict).toBe("mobility");
  });

  test("a fault no screen bears on reads as technique, not as no fault", () => {
    const read = readScreen({ movement: "bench-press", fixId: "bench-path" }, {});
    expect(read.verdict).toBe("technique");
    expect(readScreen({ movement: "bench-press", fixId: "none" }, {}).verdict).toBe("not-applicable");
  });

  test("saved sessions accept the lifts, side view only", () => {
    const keyFrames = [{ key: "start", label: "Start", points: Array.from({ length: 33 }, () => [0.5, 0.5]) }];
    const base = {
      heightInches: 70,
      headline: "x",
      fixTitle: "y",
      keyFrames,
      aspect: 0.56,
      side: null,
    };
    expect(validateSessionInput({ ...base, movement: "deadlift", view: "side" }).ok).toBe(true);
    expect(validateSessionInput({ ...base, movement: "bench-press", view: "side" }).ok).toBe(true);
    expect(validateSessionInput({ ...base, movement: "cable-row", view: "front" }).ok).toBe(false);
  });
});
