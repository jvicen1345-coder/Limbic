/** Deadlift, cable row and bench press analysis from pose landmarks, for /pro/movement-analysis.
 *
 *  All three are filmed from the side, with one phone camera. The hands stand in for the bar
 *  or handle (the pose model sees wrists, not barbells), and inches are scaled from the
 *  person's height through their leg and trunk lengths, which works lying on a bench as well
 *  as standing. Spine rounding is not measured: the model has no points along the spine, so
 *  the page says to check it on the stills.
 *
 *  The thresholds are screening flags, labelled as such on the page, not diagnostic cut-offs:
 *  the useful read is one person's reps and sessions against each other. */

import { jointAngle, LM, scaleAtAddress, smooth, trunkTilt, type Landmark, type PoseFrame } from "./movement-analysis";
import { coverageOf, px, visibleSide, type LegSide, type Pt } from "./squat-analysis";
import type { KeyFrameSlot, MovementReport, ReferenceNote, ReportDrill, ReportFinding, ReportFix } from "./movement-types";

export interface LiftInput {
  frames: PoseFrame[];
  width: number;
  height: number;
  heightInches: number;
}

export const LIFT_FLAGS = {
  /** Deadlift: hips rising this much more than the shoulders off the floor. */
  hipShootIn: 3,
  /** Deadlift: hands drifting this far from mid-foot during the pull. */
  barDriftIn: 3,
  /** Deadlift: leaning back past vertical at lockout. */
  lockoutLeanDeg: 10,
  /** Deadlift: hip or knee angle short of this at lockout reads as unfinished. */
  lockoutAngleDeg: 165,
  /** Row: trunk travel between the reach and the pull. */
  trunkSwingDeg: 15,
  /** Row: leaning back past vertical at the pull. */
  rowLeanBackDeg: 15,
  /** Row: shoulder rising toward the ear at the pull. */
  shrugIn: 1,
  /** Bench: bar touching closer to the shoulder than this, or further down than the max. */
  touchMinIn: 0.5,
  touchMaxIn: 7,
  /** Bench: forearm off vertical at the bottom. */
  forearmDeg: 15,
  /** Bench: bar finishing this far from over the shoulder. */
  lockoutOffsetIn: 3,
  /** Bench: hips rising off the bench. */
  hipLiftIn: 1,
} as const;

export const LIFT_REFERENCES = {
  deadlift: {
    title: "Deadlift",
    points: [
      "Off the floor the hips and shoulders should rise together. Hips shooting up first turns the lift into a stiff-legged pull and loads the low back.",
      "The bar should stay over mid-foot, close to the legs, the whole way up. The hands stand in for the bar here.",
      "At lockout, stand tall with hips and knees straight. Leaning back past vertical extends the lumbar spine rather than the hips.",
      "Spine rounding is not measured: the pose model has no points along the spine. Check the start and knee-height stills for it.",
    ],
  },
  row: {
    title: "Cable row",
    points: [
      "The trunk should stay close to still: the arms and shoulder blades do the pull. A trunk that rocks back and forth uses momentum.",
      "Finish with the shoulder blades back and down. The shoulder rising toward the ear is upper trapezius taking over.",
      "Leaning back past vertical at the pull is the most common way to add momentum.",
    ],
  },
  bench: {
    title: "Bench press",
    points: [
      "From the side, the bar comes down to the lower chest, below the shoulder joint, and presses back up to over the shoulder.",
      "At the bottom the forearm should be close to vertical under the bar, so the press goes straight up through it.",
      "The hips stay on the bench. Leg drive pushes through the floor, not the hips up.",
      "Elbow flare and grip width need a camera from the head or feet end; they are not measured here.",
    ],
  },
} satisfies Record<string, ReferenceNote>;

