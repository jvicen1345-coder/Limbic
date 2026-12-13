"use client";

import {
  readScreen,
  relevantScreens,
  SCREEN_FIELDS,
  SCREEN_REFERENCE,
  SCREEN_TESTS,
  type MobilityScreen,
  type ScreenContext,
  type ScreenKey,
} from "@/lib/mobility-screen";
import { ReferenceDetails } from "./ReportSections";

/** The clinician's mobility measurements, read against the fault the video found (see
 *  lib/mobility-screen.ts). The screens that matter for this fault are marked; the rest can
 *  still be recorded as a baseline. */
export function MobilityScreenCard({
  ctx,
  screen,
  onChange,
}: {
  ctx: ScreenContext;
  screen: MobilityScreen;
  onChange: (next: MobilityScreen) => void;
}) {
  const relevant = relevantScreens(ctx);
  const why = new Map<ScreenKey, string>(relevant.map((r) => [r.key, r.why]));
  const read = readScreen(ctx, screen);
  const tests = Array.from(new Set(SCREEN_FIELDS.map((f) => f.test)));

  return (
    <section className="card mova-section mova-screen-card">
      <h2 className="mova-h2">Mobility screen</h2>
      <p className="mova-fine">
        Mobility limit or technique habit? Enter what you measure; the screens that matter for this fault are marked.
      </p>
      <div className="mova-screen-grid">
        {tests.map((t) => {
          const def = SCREEN_TESTS[t];
          return (
            <fieldset key={t} className="mova-screen-test">
              <legend>
                {def.label}
                <small>
                  {def.how} · flag {def.flag}
                </small>
              </legend>
              {SCREEN_FIELDS.filter((f) => f.test === t).map((f) => {
                const v = screen[f.key];
                const limited = v != null && def.limited(v);
                return (
                  <label key={f.key} className={`mova-screen-field${why.has(f.key) ? " is-relevant" : ""}`}>
                    <span>
                      {f.side === "left" ? "Left" : "Right"}
                      {why.has(f.key) && <em title={why.get(f.key)}> · matters here</em>}
                    </span>
                    <span className="mova-screen-input">
                      <input
                        className={`input${limited ? " is-limited" : ""}`}
                        inputMode="decimal"
                        aria-label={`${f.side} ${def.label}`}
                        value={v ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^\d.]/g, "");
                          const next = { ...screen };
                          if (raw === "") delete next[f.key];
                          else next[f.key] = Number(raw);
                          onChange(next);
                        }}
                      />
                      <small>{def.unit}</small>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          );
        })}
      </div>
      <div className={`mova-screen-read is-${read.verdict}`} role="status">
        <b>
          {read.verdict === "mobility"
            ? "Mobility likely contributes"
            : read.verdict === "technique"
              ? "Coach it as technique"
              : read.verdict === "incomplete"
                ? "Not enough measured yet"
                : "Baseline only"}
        </b>
        <p>{read.summary}</p>
        {relevant.length > 0 && (
          <ul>
            {relevant.map((r) => (
              <li key={r.key}>
                {SCREEN_FIELDS.find((f) => f.key === r.key)!.side}{" "}
                {SCREEN_TESTS[SCREEN_FIELDS.find((f) => f.key === r.key)!.test].label.toLowerCase()}: {r.why}.
              </li>
            ))}
          </ul>
        )}
      </div>
      <ReferenceDetails note={SCREEN_REFERENCE} />
    </section>
  );
}
