/** Golf swing analysis from pose landmarks: the math behind /pro/movement-analysis.
 *
 *  The page runs MediaPipe Pose in the reader's browser and hands this file one landmark set
 *  per sampled frame. Everything here is plain functions on those numbers, with no DOM and no
 *  model, so the key-frame picks and the measurements can be checked on their own (see
 *  e2e/movement-analysis.spec.ts).
 *
 *  The numbers are 2D, from one camera. Spine tilt, knee flex and heel lift are only
 *  comparable between clips filmed from the same spot, and the distances in inches are scaled
 *  from the player's height rather than measured. The page says this next to every number;
 *  keep it true here too: nothing in this file should claim more than one camera can see.
 *
 *  Reference ranges come from the golf knowledge bank (lib/golf-knowledge.ts), and each
 *  finding names the knowledge item the report shows beside it. */

import {
  ADDRESS_HIP_FLEX_DEG,
  ADDRESS_KNEE_FLEX_DEG,
  IMPACT_SIDE_BEND_DEG,
  IMPACT_SIDE_BEND_TOLERANCE_DEG,
  type KnowledgeId,
} from "./golf-knowledge";

/** One MediaPipe landmark, in normalized image coordinates (0..1, y down). */
export interface Landmark {
  x: number;
  y: number;
  visibility?: number;
}

/** One sampled frame: its time in the clip and the 33 pose landmarks, or null when the model
 *  found nobody in that frame. */
export interface PoseFrame {
  t: number;
  landmarks: Landmark[] | null;
}

export type Handedness = "right" | "left";
export type CameraView = "down-the-line" | "face-on";

export interface AnalysisInput {
  frames: PoseFrame[];
  /** Video size in pixels, so normalized x and y can be put on the same scale. */
  width: number;
  height: number;
  heightInches: number;
  handedness: Handedness;
  view: CameraView;
  /** iPhone slo-mo plays at more than one speed, so frame timing says nothing about tempo. */
  slowMotion: boolean;
}

export interface KeyFrames {
  address: number;
  top: number;
  impact: number;
  finish: number;
}

export type KeyFrameName = keyof KeyFrames;

export interface PositionMetrics {
  /** Trunk angle from vertical, degrees: mid-hip to mid-shoulder. */
  spineTilt: number;
  /** Trail knee flexion, degrees: 0 is a straight leg. */
  trailKneeFlex: number;
  /** Hip flexion, degrees: the angle between trunk and thigh lines (mid-shoulder, mid-hip,
   *  mid-knee), 0 when standing tall. Only meaningful down the line. */
  hipFlex: number;
  /** Nose movement from address, inches. Positive dx is toward the right of the frame,
   *  positive dy is down. */
  headDx: number;
  headDy: number;
  headTotal: number;
  /** How far the trail heel has risen above where it sat at address, inches. */
  trailHeelLift: number;
}

export interface Finding {
  id: "setup" | "posture" | "side-bend" | "head" | "heel";
  label: string;
  value: string;
  /** Within the reference, outside it, or null where there is no pass or fail. */
  ok: boolean | null;
  detail: string;
  /** The knowledge-bank item the report shows with this finding. */
  knowledge: KnowledgeId;
}

export interface Drill {
  name: string;
  how: string;
  dose: string;
}

export interface Fix {
  /** Which fault the fix addresses: "posture", "heel", "head", or "none". */
  id: "posture" | "heel" | "head" | "none";
  title: string;
  why: string;
  drills: Drill[];
  /** For a clinician: what to screen when this pattern shows up, since it is often a
   *  mobility limit rather than a technique choice. */
  screen?: string;
  /** Knowledge-bank items behind this fix, shown with it. */
  knowledge: KnowledgeId[];
}

export interface AnalysisResult {
  keyFrames: KeyFrames;
  positions: Record<KeyFrameName, PositionMetrics | null>;
  /** Pixels per inch at address, or null when the legs or trunk were not found. */
  pixelsPerInch: number | null;
  /** Backswing to downswing time, or null for slo-mo clips and when it can't be timed. */
  tempo: { backswing: number; downswing: number; ratio: number } | null;
  findings: Finding[];
  fix: Fix;
  /** Share of sampled frames in which a person was found. */
  coverage: number;
}

// MediaPipe Pose landmark indices.
export const LM = {
  nose: 0,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFootIndex: 31,
  rightFootIndex: 32,
} as const;