const DRILLS = {
  pausedDeadlift: {
    name: "Paused deadlift",
    how: "Pause two seconds with the bar just below the knee, hips and shoulders in the same position as off the floor, then finish.",
    dose: "3 sets of 4",
  },
  tempoDeadlift: {
    name: "Tempo deadlift",
    how: "Push the floor away for a slow three-count until the bar passes the knee, chest and hips rising together.",
    dose: "3 sets of 5",
  },
  gobletSquat: {
    name: "Goblet squat",
    how: "A weight held at the chest, sit down between the heels and stand, feeling the legs drive.",
    dose: "3 sets of 8",
  },
  straightArmPulldown: {
    name: "Straight-arm pulldown",
    how: "At a cable, arms straight, sweep the bar to the thighs by pulling the shoulders down. This is the lat tension that keeps the bar close.",
    dose: "3 sets of 12",
  },
  rdlContact: {
    name: "Romanian deadlift, bar on the legs",
    how: "Hinge with the bar brushing the thighs the whole way down and up. If it leaves the legs, the weight is too heavy.",
    dose: "3 sets of 8",
  },
  hipLockout: {
    name: "Banded hip lockout",
    how: "A band behind the hips from a rack, hinge forward and finish by squeezing the glutes, ribs down. Stop at straight, not past it.",
    dose: "3 sets of 12",
  },
  deadBug: {
    name: "Dead bug",
    how: "On your back, arms up and knees bent to 90°, lower the opposite arm and leg without the low back leaving the floor.",
    dose: "3 sets of 8 each side",
  },
  chestSupportedRow: {
    name: "Chest-supported row",
    how: "Chest on an incline bench, row with the trunk pinned, pause with the shoulder blades squeezed.",
    dose: "3 sets of 10",
  },
  halfKneelingRow: {
    name: "Half-kneeling single-arm cable row",
    how: "Half-kneeling, row one arm without the trunk turning or leaning back.",
    dose: "3 sets of 10 each side",
  },
  tempoRow: {
    name: "Tempo cable row",
    how: "One second in, a two-second squeeze with the shoulder blades back and down, three seconds out. Trunk still.",
    dose: "3 sets of 8",
  },
  scapDepressionRow: {
    name: "Shoulders-down row",
    how: "Before each rep, draw the shoulders down away from the ears, then row keeping them there. Use a lighter weight.",
    dose: "3 sets of 10",
  },
  proneY: {
    name: "Prone Y raise",
    how: "Face down on an incline bench, thumbs up, raise the arms into a Y by drawing the shoulder blades down and back.",
    dose: "3 sets of 10",
  },
  feetFlatPause: {
    name: "Paused bench, glutes down",
    how: "Feet flat and planted, glutes on the bench. Pause one second on the chest, then press without the hips leaving the bench.",
    dose: "3 sets of 5",
  },
  gluteBridgeHold: {
    name: "Bench setup drill",
    how: "Set the feet, squeeze the glutes and drive the feet into the floor without lifting the hips. Hold 10 seconds before unracking.",
    dose: "3 holds of 10 seconds",
  },
  pausedLowerChest: {
    name: "Paused bench to the lower chest",
    how: "Lower the bar to just below the nipple line, pause one second, press back up toward over the shoulders.",
    dose: "3 sets of 5",
  },
  scapSetup: {
    name: "Shoulder blade setup",
    how: "Before unracking, pull the shoulder blades back and down into the bench and keep them there for the whole set.",
    dose: "2 sets of 5 practice unracks",
  },
  pinPress: {
    name: "Pin press",
    how: "Press from pins set an inch above the chest, starting each rep with the forearm vertical under the bar.",
    dose: "3 sets of 5",
  },
  tempoBench: {
    name: "Tempo bench press",
    how: "Three seconds down with the forearms stacked under the bar, a short pause, then press.",
    dose: "3 sets of 6",
  },
} satisfies Record<string, ReportDrill>;

const fmt = (n: number, digits = 0) => (Number.isFinite(n) ? n.toFixed(digits) : "–");
const deg = (rad: number) => (rad * 180) / Math.PI;

/** Body points on one side, arms included. Ears are 7 and 8 in the pose model. */
function sideOf(s: LegSide) {
  return s === "left"
    ? {
        ear: 7,
        shoulder: LM.leftShoulder,
        elbow: LM.leftElbow,
        wrist: LM.leftWrist,
        hip: LM.leftHip,
        knee: LM.leftKnee,
        ankle: LM.leftAnkle,
        heel: LM.leftHeel,
        toe: LM.leftFootIndex,
      }
    : {
        ear: 8,
        shoulder: LM.rightShoulder,
        elbow: LM.rightElbow,
        wrist: LM.rightWrist,
        hip: LM.rightHip,
        knee: LM.rightKnee,
        ankle: LM.rightAnkle,
        heel: LM.rightHeel,
        toe: LM.rightFootIndex,
      };
}

