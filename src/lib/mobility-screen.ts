/** Mobility screen for Movement Analysis: the clinician's own measurements, read against the
 *  fault the video found, to answer the question a swing app can't: is this a mobility limit
 *  or a technique habit?
 *
 *  The flags are screening thresholds stated on the page, not diagnoses. Which screens matter
 *  depends on the fault (relevantScreens), and for golf on which side leads.
 *  Client-safe, plain functions. */

import type { MovementKind, ReferenceNote } from "./movement-types";

export type ScreenKey =
  | "hipIrLeft"
  | "hipIrRight"
  | "thoracicLeft"
  | "thoracicRight"
  | "akeLeft"
  | "akeRight"
  | "dfLeft"
  | "dfRight";

export type MobilityScreen = Partial<Record<ScreenKey, number>>;

type Test = "hipIr" | "thoracic" | "ake" | "df";

interface TestDef {
  label: string;
  how: string;
  unit: string;
  /** True when the value counts as limited. */
  limited: (v: number) => boolean;
  flag: string;
  /** Side-to-side difference that counts as an asymmetry, when one applies. */
  asymmetry?: number;
}

export const SCREEN_TESTS: Record<Test, TestDef> = {
  hipIr: {
    label: "Hip internal rotation",
    how: "Seated or prone, goniometer",
    unit: "°",
    limited: (v) => v < 30,
    flag: "under 30°",
    asymmetry: 10,
  },
  thoracic: {
    label: "Thoracic rotation",
    how: "Seated, arms crossed, pelvis fixed",
    unit: "°",
    limited: (v) => v < 45,
    flag: "under 45°",
    asymmetry: 10,
  },
  ake: {
    label: "Active knee extension (90/90)",
    how: "Degrees short of full knee extension",
    unit: "° short",
    limited: (v) => v > 20,
    flag: "more than 20° short",
  },
  df: {
    label: "Ankle dorsiflexion (knee-to-wall)",
    how: "Toe-to-wall distance with the heel down",
    unit: "cm",
    limited: (v) => v < 10,
    flag: "under 10 cm",
  },
};

export const SCREEN_FIELDS: { key: ScreenKey; test: Test; side: "left" | "right" }[] = [
  { key: "hipIrLeft", test: "hipIr", side: "left" },
  { key: "hipIrRight", test: "hipIr", side: "right" },
  { key: "thoracicLeft", test: "thoracic", side: "left" },
  { key: "thoracicRight", test: "thoracic", side: "right" },
  { key: "akeLeft", test: "ake", side: "left" },
  { key: "akeRight", test: "ake", side: "right" },
  { key: "dfLeft", test: "df", side: "left" },
  { key: "dfRight", test: "df", side: "right" },
];

export const SCREEN_REFERENCE: ReferenceNote = {
  title: "Screening flags",
  points: [
    "Hip internal rotation under 30°, or more than 10° between sides, is flagged as limited.",
    "Seated thoracic rotation under 45° either way, or more than 10° between sides, is flagged. 45° is a common golf screening threshold.",
    "Active knee extension more than 20° short of full is flagged as hamstring tightness.",
    "Knee-to-wall under 10 cm is flagged as limited ankle dorsiflexion.",
    "In golfers, reduced lead hip internal rotation has been linked to low back pain.",
  ],
  cite: "Vad VB, et al. Am J Sports Med. 2004.",
};

const key = (test: Test, side: "left" | "right"): ScreenKey =>
  `${test}${side === "left" ? "Left" : "Right"}` as ScreenKey;

export interface ScreenContext {
  movement: MovementKind;
  fixId: string;
  /** Golf: handedness (a right-handed golfer leads with the left side). Single-leg squat:
   *  the stance leg. Ignored for the others. */
  side?: "left" | "right";
}

