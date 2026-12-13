"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PoseLandmarker } from "@mediapipe/tasks-vision";
import {
  analyzeSwing,
  detectKeyFrames,
  SKELETON,
  LM,
  type AnalysisResult,
  type CameraView,
  type Handedness,
  type KeyFrameName,
  type KeyFrames,
  type Landmark,
  type PoseFrame,
} from "@/lib/movement-analysis";
import { GOLF_KNOWLEDGE, LECTURE_SOURCE, knowledge, type KnowledgeItem } from "@/lib/golf-knowledge";

/** Movement Analysis (/pro/movement-analysis): golf swing analysis that runs entirely in the
 *  reader's browser.
 *
 *  The clip is read from the clinician's device into an object URL and never sent anywhere:
 *  pose tracking is MediaPipe's WebAssembly build, loaded from its CDN, and the only network
 *  traffic is that runtime and its model file. That is the point of doing it here rather than
 *  on a server: clips are of clients, often minors, and nothing about a swing report needs the
 *  video to leave the room it was filmed in. The flip side is that nothing is saved either.
 *  Reloading the page clears the report, and the page says so.
 *
 *  The measurements and key-frame picks are plain functions in lib/movement-analysis.ts. This
 *  file only samples frames, draws the overlay, and lays out the report. */

// Pinned to the installed package so the runtime and its JS bindings always match.
const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";

/** Most frames analyzed per clip; longer clips are sampled more sparsely to stay under it. */
const MAX_FRAMES = 600;
const MAX_FPS = 30;
const MAX_SECONDS = 60;

type Stage =
  | { kind: "idle" }
  | { kind: "loading-model" }
  | { kind: "analyzing"; done: number; total: number }
  | { kind: "done" }
  | { kind: "error"; message: string };

const KEY_LABELS: Record<Exclude<KeyFrameName, "finish">, string> = {
  address: "Address",
  top: "Top",
  impact: "Impact",
};

let landmarkerPromise: Promise<PoseLandmarker> | null = null;

/** One landmarker per page load. Creating it downloads the runtime and model (~10 MB), so
 *  a second clip reuses the first one's. GPU first, CPU if the browser can't give it WebGL. */
function getLandmarker(): Promise<PoseLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
      const make = (delegate: "GPU" | "CPU") =>
        PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
        });
      try {
        return await make("GPU");
      } catch {
        return await make("CPU");
      }
    })();
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}

function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      video.removeEventListener("seeked", done);
      video.removeEventListener("error", fail);
      resolve();
    };
    const fail = () => {
      video.removeEventListener("seeked", done);
      video.removeEventListener("error", fail);
      reject(new Error("seek failed"));
    };
    video.addEventListener("seeked", done);
    video.addEventListener("error", fail);
    video.currentTime = t;
  });
}

function loadVideo(video: HTMLVideoElement, url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const ok = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error("decode"));
    };
    const cleanup = () => {
      video.removeEventListener("loadeddata", ok);
      video.removeEventListener("error", fail);
    };
    video.addEventListener("loadeddata", ok);
    video.addEventListener("error", fail);
    video.src = url;
    video.load();
  });
}

