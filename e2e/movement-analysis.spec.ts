import { test, expect } from "@playwright/test";
import {
  analyzeSwing,
  detectKeyFrames,
  jointAngle,
  LM,
  trunkTilt,
  type Landmark,
  type PoseFrame,
} from "../src/lib/movement-analysis";
import { GOLF_KNOWLEDGE } from "../src/lib/golf-knowledge";

/** Pure-function checks for lib/movement-analysis.ts, the math behind /pro/movement-analysis.
 *  No browser or model: a synthetic right-handed swing on a 1000×1000 frame, built so the
 *  right answers are known — address still until 0.8s, top at 1.6s, impact at 1.85s. */

const W = 1000;
const H = 1000;
const FPS = 30;

const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, Math.max(0, k));

/** Hands height through the clip (normalized y, down is larger). */
function handsY(t: number): number {
  if (t <= 0.8) return 0.6;
  if (t <= 1.6) return lerp(0.6, 0.25, (t - 0.8) / 0.8); // slow backswing
  if (t <= 1.85) return lerp(0.25, 0.6, (t - 1.6) / 0.25); // fast downswing
  if (t <= 2.3) return lerp(0.6, 0.2, (t - 1.85) / 0.45); // follow-through
  return 0.2;
}

/** Spine tilt (degrees) through the clip: 26 at address and the top, 18 by impact. */
function tiltAt(t: number): number {
  return t <= 1.6 ? 26 : lerp(26, 18, (t - 1.6) / 0.25);
}

function pose(t: number): Landmark[] {
  const lms: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
  const set = (i: number, x: number, y: number) => (lms[i] = { x, y });
  // Hips at y 0.55, a 200px trunk leaning forward by the tilt.
  const rad = (tiltAt(t) * Math.PI) / 180;
  const lean = 0.2 * Math.sin(rad);
  const shY = 0.55 - 0.2 * Math.cos(rad);
  set(LM.leftHip, 0.48, 0.55);
  set(LM.rightHip, 0.52, 0.55);
  set(LM.leftShoulder, 0.48 + lean, shY);
  set(LM.rightShoulder, 0.52 + lean, shY);
  set(LM.nose, 0.5 + lean + 0.03, shY - 0.06);
  set(LM.leftKnee, 0.47, 0.72);
  set(LM.rightKnee, 0.53, 0.72);
  set(LM.leftAnkle, 0.47, 0.9);
  set(LM.rightAnkle, 0.53, 0.9);
  // Trail (right) heel rises 30px between the top and impact.
  const heelLift = t <= 1.6 ? 0 : lerp(0, 0.03, (t - 1.6) / 0.25);
  set(LM.leftHeel, 0.46, 0.92);
  set(LM.rightHeel, 0.54, 0.92 - heelLift);
  set(LM.leftWrist, 0.5, handsY(t));
  set(LM.rightWrist, 0.5, handsY(t));
  return lms;
}

const frames: PoseFrame[] = Array.from({ length: 3 * FPS }, (_, i) => ({ t: i / FPS, landmarks: pose(i / FPS) }));
const at = (i: number) => frames[i].t;

