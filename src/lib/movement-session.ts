/** Saved Movement Analysis sessions: the JSON shapes behind the MovementSession model, and
 *  the validation every save goes through (app/actions/movement-analysis.ts) before anything
 *  reaches the database. Client-safe, so the page builds the same shape it sends.
 *
 *  Only numbers, short text and pose landmarks: no video and no photos. The landmarks let a
 *  saved session redraw as a stick figure for comparison without showing anyone's face. */

import { cleanScreen, type MobilityScreen } from "./mobility-screen";
import type { MetricSummary } from "./movement-report";
import type { MovementKind, ReportDrill } from "./movement-types";

export const MOVEMENT_KINDS: MovementKind[] = ["golf", "squat", "single-leg-squat", "deadlift", "cable-row", "bench-press"];
const VIEWS: Record<MovementKind, string[]> = {
  golf: ["down-the-line", "face-on"],
  squat: ["side", "front"],
  "single-leg-squat": ["front"],
  deadlift: ["side"],
  "cable-row": ["side"],
  "bench-press": ["side"],
};

/** One key position of the representative clip: 33 [x, y] points, normalized 0..1. */
export interface SavedKeyFrame {
  key: string;
  label: string;
  points: [number, number][];
}

export interface SavedFinding {
  id: string;
  label: string;
  value: string;
  ok: boolean | null;
  /** "2 of 5": how many clips flagged it, when the session had more than one. */
  flaggedIn?: string;
}

export interface MovementSessionInput {
  patientId?: string | null;
  label?: string | null;
  movement: MovementKind;
  view: string;
  side?: "left" | "right" | null;
  heightInches: number;
  clipCount: number;
  headline: string;
  fixTitle: string;
  metrics: Record<string, MetricSummary | null>;
  findings: SavedFinding[];
  drills: ReportDrill[];
  screen: MobilityScreen;
  outcomes: string[];
  keyFrames: SavedKeyFrame[];
  aspect: number;
  note?: string | null;
  /** "YYYY-MM-DD", the day it was filmed. Defaults to today. */
  recordedOn?: string | null;
}

export interface SavedMovementSession extends Omit<MovementSessionInput, "recordedOn" | "patientId"> {
  id: string;
  patientId: string | null;
  patientCode: string | null;
  recordedAt: string;
}

const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function cleanMetrics(raw: unknown): Record<string, MetricSummary | null> {
  const out: Record<string, MetricSummary | null> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 20)) {
    if (!/^[A-Za-z]{1,30}$/.test(k)) continue;
    if (v == null) {
      out[k] = null;
      continue;
    }
    const m = v as Record<string, unknown>;
    const mean = num(m.mean);
    if (mean == null) continue;
    out[k] = { mean, sd: num(m.sd) ?? 0, min: num(m.min) ?? mean, max: num(m.max) ?? mean, n: Math.max(1, Math.round(num(m.n) ?? 1)) };
  }
  return out;
}

function cleanKeyFrames(raw: unknown): SavedKeyFrame[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 4) return null;
  const out: SavedKeyFrame[] = [];
  for (const k of raw) {
    const key = str(k?.key, 20);
    const label = str(k?.label, 30);
    if (!key || !label || !Array.isArray(k.points) || k.points.length !== 33) return null;
    const points: [number, number][] = [];
    for (const p of k.points) {
      const x = num(p?.[0]);
      const y = num(p?.[1]);
      if (x == null || y == null || Math.abs(x) > 3 || Math.abs(y) > 3) return null;
      points.push([Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000]);
    }
    out.push({ key, label, points });
  }
  return out;
}