function drawPose(ctx: CanvasRenderingContext2D, lms: Landmark[], w: number, h: number, handedness: Handedness) {
  const line = Math.max(2, Math.round(Math.min(w, h) / 220));
  ctx.lineCap = "round";
  ctx.lineWidth = line;
  ctx.strokeStyle = "rgba(255, 209, 42, 0.95)";
  for (const [a, b] of SKELETON) {
    ctx.beginPath();
    ctx.moveTo(lms[a].x * w, lms[a].y * h);
    ctx.lineTo(lms[b].x * w, lms[b].y * h);
    ctx.stroke();
  }
  // Spine line, hip midpoint to shoulder midpoint: the tilt the report measures.
  const hip = { x: ((lms[LM.leftHip].x + lms[LM.rightHip].x) / 2) * w, y: ((lms[LM.leftHip].y + lms[LM.rightHip].y) / 2) * h };
  const sh = {
    x: ((lms[LM.leftShoulder].x + lms[LM.rightShoulder].x) / 2) * w,
    y: ((lms[LM.leftShoulder].y + lms[LM.rightShoulder].y) / 2) * h,
  };
  ctx.strokeStyle = "rgba(95, 214, 138, 0.95)";
  ctx.lineWidth = line * 1.5;
  ctx.beginPath();
  ctx.moveTo(hip.x, hip.y);
  ctx.lineTo(sh.x, sh.y);
  ctx.stroke();

  const trailHeel = handedness === "right" ? LM.rightHeel : LM.leftHeel;
  const dots = [LM.nose, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30];
  for (const i of dots) {
    ctx.beginPath();
    ctx.fillStyle = i === LM.nose || i === trailHeel ? "#ff6a5c" : "#ffffff";
    ctx.arc(lms[i].x * w, lms[i].y * h, line * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Index of the sampled frame nearest to time t. Frames are in time order. */
function frameAt(frames: PoseFrame[], t: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (frames[m].t < t) lo = m + 1;
    else hi = m;
  }
  if (lo > 0 && Math.abs(frames[lo - 1].t - t) < Math.abs(frames[lo].t - t)) return lo - 1;
  return lo;
}

const KNOWLEDGE_GROUPS = ["Phases", "Sequencing", "Load and injury"] as const;

function KnowledgeNote({ item }: { item: KnowledgeItem }) {
  return (
    <details className="mova-kb-note">
      <summary>From the lecture: {item.title}</summary>
      <ul>
        {item.points.map((pt) => (
          <li key={pt}>{pt}</li>
        ))}
      </ul>
      {item.cite && <p className="mova-kb-cite">{item.cite}</p>}
    </details>
  );
}

const fmt = (n: number | undefined | null, digits = 1) => (n != null && Number.isFinite(n) ? n.toFixed(digits) : "–");

export function MovementAnalysisWorkspace() {
  const [name, setName] = useState("");
  const [feet, setFeet] = useState("5");
  const [inches, setInches] = useState("8");
  const [handedness, setHandedness] = useState<Handedness>("right");
  const [view, setView] = useState<CameraView>("down-the-line");
  const [slowMotion, setSlowMotion] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [frames, setFrames] = useState<PoseFrame[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [keyFrames, setKeyFrames] = useState<KeyFrames | null>(null);
  const [stills, setStills] = useState<Partial<Record<KeyFrameName, string>>>({});
  const [note, setNote] = useState("");

  const playerRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const workerVideoRef = useRef<HTMLVideoElement>(null);
  const cancelRef = useRef(false);

  const heightInches = Number(feet) * 12 + Number(inches);
  const heightValid = Number.isFinite(heightInches) && heightInches >= 36 && heightInches <= 90;

  // The object URL for the chosen clip is released when another clip replaces it and when
  // the page unmounts.
  useEffect(() => {
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  const result: AnalysisResult | null = useMemo(() => {
    if (!keyFrames || frames.length === 0 || !heightValid) return null;
    return analyzeSwing(
      { frames, width: size.w, height: size.h, heightInches, handedness, view, slowMotion },
      keyFrames,
    );
  }, [frames, keyFrames, size, heightInches, heightValid, handedness, view, slowMotion]);

  const renderStill = useCallback(
    async (which: KeyFrameName, index: number) => {
      const video = workerVideoRef.current;
      const f = frames[index];
      if (!video || !f) return;
      await seek(video, f.t);
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0);
      if (f.landmarks) drawPose(ctx, f.landmarks, canvas.width, canvas.height, handedness);
      const data = canvas.toDataURL("image/jpeg", 0.85);
      setStills((s) => ({ ...s, [which]: data }));
    },
    [frames, handedness],
  );

  // Re-render the three stills whenever a key frame moves (or the analysis finishes).
  useEffect(() => {
    if (!keyFrames || stage.kind !== "done") return;
    let cancelled = false;
    (async () => {
      for (const k of ["address", "top", "impact"] as const) {
        if (cancelled) return;
        await renderStill(k, keyFrames[k]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [keyFrames, stage.kind, renderStill]);

  // Live overlay while the clip plays or is scrubbed.
  useEffect(() => {
    const video = playerRef.current;
    const canvas = overlayRef.current;
    if (!video || !canvas || frames.length === 0) return;
    let raf = 0;
    const tick = () => {
      const ctx = canvas.getContext("2d");
      if (ctx && video.videoWidth) {
        if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
        if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const f = frames[frameAt(frames, video.currentTime)];
        if (f?.landmarks) drawPose(ctx, f.landmarks, canvas.width, canvas.height, handedness);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [frames, handedness, url]);

  async function run() {
    const video = workerVideoRef.current;
    if (!video || !url) return;
    cancelRef.current = false;
    setFrames([]);
    setKeyFrames(null);
    setStills({});
    try {
      setStage({ kind: "loading-model" });
      try {
        await loadVideo(video, url);
      } catch {
        throw new Error(
          "This browser can't play that video file. iPhone clips are often HEVC: try Safari, or set the iPhone camera to Most Compatible and film again.",
        );
      }
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("Couldn't read the clip's length.");
      if (duration > MAX_SECONDS) throw new Error(`Trim the clip to ${MAX_SECONDS} seconds or less around the swing.`);

      let landmarker: PoseLandmarker;
      try {
        landmarker = await getLandmarker();
      } catch {
        throw new Error("Couldn't load the pose-tracking model. Check the connection and try again.");
      }

      const fps = Math.min(MAX_FPS, MAX_FRAMES / duration);
      const total = Math.max(2, Math.floor(duration * fps));
      const out: PoseFrame[] = [];
      setStage({ kind: "analyzing", done: 0, total });
      // MediaPipe's VIDEO mode needs strictly increasing timestamps, including across a second
      // clip analyzed by the same landmarker, so they are offset from the wall clock.
      const base = performance.now();
      for (let i = 0; i < total; i++) {
        if (cancelRef.current) {
          setStage({ kind: "idle" });
          return;
        }
        const t = Math.min(duration - 0.001, i / fps);
        await seek(video, t);
        const res = landmarker.detectForVideo(video, base + i * (1000 / fps));
        const lms = res.landmarks[0];
        out.push({ t, landmarks: lms ? lms.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility })) : null });
        if (i % 5 === 0) setStage({ kind: "analyzing", done: i + 1, total });
      }

      const found = out.filter((f) => f.landmarks).length;
      if (found < 8) {
        throw new Error("No one was found in this clip. Film the whole body, alone in frame, in good light.");
      }
      setSize({ w: video.videoWidth, h: video.videoHeight });
      setFrames(out);
      setKeyFrames(detectKeyFrames(out, video.videoHeight));
      setStage({ kind: "done" });
    } catch (e) {
      setStage({ kind: "error", message: e instanceof Error ? e.message : "Analysis failed." });
    }
  }

  function moveKey(which: KeyFrameName, index: number) {
    if (!keyFrames) return;
    setKeyFrames({ ...keyFrames, [which]: Math.max(0, Math.min(frames.length - 1, index)) });
  }

  function jumpTo(index: number) {
    const v = playerRef.current;
    if (v && frames[index]) {
      v.pause();
      v.currentTime = frames[index].t;
    }
  }

  const busy = stage.kind === "loading-model" || stage.kind === "analyzing";
  const impact = result?.positions.impact;
  const address = result?.positions.address;
  const top = result?.positions.top;

  return (
    <div className="mova">
      <header className="mova-head">
        <div>
          <h1 className="mova-title">Movement Analysis</h1>
          <p className="mova-subtitle">
            Golf swing: pose tracking, key positions, and one fix with drills. The clip is analyzed on this device and
            never uploaded.
          </p>
        </div>
        {result && (
          <button type="button" className="btn btn-secondary mova-noprint" onClick={() => window.print()}>
            Print report
          </button>
        )}
      </header>

      <section className="card mova-setup mova-noprint" aria-labelledby="mova-setup-h">
        <h2 id="mova-setup-h" className="mova-h2">
          New analysis
        </h2>
        <div className="mova-fields">
          <label className="mova-field">
            <span>Player</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" />
          </label>
          <div className="mova-field">
            <span id="mova-height-l">Height</span>
            <div className="mova-height" role="group" aria-labelledby="mova-height-l">
              <input
                className="input"
                inputMode="numeric"
                aria-label="Feet"
                value={feet}
                onChange={(e) => setFeet(e.target.value.replace(/\D/g, ""))}
              />
              <span>ft</span>
              <input
                className="input"
                inputMode="numeric"
                aria-label="Inches"
                value={inches}
                onChange={(e) => setInches(e.target.value.replace(/\D/g, ""))}
              />
              <span>in</span>
            </div>
          </div>
          <label className="mova-field">
            <span>Swings</span>
            <select className="input" value={handedness} onChange={(e) => setHandedness(e.target.value as Handedness)}>
              <option value="right">Right-handed</option>
              <option value="left">Left-handed</option>
            </select>
          </label>
          <label className="mova-field">
            <span>Camera</span>
            <select className="input" value={view} onChange={(e) => setView(e.target.value as CameraView)}>
              <option value="down-the-line">Down the line</option>
              <option value="face-on">Face on</option>
            </select>
          </label>
        </div>
        <label className="mova-check">
          <input type="checkbox" checked={slowMotion} onChange={(e) => setSlowMotion(e.target.checked)} />
          Slo-mo clip (tempo can&rsquo;t be timed from slo-mo)
        </label>
        <div className="mova-file-row">
          <input
            type="file"
            accept="video/*"
            aria-label="Swing video"
            onChange={(e) => {
              const f = e.target.files?.[0];
              setUrl(f ? URL.createObjectURL(f) : null);
              setStage({ kind: "idle" });
              setFrames([]);
              setKeyFrames(null);
            }}
          />
          <button type="button" className="btn btn-primary" disabled={!url || busy || !heightValid} onClick={run}>
            {busy ? "Analyzing…" : "Analyze swing"}
          </button>
          {busy && (
            <button type="button" className="btn btn-secondary" onClick={() => (cancelRef.current = true)}>
              Cancel
            </button>
          )}
        </div>
        {!heightValid && <p className="mova-error">Enter a height between 3 and 7½ feet.</p>}
        {stage.kind === "loading-model" && <p className="mova-status">Loading the pose-tracking model…</p>}
        {stage.kind === "analyzing" && (
          <div className="mova-status">
            <progress max={stage.total} value={stage.done} />
            <span>
              Tracking frame {stage.done} of {stage.total}
            </span>
          </div>
        )}
        {stage.kind === "error" && (
          <p className="mova-error" role="alert">
            {stage.message}
          </p>
        )}
        <p className="mova-fine">
          Nothing is saved: reloading the page clears the report. For players under 18, have a parent&rsquo;s written
          OK to film them.
        </p>
      </section>

      {/* The worker video samples frames and renders stills; the reader never sees it. */}
      <video ref={workerVideoRef} className="mova-hidden" muted playsInline preload="auto" aria-hidden="true" />

      {result && keyFrames && url && (
        <>
          <section className="mova-hero">
            <div className="mova-hero-text">
              <div className="mova-kicker">
                {name.trim() || "Swing report"} · {handedness === "right" ? "Right-handed" : "Left-handed"} ·{" "}
                {view === "down-the-line" ? "Down the line" : "Face on"}
              </div>
              <h2 className="mova-headline">{result.fix.title}</h2>
              <p className="mova-why">{result.fix.why}</p>
              <div className="mova-stats">
                <div className="mova-stat">
                  <b>{fmt(address && impact ? address.spineTilt - impact.spineTilt : null, 0)}°</b>
                  <small>spine tilt lost by impact</small>
                </div>
                <div className="mova-stat">
                  <b>{fmt(top?.headTotal)}&quot;</b>
                  <small>head movement at the top</small>
                </div>
                <div className="mova-stat">
                  <b>{fmt(impact?.trailHeelLift)}&quot;</b>
                  <small>trail heel lift at impact</small>
                </div>
              </div>
              <p className="mova-fine">
                Distances scaled to {Math.floor(heightInches / 12)}&prime;{heightInches % 12}&Prime;. Pose found in{" "}
                {Math.round(result.coverage * 100)}% of frames.
              </p>
            </div>
            <div
              className="mova-player"
              style={{ aspectRatio: `${size.w} / ${size.h}`, maxWidth: `calc(70vh * ${size.w / size.h})` }}
            >
              <video ref={playerRef} src={url} controls playsInline muted loop />
              <canvas ref={overlayRef} aria-hidden="true" />
            </div>
          </section>

          <section className="mova-section">
            <h2 className="mova-h2">Key positions</h2>
            <p className="mova-fine mova-noprint">
              Picked automatically. If one is off (a waggle or practice swing can fool it), nudge it with the slider.
            </p>
            <div className="mova-frames">
              {(Object.keys(KEY_LABELS) as (keyof typeof KEY_LABELS)[]).map((k) => {
                const p = result.positions[k];
                return (
                  <figure key={k} className="mova-frame">
                    {stills[k] ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a local data URL, nothing to optimize
                      <img src={stills[k]} alt={`${KEY_LABELS[k]} with pose lines drawn on`} />
                    ) : (
                      <div className="mova-frame-ph" style={{ aspectRatio: `${size.w} / ${size.h}` }} />
                    )}
                    <figcaption>
                      <b>{KEY_LABELS[k]}</b>
                      <span>
                        Spine {fmt(p?.spineTilt, 0)}° · trail knee {fmt(p?.trailKneeFlex, 0)}°
                        {k !== "address" && <> · head {fmt(p?.headTotal)}&quot;</>}
                        {k === "impact" && <> · heel {fmt(p?.trailHeelLift)}&quot;</>}
                      </span>
                      <span className="mova-adjust mova-noprint">
                        <input
                          type="range"
                          min={0}
                          max={frames.length - 1}
                          value={keyFrames[k]}
                          aria-label={`${KEY_LABELS[k]} frame`}
                          onChange={(e) => moveKey(k, Number(e.target.value))}
                        />
                        <button type="button" className="btn btn-secondary" onClick={() => jumpTo(keyFrames[k])}>
                          {fmt(frames[keyFrames[k]]?.t, 2)}s
                        </button>
                      </span>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </section>

          <section className="mova-section">
            <h2 className="mova-h2">What the numbers show</h2>
            <ul className="mova-findings">
              {result.findings.map((f) => (
                <li key={f.id} className={f.ok === null ? "is-neutral" : f.ok ? "is-ok" : "is-bad"}>
                  <div className="mova-finding-top">
                    <b>{f.label}</b>
                    <span>{f.value}</span>
                  </div>
                  <p>{f.detail}</p>
                  <KnowledgeNote item={knowledge(f.knowledge)} />
                </li>
              ))}
              <li className="is-neutral">
                <div className="mova-finding-top">
                  <b>Tempo</b>
                  <span>{result.tempo ? `${fmt(result.tempo.ratio)} : 1` : "–"}</span>
                </div>
                <p>
                  {result.tempo
                    ? `Backswing ${fmt(result.tempo.backswing, 2)}s, downswing ${fmt(result.tempo.downswing, 2)}s. Tour players average about 3 : 1.`
                    : "Not timed: film at normal speed (not slo-mo) to measure it."}
                </p>
              </li>
            </ul>
          </section>

          <section className="mova-section">
            <h2 className="mova-h2">The one fix: drills</h2>
            <ol className="mova-drills">
              {result.fix.drills.map((d) => (
                <li key={d.name}>
                  <b>{d.name}</b> <span className="mova-dose">{d.dose}</span>
                  <p>{d.how}</p>
                </li>
              ))}
            </ol>
            {result.fix.screen && (
              <div className="mova-screen">
                <b>Before coaching it as technique</b>
                <p>{result.fix.screen}</p>
              </div>
            )}
            <div className="mova-kb-related">
              {result.fix.knowledge.map((id) => (
                <KnowledgeNote key={id} item={knowledge(id)} />
              ))}
            </div>
          </section>

          <section className="mova-section">
            <h2 className="mova-h2">Your read</h2>
            <p className="mova-fine mova-noprint">
              Add your own read before this goes to the player. It prints with the report.
            </p>
            <textarea
              className="input mova-note"
              rows={4}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What you saw, what to work on first, and when to film again."
              aria-label="Clinician note"
            />
            {note.trim() && <p className="mova-print-only mova-note-print">{note}</p>}
          </section>

          <section className="mova-section mova-trust">
            <h2 className="mova-h2">How much to trust these numbers</h2>
            <ul>
              <li>
                <b>Angles are 2D.</b> Spine tilt and knee flex change with camera angle. Compare clips only when they
                were filmed from the same spot.
              </li>
              <li>
                <b>Inches are estimates,</b> scaled from the player&rsquo;s height and leg and trunk lengths at address,
                not measured.
              </li>
              <li>
                <b>Hands, not the club.</b> The clubhead blurs at 30–60 fps, so the hands stand in for it when picking
                the top and impact.
              </li>
              <li>
                <b>Coaching, not a diagnosis.</b> A movement pattern here is a reason to screen, not a finding on its
                own.
              </li>
            </ul>
          </section>
        </>
      )}

      <details className="card mova-section mova-kb mova-noprint">
        <summary>Knowledge bank: the golf swing</summary>
        <p className="mova-fine">
          Reference values and clinical points used in this analysis, for a right-handed golfer (swap sides for a
          left-handed one). Items marked &ldquo;not measured&rdquo; need more than one phone camera.
        </p>
        {KNOWLEDGE_GROUPS.map((g) => (
          <div key={g} className="mova-kb-group">
            <h3>{g}</h3>
            <div className="mova-kb-grid">
              {GOLF_KNOWLEDGE.filter((k) => k.group === g).map((k) => (
                <div key={k.id} className="mova-kb-card">
                  <b>
                    {k.title}
                    {k.notMeasured && <span className="mova-kb-tag">not measured</span>}
                  </b>
                  <ul>
                    {k.points.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                  {k.cite && <p className="mova-kb-cite">{k.cite}</p>}
                </div>
              ))}
            </div>
          </div>
        ))}
        <p className="mova-kb-cite">Source: {LECTURE_SOURCE}</p>
      </details>

      <details className="card mova-section mova-checklist mova-noprint" open={!result}>
        <summary>Filming checklist</summary>
        <ul>
          <li>
            <b>Tripod at hip height,</b> phone not moving. Down the line: behind the hands, pointed at the target. Face
            on: square to the chest.
          </li>
          <li>
            <b>Alone in frame,</b> whole body and club in shot, in good light. Fitted clothes help the knee and hip
            points.
          </li>
          <li>
            <b>Normal speed for tempo,</b> 240 fps slo-mo for positions. Trim to 3–10 seconds around the swing.
          </li>
          <li>
            <b>Several swings</b> from the same spot, with a note of what each ball did, so habits stand out from
            one-offs.
          </li>
        </ul>
      </details>
    </div>
  );
}