/** The measurements that bear on this fault, each with why it matters. */
export function relevantScreens(ctx: ScreenContext): { key: ScreenKey; why: string }[] {
  const lead = ctx.side === "left" ? "right" : "left";
  const trail = ctx.side === "left" ? "left" : "right";
  const both = (test: Test, why: string) => [
    { key: key(test, "left"), why },
    { key: key(test, "right"), why },
  ];
  if (ctx.movement === "golf") {
    switch (ctx.fixId) {
      case "posture":
        return [
          { key: key("hipIr", lead), why: "the lead hip turns into internal rotation through impact and the finish" },
          { key: key("hipIr", trail), why: "the backswing loads into trail hip internal rotation" },
          ...both("thoracic", "the trunk has to turn without the hips standing up"),
          ...both("ake", "tight hamstrings pull the pelvis under, out of posture"),
        ];
      case "heel":
        return [
          { key: key("df", trail), why: "the trail ankle needs room to stay down as the knee moves forward" },
          { key: key("hipIr", trail), why: "the trail hip has to rotate as it unloads" },
        ];
      case "head":
        return both("thoracic", "when the trunk can't turn, the head sways instead");
      default:
        return [];
    }
  }
  if (ctx.movement === "deadlift") {
    return ctx.fixId === "dl-hips"
      ? [
          ...both("ake", "tight hamstrings pull the hips up early, before the bar moves"),
          ...both("df", "limited dorsiflexion keeps the shins back and the hips high at the start"),
        ]
      : [];
  }
  if (ctx.movement === "cable-row") {
    return ctx.fixId === "row-trunk"
      ? both("ake", "seated with straight legs, tight hamstrings tip the pelvis back and the trunk rocks to make up for it")
      : [];
  }
  if (ctx.movement === "bench-press") return [];
  if (ctx.movement === "single-leg-squat") {
    const stance = ctx.side ?? "right";
    if (ctx.fixId === "none") return [];
    return [
      { key: key("df", stance), why: "limited dorsiflexion pushes the knee inward to find depth" },
      { key: key("hipIr", stance), why: "the stance hip needs rotation to stay level over the foot" },
    ];
  }
  switch (ctx.fixId) {
    case "squat-ankle":
      return both("df", "limited dorsiflexion makes the trunk tip forward or the heels lift");
    case "squat-valgus":
    case "squat-shift":
      return [
        ...both("df", "a stiff ankle often shows up as the knee falling in or the hips shifting away"),
        ...both("hipIr", "a side-to-side difference can steer the hips off centre"),
      ];
    default:
      return [];
  }
}

export interface ScreenRead {
  verdict: "mobility" | "technique" | "incomplete" | "not-applicable";
  summary: string;
  limited: string[];
}

function describe(k: ScreenKey) {
  const f = SCREEN_FIELDS.find((x) => x.key === k)!;
  return `${f.side} ${SCREEN_TESTS[f.test].label.toLowerCase()}`;
}

/** Whether the measurements suggest the fault has a mobility cause. */
export function readScreen(ctx: ScreenContext, screen: MobilityScreen): ScreenRead {
  const relevant = relevantScreens(ctx);
  if (relevant.length === 0 && ctx.fixId !== "none") {
    return {
      verdict: "technique",
      summary: "None of these screens bears on this fault, so coach it as technique and control. Record them anyway as a baseline.",
      limited: [],
    };
  }
  if (relevant.length === 0) {
    return {
      verdict: "not-applicable",
      summary: "No fault was flagged, so there is nothing for the screen to explain. Record it anyway as a baseline.",
      limited: [],
    };
  }
  const limited: string[] = [];
  for (const { key: k } of relevant) {
    const v = screen[k];
    if (v == null || !Number.isFinite(v)) continue;
    const f = SCREEN_FIELDS.find((x) => x.key === k)!;
    if (SCREEN_TESTS[f.test].limited(v)) limited.push(`${describe(k)} (${v}${SCREEN_TESTS[f.test].unit})`);
  }
  // Side-to-side differences, for the tests that have an asymmetry flag.
  const tests = new Set(relevant.map((r) => SCREEN_FIELDS.find((x) => x.key === r.key)!.test));
  for (const t of tests) {
    const a = SCREEN_TESTS[t].asymmetry;
    const l = screen[key(t, "left")];
    const r = screen[key(t, "right")];
    if (a != null && l != null && r != null && Math.abs(l - r) > a) {
      limited.push(`${SCREEN_TESTS[t].label.toLowerCase()} differs ${Math.abs(l - r)}° between sides`);
    }
  }
  const entered = relevant.filter((r) => screen[r.key] != null && Number.isFinite(screen[r.key])).length;

  if (limited.length > 0) {
    return {
      verdict: "mobility",
      summary: `Mobility likely contributes: ${limited.join("; ")}. Work on it alongside the drills, and re-film after.`,
      limited,
    };
  }
  if (entered < relevant.length) {
    return {
      verdict: "incomplete",
      summary: `Nothing flagged so far. Enter the remaining ${relevant.length - entered} measurement${
        relevant.length - entered === 1 ? "" : "s"
      } to rule mobility in or out.`,
      limited,
    };
  }
  return {
    verdict: "technique",
    summary: "Mobility is within the screening flags for this fault, so coach it as technique and control.",
    limited,
  };
}

/** Keeps only known keys with finite numbers in a sensible range: what gets saved. */
export function cleanScreen(raw: unknown): MobilityScreen {
  const out: MobilityScreen = {};
  if (!raw || typeof raw !== "object") return out;
  for (const { key: k } of SCREEN_FIELDS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 180) out[k] = v;
  }
  return out;
}