/** The lines the overlay draws, as landmark index pairs. */
export const SKELETON: [number, number][] = [
  [LM.leftShoulder, LM.rightShoulder],
  [LM.leftShoulder, LM.leftElbow],
  [LM.leftElbow, LM.leftWrist],
  [LM.rightShoulder, LM.rightElbow],
  [LM.rightElbow, LM.rightWrist],
  [LM.leftShoulder, LM.leftHip],
  [LM.rightShoulder, LM.rightHip],
  [LM.leftHip, LM.rightHip],
  [LM.leftHip, LM.leftKnee],
  [LM.leftKnee, LM.leftAnkle],
  [LM.rightHip, LM.rightKnee],
  [LM.rightKnee, LM.rightAnkle],
  [LM.leftAnkle, LM.leftHeel],
  [LM.leftHeel, LM.leftFootIndex],
  [LM.rightAnkle, LM.rightHeel],
  [LM.rightHeel, LM.rightFootIndex],
];

/** Thresholds behind the findings. Posture: good players hold their address tilt, or close
 *  to it, through impact. Head: within about 2 inches going back. Heel: the trail heel is
 *  usually still near the ground at impact. */
export const THRESHOLDS = {
  postureLostDeg: 5,
  headAtTopIn: 2,
  heelAtImpactIn: 2,
} as const;

/** Segment lengths as a share of standing height (Drillis & Contini): shank 0.246, thigh
 *  0.245, hip to shoulder 0.288. These lengths don't change when the player bends over at
 *  address, unlike nose-to-ankle height, so their sum scales pixels to inches. */
const SEGMENT_SHARE_OF_HEIGHT = 0.246 + 0.245 + 0.288;

interface Pt {
  x: number;
  y: number;
}

const side = (handedness: Handedness) => {
  // A right-handed golfer's trail side is their right; MediaPipe's left/right are the
  // person's own sides, not the image's.
  const trailRight = handedness === "right";
  return {
    trailHip: trailRight ? LM.rightHip : LM.leftHip,
    trailKnee: trailRight ? LM.rightKnee : LM.leftKnee,
    trailAnkle: trailRight ? LM.rightAnkle : LM.leftAnkle,
    trailHeel: trailRight ? LM.rightHeel : LM.leftHeel,
    leadAnkle: trailRight ? LM.leftAnkle : LM.rightAnkle,
  };
};

function px(lm: Landmark, width: number, height: number): Pt {
  return { x: lm.x * width, y: lm.y * height };
}

function mid(a: Pt, b: Pt): Pt {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Angle at b in the triangle a-b-c, degrees. */
export function jointAngle(a: Pt, b: Pt, c: Pt): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const n = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (n === 0) return 180;
  const cos = Math.min(1, Math.max(-1, (v1.x * v2.x + v1.y * v2.y) / n));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Trunk angle from vertical, degrees, given hip and shoulder midpoints in pixels. */
export function trunkTilt(hipMid: Pt, shoulderMid: Pt): number {
  const dx = shoulderMid.x - hipMid.x;
  const dy = hipMid.y - shoulderMid.y; // up is positive
  return (Math.atan2(Math.abs(dx), dy) * 180) / Math.PI;
}

/** Hands height through the swing: the mean of both wrists' y, in pixels, smoothed. Null
 *  where the model found nobody. */
function handSeries(frames: PoseFrame[], height: number): (number | null)[] {
  const raw = frames.map((f) =>
    f.landmarks ? ((f.landmarks[LM.leftWrist].y + f.landmarks[LM.rightWrist].y) / 2) * height : null,
  );
  return smooth(raw, 2);
}

export function smooth(values: (number | null)[], radius: number): (number | null)[] {
  return values.map((v, i) => {
    if (v === null) return null;
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j++) {
      const w = values[j];
      if (w !== null) {
        sum += w;
        n++;
      }
    }
    return sum / n;
  });
}

/** Address, top, impact and finish, as indexes into frames.
 *
 *  Impact is found first, because it is the easiest moment to find: the hands move fastest
 *  through the bottom of the downswing. Top is then the highest the hands get before that,
 *  and impact is refined to the frame after the top where the hands come back closest to
 *  their address height. Address is the last still, low-hands frame before the takeaway.
 *  Finish is the last frame with a person in it. The page lets the clinician move any of
 *  these, because a waggle or a practice swing in the clip can fool all four. */