type Side = ReturnType<typeof sideOf>;

/** One landmark per found frame, smoothed, in pixels; null where nobody was found. */
function series(frames: PoseFrame[], w: number, h: number, pick: (lms: Landmark[]) => number, axis: "x" | "y") {
  return smooth(
    frames.map((f) => (f.landmarks ? pick(f.landmarks) * (axis === "x" ? w : h) : null)),
    2,
  );
}

const foundIdx = (frames: PoseFrame[]) => frames.map((f, i) => (f.landmarks ? i : -1)).filter((i) => i >= 0);

/** Three frames around an extreme of a series: the extreme ("peak"), the most opposite frame
 *  before it, and the most opposite after it. With several reps this picks the deepest. */
function aroundPeak(frames: PoseFrame[], values: (number | null)[], peakIsMax: boolean) {
  const found = foundIdx(frames);
  if (found.length < 3) {
    const last = Math.max(0, frames.length - 1);
    return { before: 0, peak: Math.floor(last / 2), after: last };
  }
  const v = (i: number) => values[i] as number;
  const better = (a: number, b: number) => (peakIsMax ? v(a) > v(b) : v(a) < v(b));
  let peak = found[0];
  for (const i of found) if (better(i, peak)) peak = i;
  const pre = found.filter((i) => i < peak);
  const post = found.filter((i) => i > peak);
  let before = pre.length ? pre[0] : peak;
  for (const i of pre) if (better(before, i)) before = i;
  let after = post.length ? post[0] : peak;
  for (const i of post) if (better(after, i)) after = i;
  return { before, peak, after };
}

/* ── Deadlift ─────────────────────────────────────────────────────────────────────────── */

export interface DeadliftKeyFrames {
  start: number;
  knee: number;
  lockout: number;
}

/** Lockout: the hands at their highest. Start: the hands at their lowest before that, so
 *  setting the bar down at the end of a clip doesn't read as the start. Knee height: the
 *  first frame between them with the hands at or above the knee. */
export function detectDeadliftKeyFrames(frames: PoseFrame[], width: number, height: number): DeadliftKeyFrames {
  const s = sideOf(visibleSide(frames));
  const wrist = series(frames, width, height, (l) => l[s.wrist].y, "y");
  const knee = series(frames, width, height, (l) => l[s.knee].y, "y");
  const found = foundIdx(frames);
  if (found.length < 3) {
    const last = Math.max(0, frames.length - 1);
    return { start: 0, knee: Math.floor(last / 2), lockout: last };
  }
  const { before: start, peak: lockout } = aroundPeak(frames, wrist, false);
  const between = found.filter((i) => i > start && i < lockout);
  const atKnee = between.find((i) => (wrist[i] as number) <= (knee[i] as number));
  const kneeFrame = atKnee ?? (between.length ? between[Math.floor(between.length / 2)] : start);
  return { start, knee: kneeFrame, lockout };
}

