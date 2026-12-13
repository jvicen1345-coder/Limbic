"use client";

import { LM, SKELETON } from "@/lib/movement-analysis";
import type { MetricSummary } from "@/lib/movement-report";
import type { SavedKeyFrame, SavedMovementSession } from "@/lib/movement-session";
import type { MetricDef } from "@/lib/movement-types";

/** Multi-clip summary, side-by-side comparison and saved-session progress for Movement
 *  Analysis. Presentational: the workspace owns the data. */

const fmtVal = (v: number | null | undefined, d: MetricDef) =>
  v != null && Number.isFinite(v) ? `${v.toFixed(d.digits)}${d.unit === ":1" ? " : 1" : d.unit}` : "–";

/* ── Several clips: one session summary ─────────────────────────────────────────────── */

export function SessionSummary({
  defs,
  summary,
  flags,
  outcomes,
  clipCount,
}: {
  defs: MetricDef[];
  summary: Record<string, MetricSummary | null>;
  flags: { id: string; label: string; flagged: number; n: number }[];
  outcomes: string[];
  clipCount: number;
}) {
  const tally = new Map<string, number>();
  for (const o of outcomes) if (o) tally.set(o, (tally.get(o) ?? 0) + 1);
  return (
    <section className="card mova-section">
      <h2 className="mova-h2">Session summary: {clipCount} clips</h2>
      <p className="mova-fine">Averages across clips, with the spread. A habit shows up in most clips; a one-off in one.</p>
      <div className="mova-table-wrap">
        <table className="mova-table">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">Average</th>
              <th scope="col">± spread</th>
              <th scope="col">Range</th>
            </tr>
          </thead>
          <tbody>
            {defs.map((d) => {
              const s = summary[d.key];
              return (
                <tr key={d.key}>
                  <th scope="row">{d.label}</th>
                  <td>{fmtVal(s?.mean, d)}</td>
                  <td>{s && s.n > 1 ? `± ${s.sd.toFixed(d.digits)}` : "–"}</td>
                  <td>{s && s.n > 1 ? `${fmtVal(s.min, d)} – ${fmtVal(s.max, d)}` : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="mova-flags">
        {flags.map((f) => (
          <li key={f.id} className={f.flagged === 0 ? "is-ok" : f.flagged * 2 > f.n ? "is-bad" : "is-mixed"}>
            <b>{f.label}</b> flagged in {f.flagged} of {f.n}
          </li>
        ))}
      </ul>
      {tally.size > 0 && (
        <p className="mova-fine">
          Results:{" "}
          {Array.from(tally.entries())
            .map(([o, n]) => `${o} ×${n}`)
            .join(" · ")}
        </p>
      )}
    </section>
  );
}

/* ── Comparison ─────────────────────────────────────────────────────────────────────── */

export interface Comparable {
  id: string;
  label: string;
  keyFrames: SavedKeyFrame[];
  aspect: number;
  metrics: Record<string, number | null>;
}

/** One figure, normalized so two people (or two days) line up: mid-hip at the same spot,
 *  scaled by trunk plus leg length. */
function figurePath(points: [number, number][], aspect: number) {
  const P = points.map(([x, y]) => [x * aspect, y] as const);
  const midOf = (a: number, b: number) => [(P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2] as const;
  const hip = midOf(LM.leftHip, LM.rightHip);
  const sh = midOf(LM.leftShoulder, LM.rightShoulder);
  const an = midOf(LM.leftAnkle, LM.rightAnkle);
  const len = Math.hypot(sh[0] - hip[0], sh[1] - hip[1]) + Math.hypot(an[0] - hip[0], an[1] - hip[1]) || 1;
  const s = 150 / len;
  const tx = (p: readonly [number, number]) => [100 + (p[0] - hip[0]) * s, 135 + (p[1] - hip[1]) * s] as const;
  const segs = SKELETON.map(([a, b]) => {
    const p = tx(P[a]);
    const q = tx(P[b]);
    return `M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
  }).join("");
  const spine = `M${tx(hip)[0].toFixed(1)} ${tx(hip)[1].toFixed(1)}L${tx(sh)[0].toFixed(1)} ${tx(sh)[1].toFixed(1)}`;
  const head = tx(P[LM.nose]);
  return { segs, spine, head };
}

function Figure({ c, keyName, cls }: { c: Comparable; keyName: string; cls: string }) {
  const kf = c.keyFrames.find((k) => k.key === keyName);
  if (!kf) return null;
  const f = figurePath(kf.points, c.aspect);
  return (
    <g className={cls}>
      <path d={f.segs} />
      <path d={f.spine} className="mova-fig-spine" />
      <circle cx={f.head[0]} cy={f.head[1]} r={4} />
    </g>
  );
}

export function CompareView({ a, b, defs }: { a: Comparable; b: Comparable; defs: MetricDef[] }) {
  const keys = a.keyFrames.filter((k) => b.keyFrames.some((x) => x.key === k.key));
  return (
    <div className="mova-compare">
      <div className="mova-compare-legend">
        <span className="mova-swatch is-a" /> {a.label}
        <span className="mova-swatch is-b" /> {b.label}
      </div>
      <div className="mova-compare-figs">
        {keys.map((k) => (
          <figure key={k.key}>
            <svg viewBox="0 0 200 260" role="img" aria-label={`${k.label}: ${a.label} and ${b.label} overlaid`}>
              <Figure c={a} keyName={k.key} cls="mova-fig is-a" />
              <Figure c={b} keyName={k.key} cls="mova-fig is-b" />
            </svg>
            <figcaption>{k.label}</figcaption>
          </figure>
        ))}
      </div>
      <div className="mova-table-wrap">
        <table className="mova-table">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">{a.label}</th>
              <th scope="col">{b.label}</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {defs.map((d) => {
              const va = a.metrics[d.key];
              const vb = b.metrics[d.key];
              const delta = va != null && vb != null ? vb - va : null;
              const better =
                delta == null || d.lowerIsBetter === undefined || Math.abs(delta) < 10 ** -d.digits
                  ? ""
                  : (delta < 0) === d.lowerIsBetter
                    ? "is-better"
                    : "is-worse";
              return (
                <tr key={d.key}>
                  <th scope="row">{d.label}</th>
                  <td>{fmtVal(va, d)}</td>
                  <td>{fmtVal(vb, d)}</td>
                  <td className={better}>{delta == null ? "–" : `${delta > 0 ? "+" : ""}${delta.toFixed(d.digits)}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── Saved sessions and progress ────────────────────────────────────────────────────── */

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function sessionLabel(s: SavedMovementSession) {
  return `${day(s.recordedAt)}${s.label ? ` · ${s.label}` : ""}`;
}

export function ProgressTable({
  sessions,
  defs,
  onDelete,
}: {
  sessions: SavedMovementSession[];
  defs: MetricDef[];
  onDelete: (id: string) => void;
}) {
  const first = sessions[0];
  const last = sessions[sessions.length - 1];
  return (
    <div className="mova-table-wrap">
      <table className="mova-table mova-progress">
        <thead>
          <tr>
            <th scope="col">Session</th>
            {defs.map((d) => (
              <th key={d.key} scope="col">
                {d.label}
              </th>
            ))}
            <th scope="col">Fix</th>
            <th scope="col">
              <span className="mova-sr">Delete</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id}>
              <th scope="row">
                {sessionLabel(s)}
                <small>
                  {s.clipCount} clip{s.clipCount === 1 ? "" : "s"}
                </small>
              </th>
              {defs.map((d) => (
                <td key={d.key}>{fmtVal(s.metrics[d.key]?.mean, d)}</td>
              ))}
              <td>{s.fixTitle}</td>
              <td>
                <button
                  type="button"
                  className="btn btn-secondary mova-del"
                  onClick={() => {
                    if (window.confirm(`Delete the session from ${day(s.recordedAt)}?`)) onDelete(s.id);
                  }}
                >
                  Delete
                </button>
              </td>
            </tr>
          ))}
          {sessions.length > 1 && (
            <tr className="mova-progress-change">
              <th scope="row">Change since first</th>
              {defs.map((d) => {
                const a = first.metrics[d.key]?.mean;
                const b = last.metrics[d.key]?.mean;
                const delta = a != null && b != null ? b - a : null;
                const cls =
                  delta == null || d.lowerIsBetter === undefined || Math.abs(delta) < 10 ** -d.digits
                    ? ""
                    : (delta < 0) === d.lowerIsBetter
                      ? "is-better"
                      : "is-worse";
                return (
                  <td key={d.key} className={cls}>
                    {delta == null ? "–" : `${delta > 0 ? "+" : ""}${delta.toFixed(d.digits)}`}
                  </td>
                );
              })}
              <td />
              <td />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