export function detectKeyFrames(frames: PoseFrame[], height: number): KeyFrames {
  const found = frames.map((f, i) => (f.landmarks ? i : -1)).filter((i) => i >= 0);
  if (found.length < 4) {
    const last = Math.max(0, frames.length - 1);
    return { address: 0, top: Math.floor(last / 3), impact: Math.floor((2 * last) / 3), finish: last };
  }
  const first = found[0];
  const last = found[found.length - 1];
  const hands = handSeries(frames, height);

  // Hand speed between neighbouring found frames, pixels per second.
  const speed: number[] = frames.map(() => 0);
  for (let k = 1; k < found.length; k++) {
    const i = found[k];
    const j = found[k - 1];
    const dt = frames[i].t - frames[j].t || 1e-6;
    speed[i] = Math.abs((hands[i] as number) - (hands[j] as number)) / dt;
  }

  // The fastest frame, ignoring the very start and end of the clip, sits in the downswing.
  let fastest = found[Math.floor(found.length / 2)];
  let best = -1;
  for (const i of found) {
    if (i <= first + 1 || i >= last) continue;
    if (speed[i] > best) {
      best = speed[i];
      fastest = i;
    }
  }

  // Top: hands highest (smallest y) before the fastest frame.
  let top = first;
  for (const i of found) {
    if (i >= fastest) break;
    if ((hands[i] as number) < (hands[top] as number)) top = i;
  }

  // Address: before the top, the latest frame where the hands are low and nearly still.
  const lowest = Math.max(...found.filter((i) => i <= top).map((i) => hands[i] as number));
  const topY = hands[top] as number;
  const lowBand = lowest - (lowest - topY) * 0.15;
  const stillSpeed = Math.max(best * 0.08, 1);
  let address = first;
  for (const i of found) {
    if (i >= top) break;
    if ((hands[i] as number) >= lowBand && speed[i] <= stillSpeed) address = i;
  }

  // Impact: after the top, where the hands come back nearest their address height. Stop
  // looking once the hands have clearly started rising into the follow-through.
  const addressY = hands[address] as number;
  let impact = fastest;
  let gap = Infinity;
  for (const i of found) {
    if (i <= top) continue;
    const g = Math.abs((hands[i] as number) - addressY);
    if (g < gap) {
      gap = g;
      impact = i;
    }
    if ((hands[i] as number) < addressY - (addressY - topY) * 0.5 && i > fastest) break;
  }

  return { address, top, impact, finish: last };
}

/** Pixels per inch at address, from leg and trunk segment lengths. */
export function scaleAtAddress(
  landmarks: Landmark[],
  width: number,
  height: number,
  heightInches: number,
): number | null {
  const p = (i: number) => px(landmarks[i], width, height);
  const shank = (dist(p(LM.leftKnee), p(LM.leftAnkle)) + dist(p(LM.rightKnee), p(LM.rightAnkle))) / 2;
  const thigh = (dist(p(LM.leftHip), p(LM.leftKnee)) + dist(p(LM.rightHip), p(LM.rightKnee))) / 2;
  const trunk = dist(mid(p(LM.leftHip), p(LM.rightHip)), mid(p(LM.leftShoulder), p(LM.rightShoulder)));
  const total = shank + thigh + trunk;
  if (!(total > 0) || !(heightInches > 0)) return null;
  return total / (heightInches * SEGMENT_SHARE_OF_HEIGHT);
}

/** Measurements at one frame, against the address frame. Distances are anchored to the lead
 *  ankle, so a camera that drifts during the swing (handheld clips do) doesn't read as the
 *  player moving. */
export function measurePosition(
  at: Landmark[],
  address: Landmark[],
  width: number,
  height: number,
  ppi: number | null,
  handedness: Handedness,
): PositionMetrics {
  const s = side(handedness);
  const p = (lms: Landmark[], i: number) => px(lms[i], width, height);
  const anchorShift = {
    x: p(at, s.leadAnkle).x - p(address, s.leadAnkle).x,
    y: p(at, s.leadAnkle).y - p(address, s.leadAnkle).y,
  };
  const rel = (lms: Landmark[], i: number): Pt => {
    const q = p(lms, i);
    return lms === at ? { x: q.x - anchorShift.x, y: q.y - anchorShift.y } : q;
  };
  const inches = (v: number) => (ppi ? v / ppi : NaN);

  const hipMid = mid(p(at, LM.leftHip), p(at, LM.rightHip));
  const shoulderMid = mid(p(at, LM.leftShoulder), p(at, LM.rightShoulder));
  const kneeMid = mid(p(at, LM.leftKnee), p(at, LM.rightKnee));
  const nose = rel(at, LM.nose);
  const nose0 = rel(address, LM.nose);
  const heel = rel(at, s.trailHeel);
  const heel0 = rel(address, s.trailHeel);

  const headDx = inches(nose.x - nose0.x);
  const headDy = inches(nose.y - nose0.y);
  return {
    spineTilt: trunkTilt(hipMid, shoulderMid),
    trailKneeFlex: 180 - jointAngle(p(at, s.trailHip), p(at, s.trailKnee), p(at, s.trailAnkle)),
    hipFlex: 180 - jointAngle(shoulderMid, hipMid, kneeMid),
    headDx,
    headDy,
    headTotal: Math.hypot(headDx, headDy),
    trailHeelLift: Math.max(0, inches(heel0.y - heel.y)),
  };
}