export function analyzeDeadlift(input: LiftInput, keyFrames?: DeadliftKeyFrames): MovementReport {
  const { frames, width: w, height: h, heightInches } = input;
  const kf = keyFrames ?? detectDeadliftKeyFrames(frames, w, h);
  const s = sideOf(visibleSide(frames));
  const startL = frames[kf.start]?.landmarks;
  const kneeL = frames[kf.knee]?.landmarks;
  const lockL = frames[kf.lockout]?.landmarks;
  const findings: ReportFinding[] = [];
  const metrics: Record<string, number | null> = {
    startBack: null,
    hipShoot: null,
    barDrift: null,
    lockoutLean: null,
    lockoutHip: null,
  };

  if (startL && kneeL && lockL) {
    const p = (lms: Landmark[], i: number) => px(lms[i], w, h);
    const ppi = scaleAtAddress(startL, w, h, heightInches);
    const inches = (v: number) => (ppi ? v / ppi : NaN);
    // Which way the person faces: the toes point forward.
    const forward = Math.sign(p(startL, s.toe).x - p(startL, s.heel).x) || 1;

    const startBack = trunkTilt(p(startL, s.hip), p(startL, s.shoulder));
    const hipRise = p(startL, s.hip).y - p(kneeL, s.hip).y;
    const shoulderRise = p(startL, s.shoulder).y - p(kneeL, s.shoulder).y;
    const hipShoot = inches(hipRise - shoulderRise);

    let drift = 0;
    let driftWay = 1;
    for (let i = kf.start; i <= kf.lockout; i++) {
      const l = frames[i]?.landmarks;
      if (!l) continue;
      const midFoot = (p(l, s.heel).x + p(l, s.toe).x) / 2;
      const d = (p(l, s.wrist).x - midFoot) * forward;
      if (Math.abs(d) > Math.abs(drift)) {
        drift = d;
        driftWay = Math.sign(d) || 1;
      }
    }
    const barDrift = Math.abs(inches(drift));

    const lh = p(lockL, s.hip);
    const ls = p(lockL, s.shoulder);
    const lockoutLean = deg(Math.atan2(-(ls.x - lh.x) * forward, lh.y - ls.y));
    const lockoutHip = jointAngle(ls, lh, p(lockL, s.knee));
    const lockoutKnee = jointAngle(lh, p(lockL, s.knee), p(lockL, s.ankle));
    Object.assign(metrics, { startBack, hipShoot, barDrift, lockoutLean, lockoutHip });

    findings.push({
      id: "start",
      label: "Start position",
      value: `${fmt(startBack)}° back angle`,
      ok: null,
      detail: `Off the floor the trunk is ${fmt(startBack)}° from vertical, with the hip ${
        p(startL, s.hip).y < p(startL, s.knee).y ? "above" : "level with or below"
      } the knee. Check the still for a rounded back: it isn't measured.`,
      reference: LIFT_REFERENCES.deadlift,
    });
    findings.push({
      id: "hips",
      label: "Hips and shoulders together",
      value: `${fmt(hipShoot, 1)}"`,
      ok: !(hipShoot > LIFT_FLAGS.hipShootIn),
      detail: `By knee height the hips rose ${fmt(inches(hipRise), 1)}" and the shoulders ${fmt(
        inches(shoulderRise),
        1,
      )}". More than about ${LIFT_FLAGS.hipShootIn}" of difference means the hips shot up first.`,
      reference: LIFT_REFERENCES.deadlift,
    });
    findings.push({
      id: "bar",
      label: "Bar over mid-foot",
      value: `${fmt(barDrift, 1)}"`,
      ok: !(barDrift > LIFT_FLAGS.barDriftIn),
      detail: `The hands drifted up to ${fmt(barDrift, 1)}" ${
        driftWay > 0 ? "in front of" : "behind"
      } mid-foot during the pull. Within about ${LIFT_FLAGS.barDriftIn}" keeps the bar close.`,
      reference: LIFT_REFERENCES.deadlift,
    });
    const unfinished = lockoutHip < LIFT_FLAGS.lockoutAngleDeg || lockoutKnee < LIFT_FLAGS.lockoutAngleDeg;
    findings.push({
      id: "lockout",
      label: "Lockout",
      value: lockoutLean > 0 ? `${fmt(lockoutLean)}° back` : unfinished ? "Not finished" : "Tall",
      ok: !(lockoutLean > LIFT_FLAGS.lockoutLeanDeg) && !unfinished,
      detail: `At the top the hip is at ${fmt(lockoutHip)}° and the knee at ${fmt(lockoutKnee)}° (180° is straight), and the trunk is ${fmt(
        Math.abs(lockoutLean),
      )}° ${lockoutLean > 0 ? "behind" : "in front of"} vertical.`,
      reference: LIFT_REFERENCES.deadlift,
    });
  }

  const failed = (id: string) => findings.some((f) => f.id === id && f.ok === false);
  let fix: ReportFix;
  if (failed("hips")) {
    fix = {
      id: "dl-hips",
      title: "Push the floor away: chest and hips rise together",
      why: "The hips rise before the bar moves, so the legs straighten early and the back does the lifting off the floor.",
      drills: [DRILLS.pausedDeadlift, DRILLS.tempoDeadlift, DRILLS.gobletSquat],
      screen:
        "Screen hamstring length (90/90 active knee extension) and ankle dorsiflexion. If either is limited, the hips may be setting up too low for this person: try a higher start before cueing harder.",
      references: [LIFT_REFERENCES.deadlift],
    };
  } else if (failed("bar")) {
    fix = {
      id: "dl-bar",
      title: "Keep the bar on the legs",
      why: "The bar drifts away from mid-foot, so the load swings in front of the body and the back has to hold it.",
      drills: [DRILLS.straightArmPulldown, DRILLS.rdlContact, DRILLS.pausedDeadlift],
      screen: "Usually technique: lat tension and setup. Check the start still for the shoulders well ahead of the bar.",
      references: [LIFT_REFERENCES.deadlift],
    };
  } else if (failed("lockout")) {
    fix = {
      id: "dl-lockout",
      title: "Finish with the glutes, ribs down",
      why: "The top of the lift is either unfinished or leans back, which extends the low back instead of the hips.",
      drills: [DRILLS.hipLockout, DRILLS.deadBug, DRILLS.rdlContact],
      screen: "Ask about low back pain at lockout. Check hip extension range (Thomas test) if the hips never reach straight.",
      references: [LIFT_REFERENCES.deadlift],
    };
  } else {
    fix = {
      id: "none",
      title: "No major fault flagged",
      why: "Hips and shoulders rise together, the bar stays close and the lockout is tall on this clip. Check the stills for back rounding before adding load.",
      drills: [DRILLS.tempoDeadlift, DRILLS.pausedDeadlift],
      references: [LIFT_REFERENCES.deadlift],
    };
  }

  const slots: KeyFrameSlot[] = [
    { key: "start", label: "Start", index: kf.start },
    { key: "knee", label: "Knee height", index: kf.knee },
    { key: "lockout", label: "Lockout", index: kf.lockout },
  ];
  return {
    movement: "deadlift",
    keyFrames: slots,
    stats: [
      { label: "hips rise ahead of shoulders", value: metrics.hipShoot == null ? "–" : `${fmt(metrics.hipShoot, 1)}"` },
      { label: "bar drift from mid-foot", value: metrics.barDrift == null ? "–" : `${fmt(metrics.barDrift, 1)}"` },
      { label: "lean back at lockout", value: metrics.lockoutLean == null ? "–" : `${fmt(metrics.lockoutLean)}°` },
    ],
    findings,
    fix,
    metrics,
    coverage: coverageOf(frames),
  };
}