test.describe("movement analysis math", () => {
  test("joint and trunk angles", () => {
    expect(jointAngle({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 })).toBeCloseTo(180);
    expect(jointAngle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(90);
    expect(trunkTilt({ x: 0, y: 100 }, { x: 0, y: 0 })).toBeCloseTo(0);
    expect(trunkTilt({ x: 0, y: 100 }, { x: 100, y: 0 })).toBeCloseTo(45);
    expect(trunkTilt({ x: 0, y: 100 }, { x: -100, y: 0 })).toBeCloseTo(45);
  });

  test("finds address, top and impact on a synthetic swing", () => {
    const kf = detectKeyFrames(frames, H);
    expect(at(kf.address)).toBeGreaterThan(0.6);
    expect(at(kf.address)).toBeLessThanOrEqual(0.9);
    expect(Math.abs(at(kf.top) - 1.6)).toBeLessThanOrEqual(0.07);
    expect(Math.abs(at(kf.impact) - 1.85)).toBeLessThanOrEqual(0.07);
    expect(kf.finish).toBe(frames.length - 1);
  });

  test("tolerates frames with nobody found", () => {
    const gappy = frames.map((f, i) => (i % 7 === 3 ? { ...f, landmarks: null } : f));
    const kf = detectKeyFrames(gappy, H);
    expect(Math.abs(at(kf.top) - 1.6)).toBeLessThanOrEqual(0.1);
    expect(gappy[kf.address].landmarks).not.toBeNull();
  });

  test("measures posture loss and heel lift, and picks the posture fix", () => {
    const r = analyzeSwing({
      frames,
      width: W,
      height: H,
      heightInches: 68,
      handedness: "right",
      view: "down-the-line",
      slowMotion: false,
    });
    expect(r.positions.address!.spineTilt).toBeCloseTo(26, 0);
    expect(r.positions.impact!.spineTilt).toBeLessThan(20);
    expect(r.positions.impact!.trailHeelLift).toBeGreaterThan(0);
    expect(r.findings.find((f) => f.id === "posture")!.ok).toBe(false);
    expect(r.fix.title).toMatch(/hips back/i);
    expect(r.fix.drills).toHaveLength(3);
    expect(r.tempo!.ratio).toBeGreaterThan(2);
  });

  test("slo-mo clips report no tempo", () => {
    const r = analyzeSwing({
      frames,
      width: W,
      height: H,
      heightInches: 68,
      handedness: "right",
      view: "down-the-line",
      slowMotion: true,
    });
    expect(r.tempo).toBeNull();
  });

  test("a held posture with a quiet head gets no fault", () => {
    const still = frames.map((f) => ({ ...f, landmarks: pose(Math.min(f.t, 1.5)) }));
    // Keep the hands moving so key frames exist, but posture and heel stay as at address.
    still.forEach((f, i) => {
      const lms = f.landmarks!.map((p) => ({ ...p }));
      lms[LM.leftWrist] = { x: 0.5, y: handsY(frames[i].t) };
      lms[LM.rightWrist] = { x: 0.5, y: handsY(frames[i].t) };
      lms[LM.rightHeel] = { x: 0.54, y: 0.92 };
      f.landmarks = lms;
    });
    const r = analyzeSwing({
      frames: still,
      width: W,
      height: H,
      heightInches: 68,
      handedness: "right",
      view: "down-the-line",
      slowMotion: false,
    });
    for (const id of ["posture", "head", "heel"]) {
      expect(r.findings.find((f) => f.id === id)!.ok, id).toBe(true);
    }
    expect(r.fix.title).toMatch(/no major fault/i);
  });

  test("down the line checks set-up knee flex against the lecture's 15–30°", () => {
    const r = analyzeSwing({
      frames,
      width: W,
      height: H,
      heightInches: 68,
      handedness: "right",
      view: "down-the-line",
      slowMotion: false,
    });
    const setup = r.findings.find((f) => f.id === "setup")!;
    // The synthetic legs are nearly straight, so the knees sit below the range.
    expect(setup.ok).toBe(false);
    expect(setup.detail).toContain("15–30°");
    expect(setup.knowledge).toBe("address");
    // A set-up finding alone never becomes the one fix.
    expect(r.fix.title).toMatch(/hips back/i);
  });

  test("face on swaps forward tilt for side-bend at impact", () => {
    const r = analyzeSwing({
      frames,
      width: W,
      height: H,
      heightInches: 68,
      handedness: "right",
      view: "face-on",
      slowMotion: false,
    });
    const ids = r.findings.map((f) => f.id);
    expect(ids).not.toContain("posture");
    expect(ids).not.toContain("setup");
    const bend = r.findings.find((f) => f.id === "side-bend")!;
    expect(bend.detail).toContain("23°");
    // 18° at impact is within 8° of the 23° reference.
    expect(bend.ok).toBe(true);
  });

  test("every finding and fix points at a real knowledge-bank item", () => {
    const ids = new Set(GOLF_KNOWLEDGE.map((k) => k.id));
    for (const view of ["down-the-line", "face-on"] as const) {
      const r = analyzeSwing({ frames, width: W, height: H, heightInches: 68, handedness: "right", view, slowMotion: false });
      for (const f of r.findings) expect(ids.has(f.knowledge), f.knowledge).toBe(true);
      for (const k of r.fix.knowledge) expect(ids.has(k), k).toBe(true);
    }
  });
});