const DRILLS = {
  wall: {
    name: "Wall drill",
    how: "Set up with your backside just touching a wall. Make slow half swings and keep your lead glute on the wall through impact.",
    dose: "3 sets of 10",
  },
  heelDown: {
    name: "Heel-down drill",
    how: "Hit half-speed shots and keep the trail heel on the ground until the ball is gone.",
    dose: "2 sets of 10",
  },
  pump: {
    name: "Pump drill",
    how: "Swing to the top, pump down to hip height twice while holding your tilt, then swing through.",
    dose: "10 reps",
  },
  headWall: {
    name: "Head-on-wall drill",
    how: "Face-on to a wall, rest your forehead lightly against a folded towel and make slow backswings without losing contact.",
    dose: "2 sets of 10",
  },
  feetTogether: {
    name: "Feet-together swings",
    how: "Hit half shots with your feet touching. Any sway or lunge throws you off balance, so you feel it straight away.",
    dose: "2 sets of 10",
  },
  mirror: {
    name: "Mirror checkpoints",
    how: "In slow motion, pause at address, the top and impact and check your posture in a mirror or on video.",
    dose: "5 slow swings before each session",
  },
} satisfies Record<string, Drill>;

function chooseFix(findings: Finding[]): Fix {
  const failed = (id: Finding["id"]) => findings.some((f) => f.id === id && f.ok === false);
  if (failed("posture")) {
    return {
      id: "posture",
      title: "Keep your hips back and your tilt through impact",
      why: "The trunk stands up coming into the ball (early extension). The hips move toward the ball, the arms lose room, and strikes go thin or out to the right.",
      drills: [DRILLS.wall, DRILLS.heelDown, DRILLS.pump],
      screen:
        "Early extension is often a mobility limit rather than a choice. Screen lead hip internal rotation (the finish needs it at end range), trail hip internal rotation (the backswing loads into it), thoracic rotation, hamstring length and a single-leg squat before coaching it as technique. Ask about low back pain: it is the most common golf injury, and L4–L5 compression peaks near impact at about 6 times body weight.",
      knowledge: ["downswing", "sequence", "low-back"],
    };
  }
  if (failed("heel")) {
    return {
      id: "heel",
      title: "Keep the trail heel down longer",
      why: "The trail heel comes up early, which tends to push the hips toward the ball and the swing out of balance.",
      drills: [DRILLS.heelDown, DRILLS.feetTogether, DRILLS.wall],
      screen:
        "Check ankle dorsiflexion and trail hip internal rotation: when either is limited, the heel lifts to make room. The trail hip has to unload from internal to external rotation in the downswing, and it can't do that from a foot that has already let go.",
      knowledge: ["heel", "downswing"],
    };
  }
  if (failed("head")) {
    return {
      id: "head",
      title: "Keep your head quiet going back",
      why: "The head moves well over 2 inches in the backswing, so the low point of the swing moves and contact gets inconsistent.",
      drills: [DRILLS.headWall, DRILLS.feetTogether, DRILLS.mirror],
      screen:
        "Check thoracic rotation and cervical rotation. The lower thoracic spine should do most of the turn while the neck counter-rotates to keep the head still; when either is limited, the head often sways instead.",
      knowledge: ["backswing", "top"],
    };
  }
  return {
    id: "none",
    title: "No major fault flagged",
    why: "Posture, head and heel are all within the usual ranges on this clip. Film several swings to see whether that holds.",
    drills: [DRILLS.mirror, DRILLS.pump],
    knowledge: ["sequence", "finish"],
  };
}

const fmt = (n: number, digits = 1) => (Number.isFinite(n) ? n.toFixed(digits) : "–");