/* ── Cable row ────────────────────────────────────────────────────────────────────────── */

export interface RowKeyFrames {
  reach: number;
  pull: number;
  return: number;
}

/** Which way is forward for a row: the hands are in front of the shoulders most of the time. */
function rowForward(frames: PoseFrame[], s: Side) {
  let sum = 0;
  for (const f of frames) if (f.landmarks) sum += f.landmarks[s.wrist].x - f.landmarks[s.shoulder].x;
  return Math.sign(sum) || 1;
}

/** Pull: the hands closest to the body. Reach: furthest out before it. Return: furthest out
 *  after it. */
export function detectRowKeyFrames(frames: PoseFrame[], width: number, height: number): RowKeyFrames {
  const s = sideOf(visibleSide(frames));
  const forward = rowForward(frames, s);
  const reach = series(frames, width, height, (l) => (l[s.wrist].x - l[s.shoulder].x) * forward, "x");
  const { before, peak, after } = aroundPeak(frames, reach, false);
  return { reach: before, pull: peak, return: after };
}

export function analyzeCableRow(input: LiftInput, keyFrames?: RowKeyFrames): MovementReport {
  const { frames, width: w, height: h, heightInches } = input;
  const kf = keyFrames ?? detectRowKeyFrames(frames, w, h);
  const s = sideOf(visibleSide(frames));
  const forward = rowForward(frames, s);
  const reachL = frames[kf.reach]?.landmarks;
  const pullL = frames[kf.pull]?.landmarks;
  const findings: ReportFinding[] = [];
  const metrics: Record<string, number | null> = { trunkSwing: null, leanBack: null, shrug: null, elbowTravel: null };

  if (reachL && pullL) {
    const p = (lms: Landmark[], i: number) => px(lms[i], w, h);
    const ppi = scaleAtAddress(reachL, w, h, heightInches);
    const inches = (v: number) => (ppi ? v / ppi : NaN);
    /** Trunk angle from vertical, positive leaning forward toward the cable. */
    const lean = (l: Landmark[]) => {
      const hip = p(l, s.hip);
      const sh = p(l, s.shoulder);
      return deg(Math.atan2((sh.x - hip.x) * forward, hip.y - sh.y));
    };
    const trunkSwing = lean(reachL) - lean(pullL);
    const leanBack = -lean(pullL);
    const earGap = (l: Landmark[]) => p(l, s.shoulder).y - p(l, s.ear).y;
    const shrug = inches(earGap(reachL) - earGap(pullL));
    const elbowTravel = inches((p(pullL, s.shoulder).x - p(pullL, s.elbow).x) * forward);
    const handTravel = inches((p(reachL, s.wrist).x - p(pullL, s.wrist).x) * forward);
    Object.assign(metrics, { trunkSwing, leanBack, shrug, elbowTravel });

    findings.push({
      id: "trunk",
      label: "Trunk still",
      value: `${fmt(trunkSwing)}° swing`,
      ok: !(trunkSwing > LIFT_FLAGS.trunkSwingDeg) && !(leanBack > LIFT_FLAGS.rowLeanBackDeg),
      detail: `The trunk went from ${fmt(lean(reachL))}° forward at the reach to ${fmt(Math.abs(leanBack))}° ${
        leanBack > 0 ? "back" : "forward"
      } at the pull. More than ${LIFT_FLAGS.trunkSwingDeg}° of swing, or leaning back past ${
        LIFT_FLAGS.rowLeanBackDeg
      }°, means momentum is doing the work.`,
      reference: LIFT_REFERENCES.row,
    });
    findings.push({
      id: "shrug",
      label: "Shoulders down",
      value: `${fmt(Math.max(0, shrug), 1)}"`,
      ok: !(shrug > LIFT_FLAGS.shrugIn),
      detail: `The shoulder rose ${fmt(Math.max(0, shrug), 1)}" toward the ear from the reach to the pull. It should stay down.`,
      reference: LIFT_REFERENCES.row,
    });
    findings.push({
      id: "range",
      label: "Range",
      value: `${fmt(handTravel, 1)}" hand travel`,
      ok: null,
      detail: `The hands travelled ${fmt(handTravel, 1)}" and the elbow finished ${fmt(Math.abs(elbowTravel), 1)}" ${
        elbowTravel >= 0 ? "behind" : "in front of"
      } the shoulder.`,
      reference: LIFT_REFERENCES.row,
    });
  }

  const failed = (id: string) => findings.some((f) => f.id === id && f.ok === false);
  let fix: ReportFix;
  if (failed("trunk")) {
    fix = {
      id: "row-trunk",
      title: "Keep the trunk still: let the arms and shoulder blades pull",
      why: "The trunk rocks forward and back, so momentum moves the weight instead of the upper back.",
      drills: [DRILLS.chestSupportedRow, DRILLS.halfKneelingRow, DRILLS.tempoRow],
      screen:
        "Seated with the legs straight, tight hamstrings tip the pelvis back and the trunk makes up for it: screen 90/90 active knee extension, or bend the knees more.",
      references: [LIFT_REFERENCES.row],
    };
  } else if (failed("shrug")) {
    fix = {
      id: "row-shrug",
      title: "Shoulders down, then back",
      why: "The shoulder rises toward the ear as you pull, so the upper trapezius does work meant for the mid back and lats.",
      drills: [DRILLS.scapDepressionRow, DRILLS.proneY, DRILLS.straightArmPulldown],
      screen: "Usually control rather than mobility. Ask about neck or shoulder pain, and lighten the load until the shoulders stay down.",
      references: [LIFT_REFERENCES.row],
    };
  } else {
    fix = {
      id: "none",
      title: "No major fault flagged",
      why: "The trunk stays still and the shoulders stay down on this clip. Add load or a pause at the pull.",
      drills: [DRILLS.tempoRow, DRILLS.halfKneelingRow],
      references: [LIFT_REFERENCES.row],
    };
  }

  return {
    movement: "cable-row",
    keyFrames: [
      { key: "reach", label: "Reach", index: kf.reach },
      { key: "pull", label: "Pull", index: kf.pull },
      { key: "return", label: "Return", index: kf.return },
    ],
    stats: [
      { label: "trunk swing", value: metrics.trunkSwing == null ? "–" : `${fmt(metrics.trunkSwing)}°` },
      { label: "lean back at the pull", value: metrics.leanBack == null ? "–" : `${fmt(metrics.leanBack)}°` },
      { label: "shoulder shrug", value: metrics.shrug == null ? "–" : `${fmt(Math.max(0, metrics.shrug), 1)}"` },
    ],
    findings,
    fix,
    metrics,
    coverage: coverageOf(frames),
  };
}