/** Validates and trims a save request. Returns an error string for anything malformed. */
export function validateSessionInput(raw: unknown): { ok: true; value: MovementSessionInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Nothing to save." };
  const r = raw as Record<string, unknown>;
  const movement = r.movement as MovementKind;
  if (!MOVEMENT_KINDS.includes(movement)) return { ok: false, error: "Unknown movement." };
  const view = typeof r.view === "string" ? r.view : "";
  if (!VIEWS[movement].includes(view)) return { ok: false, error: "Unknown camera view." };
  const side = r.side === "left" || r.side === "right" ? r.side : null;
  const heightInches = num(r.heightInches);
  if (heightInches == null || heightInches < 36 || heightInches > 90) return { ok: false, error: "Height must be 3 to 7½ feet." };
  const headline = str(r.headline, 200);
  const fixTitle = str(r.fixTitle, 200);
  if (!headline || !fixTitle) return { ok: false, error: "The report is incomplete." };
  const keyFrames = cleanKeyFrames(r.keyFrames);
  if (!keyFrames) return { ok: false, error: "Key positions are missing." };
  const aspect = num(r.aspect);
  if (aspect == null || aspect <= 0.1 || aspect > 10) return { ok: false, error: "Invalid clip size." };

  const findings: SavedFinding[] = (Array.isArray(r.findings) ? r.findings : []).slice(0, 12).flatMap((f) => {
    const id = str(f?.id, 30);
    const label = str(f?.label, 60);
    const value = str(f?.value, 40) ?? "–";
    if (!id || !label) return [];
    const ok = f.ok === true || f.ok === false ? f.ok : null;
    const flaggedIn = str(f.flaggedIn, 20) ?? undefined;
    return [{ id, label, value, ok, ...(flaggedIn ? { flaggedIn } : {}) }];
  });
  const drills: ReportDrill[] = (Array.isArray(r.drills) ? r.drills : []).slice(0, 6).flatMap((d) => {
    const name = str(d?.name, 80);
    const how = str(d?.how, 400);
    const dose = str(d?.dose, 60);
    return name && how && dose ? [{ name, how, dose }] : [];
  });
  const outcomes = (Array.isArray(r.outcomes) ? r.outcomes : [])
    .slice(0, 20)
    .map((o) => (typeof o === "string" ? o.slice(0, 20) : ""));
  const recordedOn = typeof r.recordedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.recordedOn) ? r.recordedOn : null;

  return {
    ok: true,
    value: {
      patientId: str(r.patientId, 40),
      label: str(r.label, 60),
      movement,
      view,
      side,
      heightInches: Math.round(heightInches),
      clipCount: Math.min(20, Math.max(1, Math.round(num(r.clipCount) ?? 1))),
      headline,
      fixTitle,
      metrics: cleanMetrics(r.metrics),
      findings,
      drills,
      screen: cleanScreen(r.screen),
      outcomes,
      keyFrames,
      aspect,
      note: str(r.note, 4000),
      recordedOn,
    },
  };
}

/** A stored row back into the client shape. Defensive: a JSON column that somehow holds
 *  something unexpected reads as empty rather than throwing. */
export function sessionFromRow(row: {
  id: string;
  patientId: string | null;
  patientCode: string | null;
  label: string | null;
  movement: string;
  view: string;
  side: string | null;
  heightInches: number;
  clipCount: number;
  headline: string;
  fixTitle: string;
  metrics: unknown;
  findings: unknown;
  drills: unknown;
  screen: unknown;
  outcomes: unknown;
  keyFrames: unknown;
  aspect: number;
  note: string | null;
  recordedAt: Date;
}): SavedMovementSession {
  return {
    id: row.id,
    patientId: row.patientId,
    patientCode: row.patientCode,
    label: row.label,
    movement: (MOVEMENT_KINDS.includes(row.movement as MovementKind) ? row.movement : "golf") as MovementKind,
    view: row.view,
    side: row.side === "left" || row.side === "right" ? row.side : null,
    heightInches: row.heightInches,
    clipCount: row.clipCount,
    headline: row.headline,
    fixTitle: row.fixTitle,
    metrics: cleanMetrics(row.metrics),
    findings: Array.isArray(row.findings) ? (row.findings as SavedFinding[]) : [],
    drills: Array.isArray(row.drills) ? (row.drills as ReportDrill[]) : [],
    screen: cleanScreen(row.screen),
    outcomes: Array.isArray(row.outcomes) ? (row.outcomes as string[]) : [],
    keyFrames: cleanKeyFrames(row.keyFrames) ?? [],
    aspect: row.aspect,
    note: row.note,
    recordedAt: row.recordedAt.toISOString(),
  };
}