export function analyzeSwing(input: AnalysisInput, keyFrames?: KeyFrames): AnalysisResult {
  const { frames, width, height, heightInches, handedness, slowMotion } = input;
  const kf = keyFrames ?? detectKeyFrames(frames, height);
  const coverage = frames.length ? frames.filter((f) => f.landmarks).length / frames.length : 0;

  const addressLms = frames[kf.address]?.landmarks ?? null;
  const ppi = addressLms ? scaleAtAddress(addressLms, width, height, heightInches) : null;

  const measure = (i: number): PositionMetrics | null => {
    const lms = frames[i]?.landmarks;
    return lms && addressLms ? measurePosition(lms, addressLms, width, height, ppi, handedness) : null;
  };
  const positions = {
    address: measure(kf.address),
    top: measure(kf.top),
    impact: measure(kf.impact),
    finish: measure(kf.finish),
  };

  let tempo: AnalysisResult["tempo"] = null;
  if (!slowMotion) {
    const backswing = frames[kf.top].t - frames[kf.address].t;
    const downswing = frames[kf.impact].t - frames[kf.top].t;
    if (backswing > 0 && downswing > 0) tempo = { backswing, downswing, ratio: backswing / downswing };
  }

  const findings: Finding[] = [];
  const { address, top, impact } = positions;
  const downTheLine = input.view === "down-the-line";

  // Set-up and forward tilt are sagittal-plane angles, which only a down-the-line camera
  // sees. Face on, the same trunk line is side-bend, so it gets its own check instead.
  if (downTheLine && address) {
    const knee = address.trailKneeFlex;
    findings.push({
      id: "setup",
      label: "Knee flex at address",
      value: `${fmt(knee, 0)}°`,
      ok: knee >= ADDRESS_KNEE_FLEX_DEG.min && knee <= ADDRESS_KNEE_FLEX_DEG.max,
      detail: `Trail knee ${fmt(knee, 0)}° and hips ${fmt(address.hipFlex, 0)}° at address, against a reference of ${
        ADDRESS_KNEE_FLEX_DEG.min
      }–${ADDRESS_KNEE_FLEX_DEG.max}° at the knees and ${ADDRESS_HIP_FLEX_DEG.min}–${
        ADDRESS_HIP_FLEX_DEG.max
      }° at the hips. Knee angles read low in loose trousers.`,
      knowledge: "address",
    });
  }
  if (downTheLine && address && impact) {
    const lost = address.spineTilt - impact.spineTilt;
    findings.push({
      id: "posture",
      label: "Posture held to impact",
      value: `${fmt(lost, 0)}° lost`,
      ok: lost <= THRESHOLDS.postureLostDeg,
      detail: `Spine tilt ${fmt(address.spineTilt, 0)}° at address, ${fmt(top?.spineTilt ?? NaN, 0)}° at the top, ${fmt(
        impact.spineTilt,
        0,
      )}° at impact. Good players hold their address tilt, or close to it, through impact, with the pelvis tilting posteriorly as the trunk unwinds.`,
      knowledge: "downswing",
    });
  }
  if (!downTheLine && impact) {
    const bend = impact.spineTilt;
    findings.push({
      id: "side-bend",
      label: "Trunk side-bend at impact",
      value: `${fmt(bend, 0)}°`,
      ok: Math.abs(bend - IMPACT_SIDE_BEND_DEG) <= IMPACT_SIDE_BEND_TOLERANCE_DEG,
      detail: `The trunk is side-bent ${fmt(bend, 0)}° at impact${
        address ? `, from ${fmt(address.spineTilt, 0)}° at address` : ""
      }. The reference is about ${IMPACT_SIDE_BEND_DEG}° toward the trail side. Well past it usually means hanging back; well short of it, a trunk that slid toward the target.`,
      knowledge: "downswing",
    });
  }
  if (top) {
    findings.push({
      id: "head",
      label: "Head movement going back",
      value: `${fmt(top.headTotal)}"`,
      ok: !(top.headTotal > THRESHOLDS.headAtTopIn),
      detail: `The head moved ${fmt(top.headTotal)}" by the top${
        impact ? ` and ${fmt(impact.headTotal)}" by impact` : ""
      }. Within about 2" going back is a quiet head: the neck counter-rotates while the trunk turns.`,
      knowledge: "backswing",
    });
  }
  if (impact) {
    findings.push({
      id: "heel",
      label: "Trail heel at impact",
      value: `${fmt(impact.trailHeelLift)}" up`,
      ok: !(impact.trailHeelLift > THRESHOLDS.heelAtImpactIn),
      detail: `The trail heel should stay down until trunk unwinding pulls it off after impact. Trail knee flex ${fmt(
        address?.trailKneeFlex ?? NaN,
        0,
      )}° at address and ${fmt(impact.trailKneeFlex, 0)}° at impact: an early heel usually comes with the knee driving in.`,
      knowledge: "heel",
    });
  }

  return { keyFrames: kf, positions, pixelsPerInch: ppi, tempo, findings, fix: chooseFix(findings), coverage };
}