/* ── Bench press ──────────────────────────────────────────────────────────────────────── */

export interface BenchKeyFrames {
  start: number;
  bottom: number;
  lockout: number;
}

/** Bottom: the hands at their lowest. Start and lockout: the highest before and after. */
export function detectBenchKeyFrames(frames: PoseFrame[], width: number, height: number): BenchKeyFrames {
  const s = sideOf(visibleSide(frames));
  const wrist = series(frames, width, height, (l) => l[s.wrist].y, "y");
  const { before, peak, after } = aroundPeak(frames, wrist, true);
  return { start: before, bottom: peak, lockout: after };
}

export function analyzeBenchPress(input: LiftInput, keyFrames?: BenchKeyFrames): MovementReport {
  const { frames, width: w, height: h, heightInches } = input;
  const kf = keyFrames ?? detectBenchKeyFrames(frames, w, h);
  const s = sideOf(visibleSide(frames));
  const startL = frames[kf.start]?.landmarks;
  const bottomL = frames[kf.bottom]?.landmarks;
  const lockL = frames[kf.lockout]?.landmarks;
  const findings: ReportFinding[] = [];
  const metrics: Record<string, number | null> = {
    touchPoint: null,
    forearm: null,
    lockoutOffset: null,
    hipLift: null,
    elbowBottom: null,
  };

  if (startL && bottomL && lockL) {
    const p = (lms: Landmark[], i: number) => px(lms[i], w, h);
    const ppi = scaleAtAddress(startL, w, h, heightInches);
    const inches = (v: number) => (ppi ? v / ppi : NaN);
    // Lying down: positive is from the shoulder toward the feet.
    const towardFeet = Math.sign(p(startL, s.ankle).x - p(startL, s.shoulder).x) || 1;

    const touchPoint = inches((p(bottomL, s.wrist).x - p(bottomL, s.shoulder).x) * towardFeet);
    const el: Pt = p(bottomL, s.elbow);
    const wr: Pt = p(bottomL, s.wrist);
    const forearm = deg(Math.atan2(Math.abs(wr.x - el.x), Math.abs(el.y - wr.y) || 1e-6));
    const elbowBottom = jointAngle(p(bottomL, s.shoulder), el, wr);
    const lockoutOffset = inches((p(lockL, s.wrist).x - p(lockL, s.shoulder).x) * towardFeet);
    let highestHip = p(startL, s.hip).y;
    for (let i = kf.start; i <= kf.lockout; i++) {
      const l = frames[i]?.landmarks;
      if (l) highestHip = Math.min(highestHip, p(l, s.hip).y);
    }
    const hipLift = inches(p(startL, s.hip).y - highestHip);
    Object.assign(metrics, { touchPoint, forearm, lockoutOffset, hipLift, elbowBottom });

    findings.push({
      id: "touch",
      label: "Touch point",
      value: `${fmt(touchPoint, 1)}" below the shoulder`,
      ok: touchPoint >= LIFT_FLAGS.touchMinIn && touchPoint <= LIFT_FLAGS.touchMaxIn,
      detail: `At the bottom the hands are ${fmt(Math.abs(touchPoint), 1)}" ${
        touchPoint >= 0 ? "toward the feet from" : "toward the head from"
      } the shoulder joint, with the elbow at ${fmt(elbowBottom)}°. The lower chest sits a few inches below the shoulder.`,
      reference: LIFT_REFERENCES.bench,
    });
    findings.push({
      id: "forearm",
      label: "Forearm under the bar",
      value: `${fmt(forearm)}°`,
      ok: !(forearm > LIFT_FLAGS.forearmDeg),
      detail: `At the bottom the forearm is ${fmt(forearm)}° off vertical. Within about ${LIFT_FLAGS.forearmDeg}° the press goes straight up through it.`,
      reference: LIFT_REFERENCES.bench,
    });
    findings.push({
      id: "lockout",
      label: "Lockout over the shoulder",
      value: `${fmt(Math.abs(lockoutOffset), 1)}"`,
      ok: !(Math.abs(lockoutOffset) > LIFT_FLAGS.lockoutOffsetIn),
      detail: `At the top the hands are ${fmt(Math.abs(lockoutOffset), 1)}" ${
        lockoutOffset >= 0 ? "toward the feet from" : "toward the head from"
      } the shoulder joint. Over the shoulder is the balanced finish.`,
      reference: LIFT_REFERENCES.bench,
    });
    findings.push({
      id: "hips",
      label: "Hips on the bench",
      value: `${fmt(Math.max(0, hipLift), 1)}"`,
      ok: !(hipLift > LIFT_FLAGS.hipLiftIn),
      detail: `The hips rose ${fmt(Math.max(0, hipLift), 1)}" during the rep. They should stay on the bench.`,
      reference: LIFT_REFERENCES.bench,
    });
  }

  const failed = (id: string) => findings.some((f) => f.id === id && f.ok === false);
  let fix: ReportFix;
  if (failed("hips")) {
    fix = {
      id: "bench-hips",
      title: "Glutes stay on the bench",
      why: "The hips lift to shorten the press, which arches the low back and turns it into a different lift.",
      drills: [DRILLS.gluteBridgeHold, DRILLS.feetFlatPause, DRILLS.tempoBench],
      screen: "Usually setup and load. Ask about low back pain, and lighten the bar until the hips stay down.",
      references: [LIFT_REFERENCES.bench],
    };
  } else if (failed("touch") || failed("lockout")) {
    fix = {
      id: "bench-path",
      title: "Lower chest down, over the shoulder up",
      why: "The bar comes down too high or too low, or finishes away from over the shoulder, so the shoulder works at a poor angle.",
      drills: [DRILLS.pausedLowerChest, DRILLS.scapSetup, DRILLS.tempoBench],
      screen: "A bar that touches high often goes with shoulder blades that lose their setup. Ask about shoulder pain at the bottom.",
      references: [LIFT_REFERENCES.bench],
    };
  } else if (failed("forearm")) {
    fix = {
      id: "bench-stack",
      title: "Stack the forearm under the bar",
      why: "At the bottom the forearm angles away from vertical, so part of the press pushes sideways instead of up.",
      drills: [DRILLS.pinPress, DRILLS.tempoBench, DRILLS.pausedLowerChest],
      screen: "Usually grip width and touch point. Try a grip that puts the forearm vertical at the bottom.",
      references: [LIFT_REFERENCES.bench],
    };
  } else {
    fix = {
      id: "none",
      title: "No major fault flagged",
      why: "The bar touches the lower chest, the forearm stays stacked and the hips stay down on this clip.",
      drills: [DRILLS.tempoBench, DRILLS.pausedLowerChest],
      references: [LIFT_REFERENCES.bench],
    };
  }

  return {
    movement: "bench-press",
    keyFrames: [
      { key: "start", label: "Start", index: kf.start },
      { key: "bottom", label: "Bottom", index: kf.bottom },
      { key: "lockout", label: "Lockout", index: kf.lockout },
    ],
    stats: [
      { label: "touch point below the shoulder", value: metrics.touchPoint == null ? "–" : `${fmt(metrics.touchPoint, 1)}"` },
      { label: "forearm off vertical", value: metrics.forearm == null ? "–" : `${fmt(metrics.forearm)}°` },
      { label: "hip lift", value: metrics.hipLift == null ? "–" : `${fmt(Math.max(0, metrics.hipLift), 1)}"` },
    ],
    findings,
    fix,
    metrics,
    coverage: coverageOf(frames),
  };
}
