"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PoseLandmarker } from "@mediapipe/tasks-vision";
import { LM, type PoseFrame } from "@/lib/movement-analysis";
import {
  buildReport,
  detectKeyFramesFor,
  flagCounts,
  metricDefs,
  MOVEMENTS,
  sessionFix,
  summarizeMetrics,
  type MovementSettings,
} from "@/lib/movement-report";
import type { MovementKind, MovementReport } from "@/lib/movement-types";
import type { MobilityScreen } from "@/lib/mobility-screen";
import type { SavedKeyFrame, SavedMovementSession } from "@/lib/movement-session";
import {
  assignMovementDrills,
  deleteMovementSession,
  getMovementSessions,
  saveMovementSession,
} from "@/app/actions/movement-analysis";
import { canExportVideo, drawPose, exportOverlayVideo, frameAt } from "./pose-draw";
import { FindingsList, FixSection, ReferenceLibrary } from "./ReportSections";
import { MobilityScreenCard } from "./MobilityScreenCard";
import { CompareView, ProgressTable, SessionSummary, sessionLabel, type Comparable } from "./SessionPanels";

/** Movement Analysis (/pro/movement-analysis): golf swings, squats, deadlifts, rows and bench,
 *  analyzed in the clinician's browser.
 *
 *  Clips are read from the device into object URLs and never uploaded: pose tracking is
 *  MediaPipe's WebAssembly build, loaded from its CDN with its model. What can be saved (to a
 *  patient, through app/actions/movement-analysis.ts) is the numbers, the findings, the
 *  mobility screen and the pose landmarks at the key positions, never video or photos.
 *
 *  Several clips make one session: each is analyzed on its own, the session summary averages
 *  them, and the session's fix is the fault flagged in the most clips (lib/movement-report.ts).
 *  The measurements live in lib/movement-analysis.ts (golf), lib/squat-analysis.ts and
 *  lib/lift-analysis.ts. */

// Pinned to the installed package so the runtime and its JS bindings always match.
const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";

const MAX_FRAMES = 600;
const MAX_FPS = 30;
const MAX_SECONDS = 60;
const MAX_CLIPS = 10;

export interface PatientOption {
  id: string;
  patientCode: string;
  condition: string;
}

interface Clip {
  id: string;
  name: string;
  url: string;
  status: "queued" | "analyzing" | "done" | "error";
  error?: string;
  frames: PoseFrame[];
  size: { w: number; h: number };
  keyFrames: Record<string, number>;
  outcome: string;
}

let landmarkerPromise: Promise<PoseLandmarker> | null = null;

/** One landmarker per page load (the runtime and model are about 10 MB). GPU first, CPU if
 *  the browser can't give it WebGL. */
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
  if (video.src === url && video.readyState >= 2) return Promise.resolve();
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

/** The landmarks each movement's report measures, drawn in red. */
function highlightFor(s: MovementSettings): number[] {
  if (s.movement === "golf") return [LM.nose, s.side === "left" ? LM.leftHeel : LM.rightHeel];
  if (s.movement === "single-leg-squat")
    return s.side === "left" ? [LM.leftKnee, LM.leftHip, LM.rightHip] : [LM.rightKnee, LM.rightHip, LM.leftHip];
  if (s.movement === "deadlift") return [LM.leftHip, LM.rightHip, LM.leftWrist, LM.rightWrist];
  if (s.movement === "cable-row") return [LM.leftShoulder, LM.rightShoulder, LM.leftWrist, LM.rightWrist];
  if (s.movement === "bench-press") return [LM.leftWrist, LM.rightWrist, LM.leftElbow, LM.rightElbow];
  return [LM.leftKnee, LM.rightKnee, LM.leftHeel, LM.rightHeel];
}

function comparableFromClip(clip: Clip, report: MovementReport, label: string): Comparable {
  const keyFrames: SavedKeyFrame[] = report.keyFrames.flatMap((k) => {
    const lms = clip.frames[k.index]?.landmarks;
    return lms ? [{ key: k.key, label: k.label, points: lms.map((p) => [p.x, p.y] as [number, number]) }] : [];
  });
  return { id: `clip:${clip.id}`, label, keyFrames, aspect: clip.size.w / clip.size.h, metrics: report.metrics };
}

function comparableFromSaved(s: SavedMovementSession): Comparable {
  const metrics: Record<string, number | null> = {};
  for (const [k, v] of Object.entries(s.metrics)) metrics[k] = v?.mean ?? null;
  return { id: `saved:${s.id}`, label: sessionLabel(s), keyFrames: s.keyFrames, aspect: s.aspect, metrics };
}

const fmt = (n: number | undefined | null, digits = 1) => (n != null && Number.isFinite(n) ? n.toFixed(digits) : "–");
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
let clipSeq = 0;

export function MovementAnalysisWorkspace({ patients }: { patients: PatientOption[] }) {
  const [movement, setMovementState] = useState<MovementKind>("golf");
  const [view, setView] = useState("down-the-line");
  const [side, setSide] = useState<"left" | "right">("right");
  const [feet, setFeet] = useState("5");
  const [inches, setInches] = useState("8");
  const [slowMotion, setSlowMotion] = useState(false);

  const [clips, setClips] = useState<Clip[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ clip: number; of: number; done: number; total: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [stills, setStills] = useState<Record<string, string>>({});

  const [screen, setScreen] = useState<MobilityScreen>({});
  const [patientId, setPatientId] = useState("");
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [recordedOn, setRecordedOn] = useState(today);
  const [saved, setSaved] = useState<SavedMovementSession[]>([]);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, setPending] = useState<"save" | "assign" | null>(null);
  const [compareA, setCompareA] = useState("");
  const [compareB, setCompareB] = useState("");
  const [exporting, setExporting] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const playerRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const workerVideoRef = useRef<HTMLVideoElement>(null);
  const cancelRef = useRef(false);
  const clipsRef = useRef<Clip[]>([]);
  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);

  const def = MOVEMENTS[movement];
  const heightInches = Number(feet) * 12 + Number(inches);
  const heightValid = Number.isFinite(heightInches) && heightInches >= 36 && heightInches <= 90;
  const settings: MovementSettings = useMemo(
    () => ({ movement, view, side, heightInches, slowMotion }),
    [movement, view, side, heightInches, slowMotion],
  );
  const defs = useMemo(() => metricDefs(movement, view), [movement, view]);
  const highlight = useMemo(() => highlightFor(settings), [settings]);

  // Release every clip's object URL when the page unmounts.
  useEffect(() => () => clipsRef.current.forEach((c) => URL.revokeObjectURL(c.url)), []);

  const analyzed = useMemo(() => {
    if (!heightValid) return [];
    return clips
      .filter((c) => c.status === "done")
      .map((clip) => ({ clip, report: buildReport(settings, clip.frames, clip.size, clip.keyFrames) }));
  }, [clips, settings, heightValid]);

  const active = analyzed.find((a) => a.clip.id === activeId) ?? analyzed[0] ?? null;
  const reports = useMemo(() => analyzed.map((a) => a.report), [analyzed]);
  const summary = useMemo(() => summarizeMetrics(reports, defs), [reports, defs]);
  const flags = useMemo(() => flagCounts(reports), [reports]);
  const fix = sessionFix(reports);
  const multi = analyzed.length > 1;
  const flaggedIn: Record<string, string> = {};
  if (multi) for (const f of flags) flaggedIn[f.id] = `${f.flagged} of ${f.n}`;

  // Saved sessions for the chosen patient (or the unlinked ones) and this movement.
  useEffect(() => {
    let cancelled = false;
    getMovementSessions(patientId || "unlinked", movement).then((rows) => {
      if (!cancelled) setSaved(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [patientId, movement]);
  const savedThisView = saved.filter((s) => s.view === view);

  function setMovement(next: MovementKind) {
    clips.forEach((c) => URL.revokeObjectURL(c.url));
    setClips([]);
    setActiveId(null);
    setStills({});
    setCompareA("");
    setCompareB("");
    setMovementState(next);
    setView(MOVEMENTS[next].views[0].value);
    setSide("right");
  }

  function addFiles(files: FileList | null) {
    clips.forEach((c) => URL.revokeObjectURL(c.url));
    const list = Array.from(files ?? []).slice(0, MAX_CLIPS);
    const next: Clip[] = list.map((f) => ({
      id: `c${++clipSeq}`,
      name: f.name,
      url: URL.createObjectURL(f),
      status: "queued",
      frames: [],
      size: { w: 0, h: 0 },
      keyFrames: {},
      outcome: "",
    }));
    setClips(next);
    setActiveId(next[0]?.id ?? null);
    setStills({});
    setCompareA("");
    setCompareB("");
    setStatus(null);
  }

  const patchClip = (id: string, patch: Partial<Clip>) =>
    setClips((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  async function analyzeAll() {
    const video = workerVideoRef.current;
    if (!video) return;
    cancelRef.current = false;
    const queue = clipsRef.current.filter((c) => c.status !== "done");
    setLoading(true);
    let landmarker: PoseLandmarker;
    try {
      landmarker = await getLandmarker();
    } catch {
      setLoading(false);
      queue.forEach((c) =>
        patchClip(c.id, { status: "error", error: "Couldn't load the pose-tracking model. Check the connection and try again." }),
      );
      return;
    }
    setLoading(false);
    for (let q = 0; q < queue.length; q++) {
      const clip = queue[q];
      if (cancelRef.current) break;
      patchClip(clip.id, { status: "analyzing", error: undefined });
      try {
        try {
          await loadVideo(video, clip.url);
        } catch {
          throw new Error(
            "This browser can't play this file. iPhone clips are often HEVC: try Safari, or set the camera to Most Compatible.",
          );
        }
        const duration = video.duration;
        if (!Number.isFinite(duration) || duration <= 0) throw new Error("Couldn't read the clip's length.");
        if (duration > MAX_SECONDS) throw new Error(`Trim the clip to ${MAX_SECONDS} seconds or less.`);
        const fps = Math.min(MAX_FPS, MAX_FRAMES / duration);
        const total = Math.max(2, Math.floor(duration * fps));
        const out: PoseFrame[] = [];
        // VIDEO mode needs strictly increasing timestamps across every clip, hence the clock.
        const base = performance.now();
        for (let i = 0; i < total; i++) {
          if (cancelRef.current) break;
          const t = Math.min(duration - 0.001, i / fps);
          await seek(video, t);
          const res = landmarker.detectForVideo(video, base + i * (1000 / fps));
          const lms = res.landmarks[0];
          out.push({ t, landmarks: lms ? lms.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility })) : null });
          if (i % 5 === 0) setProgress({ clip: q + 1, of: queue.length, done: i + 1, total });
        }
        if (cancelRef.current) {
          patchClip(clip.id, { status: "queued" });
          break;
        }
        if (out.filter((f) => f.landmarks).length < 8) {
          throw new Error("No one was found. Film the whole body, alone in frame, in good light.");
        }
        patchClip(clip.id, {
          status: "done",
          frames: out,
          size: { w: video.videoWidth, h: video.videoHeight },
          keyFrames: detectKeyFramesFor(settings, out, video.videoHeight, video.videoWidth),
        });
      } catch (e) {
        patchClip(clip.id, { status: "error", error: e instanceof Error ? e.message : "Analysis failed." });
      }
    }
    setProgress(null);
  }

  const renderStill = useCallback(
    async (clip: Clip, index: number): Promise<string | null> => {
      const video = workerVideoRef.current;
      const f = clip.frames[index];
      if (!video || !f) return null;
      await loadVideo(video, clip.url);
      await seek(video, f.t);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (f.landmarks) drawPose(ctx, f.landmarks, canvas.width, canvas.height, highlight);
      return canvas.toDataURL("image/jpeg", 0.85);
    },
    [highlight],
  );

  // Stills for the active clip's key positions, rendered when a position moves.
  const busy = progress !== null || loading;
  useEffect(() => {
    if (!active || busy) return;
    let cancelled = false;
    (async () => {
      for (const k of active.report.keyFrames) {
        const id = `${active.clip.id}|${k.key}|${k.index}|${highlight.join(",")}`;
        if (cancelled) return;
        if (stills[id]) continue;
        const data = await renderStill(active.clip, k.index);
        if (cancelled || !data) return;
        setStills((s) => ({ ...s, [id]: data }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, busy, stills, renderStill, highlight]);

  // Live overlay on the active clip while it plays or is scrubbed.
  const activeClip = active?.clip ?? null;
  useEffect(() => {
    const video = playerRef.current;
    const canvas = overlayRef.current;
    if (!video || !canvas || !activeClip) return;
    let raf = 0;
    const tick = () => {
      const ctx = canvas.getContext("2d");
      if (ctx && video.videoWidth) {
        if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
        if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const f = activeClip.frames[frameAt(activeClip.frames, video.currentTime)];
        if (f?.landmarks) drawPose(ctx, f.landmarks, canvas.width, canvas.height, highlight);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeClip, highlight]);

  function moveKey(clip: Clip, key: string, index: number) {
    patchClip(clip.id, { keyFrames: { ...clip.keyFrames, [key]: Math.max(0, Math.min(clip.frames.length - 1, index)) } });
  }

  function jumpTo(clip: Clip, index: number) {
    const v = playerRef.current;
    if (v && clip.frames[index]) {
      v.pause();
      v.currentTime = clip.frames[index].t;
    }
  }

  async function exportVideo() {
    if (!active) return;
    setExportError(null);
    setExporting(0);
    try {
      const { blob, ext } = await exportOverlayVideo(active.clip.url, active.clip.frames, highlight, (p) => setExporting(p));
      const a = document.createElement("a");
      const href = URL.createObjectURL(blob);
      a.href = href;
      a.download = `${movement}-${active.clip.name.replace(/\.[^.]+$/, "")}-overlay.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setExporting(null);
    }
  }

  async function save() {
    if (!active || !fix) return;
    setPending("save");
    setStatus(null);
    const keyFrames = comparableFromClip(active.clip, active.report, "").keyFrames;
    const res = await saveMovementSession({
      patientId: patientId || null,
      label,
      movement,
      view,
      side: def.side ? side : null,
      heightInches,
      clipCount: analyzed.length,
      headline: active.report.stats.map((s) => `${s.value} ${s.label}`).join(" · "),
      fixTitle: fix.title,
      metrics: summary,
      findings: active.report.findings.map((f) => ({
        id: f.id,
        label: f.label,
        value: f.value,
        ok: f.ok,
        ...(multi && flaggedIn[f.id] ? { flaggedIn: flaggedIn[f.id] } : {}),
      })),
      drills: fix.drills,
      screen,
      outcomes: analyzed.map((a) => a.clip.outcome),
      keyFrames,
      aspect: active.clip.size.w / active.clip.size.h,
      note,
      recordedOn,
    });
    setPending(null);
    if (!res.ok) {
      setStatus({ kind: "error", text: res.error });
      return;
    }
    setSaved((s) => [...s, res.session].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)));
    const who = patients.find((p) => p.id === patientId)?.patientCode;
    setStatus({ kind: "ok", text: `Saved${who ? ` to ${who}` : ""}. It's in the progress table below.` });
  }

  async function assign() {
    if (!fix || !patientId) return;
    setPending("assign");
    setStatus(null);
    const res = await assignMovementDrills(patientId, `${def.label}: ${fix.title}`, fix.drills);
    setPending(null);
    const who = patients.find((p) => p.id === patientId)?.patientCode;
    setStatus(
      res.ok
        ? { kind: "ok", text: `The ${fix.drills.length} drills are assigned to ${who} as a home program.` }
        : { kind: "error", text: res.error },
    );
  }

  async function remove(id: string) {
    const res = await deleteMovementSession(id);
    if (res.ok) setSaved((s) => s.filter((x) => x.id !== id));
    else setStatus({ kind: "error", text: res.error });
  }

  const comparables: Comparable[] = [
    ...analyzed.map((a, i) => comparableFromClip(a.clip, a.report, `Clip ${i + 1}${a.clip.outcome ? ` (${a.clip.outcome})` : ""}`)),
    ...savedThisView.map(comparableFromSaved),
  ];
  const cA = comparables.find((c) => c.id === compareA);
  const cB = comparables.find((c) => c.id === compareB);
  const activeIndex = active ? analyzed.findIndex((a) => a.clip.id === active.clip.id) : -1;
  const viewLabel = def.views.find((v) => v.value === view)?.label ?? view;
  const patientCode = patients.find((p) => p.id === patientId)?.patientCode;

  return (
    <div className="mova">
      <header className="mova-head">
        <div>
          <h1 className="mova-title">Movement Analysis</h1>
          <p className="mova-subtitle">
            Golf swings, squats and lifts: pose tracking, key positions, one fix with drills, and progress
            over time. Clips are analyzed on this device and never uploaded.
          </p>
        </div>
        {active && (
          <button type="button" className="btn btn-secondary mova-noprint" onClick={() => window.print()}>
            Print report
          </button>
        )}
      </header>

      <section className="card mova-setup mova-noprint" aria-labelledby="mova-setup-h">
        <h2 id="mova-setup-h" className="mova-h2">
          New analysis
        </h2>
        <div className="mova-movements" role="radiogroup" aria-label="Movement">
          {(Object.keys(MOVEMENTS) as MovementKind[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={movement === m}
              className={`mova-chip${movement === m ? " is-on" : ""}`}
              onClick={() => movement !== m && setMovement(m)}
            >
              {MOVEMENTS[m].label}
            </button>
          ))}
        </div>
        <div className="mova-fields">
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
          {def.side && (
            <label className="mova-field">
              <span>{def.side.label}</span>
              <select className="input" value={side} onChange={(e) => setSide(e.target.value as "left" | "right")}>
                {def.side.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="mova-field">
            <span>Camera</span>
            <select className="input" value={view} onChange={(e) => setView(e.target.value)} disabled={def.views.length === 1}>
              {def.views.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {movement === "golf" && (
          <label className="mova-check">
            <input type="checkbox" checked={slowMotion} onChange={(e) => setSlowMotion(e.target.checked)} />
            Slo-mo clips (tempo can&rsquo;t be timed from slo-mo)
          </label>
        )}
        <div className="mova-file-row">
          <input type="file" accept="video/*" multiple aria-label="Videos" onChange={(e) => addFiles(e.target.files)} />
          <button
            type="button"
            className="btn btn-primary"
            disabled={clips.length === 0 || busy || !heightValid || clips.every((c) => c.status === "done")}
            onClick={analyzeAll}
          >
            {busy ? "Analyzing…" : clips.length > 1 ? `Analyze ${clips.length} clips` : "Analyze"}
          </button>
          {busy && (
            <button type="button" className="btn btn-secondary" onClick={() => (cancelRef.current = true)}>
              Cancel
            </button>
          )}
        </div>
        <p className="mova-fine">Pick up to {MAX_CLIPS} clips filmed from the same spot: together they make one session.</p>
        {!heightValid && <p className="mova-error">Enter a height between 3 and 7½ feet.</p>}
        {loading && <p className="mova-status">Loading the pose-tracking model…</p>}
        {progress && (
          <div className="mova-status">
            <progress max={progress.total} value={progress.done} />
            <span>
              {progress.of > 1 ? `Clip ${progress.clip} of ${progress.of}: ` : ""}frame {progress.done} of {progress.total}
            </span>
          </div>
        )}
        <p className="mova-fine">
          For players under 18, have a parent&rsquo;s written OK to film them. Saving keeps numbers and stick-figure
          positions only, never the video.
        </p>
      </section>

      <video ref={workerVideoRef} className="mova-hidden" muted playsInline preload="auto" aria-hidden="true" />

      {clips.length > 0 && (
        <section className="mova-clips mova-noprint" aria-label="Clips">
          {clips.map((c, i) => (
            <div key={c.id} className={`mova-clip${active?.clip.id === c.id ? " is-active" : ""} is-${c.status}`}>
              <button
                type="button"
                className="mova-clip-main"
                disabled={c.status !== "done"}
                onClick={() => setActiveId(c.id)}
                aria-pressed={active?.clip.id === c.id}
              >
                <b>Clip {i + 1}</b>
                <span>
                  {c.status === "done"
                    ? (analyzed.find((a) => a.clip.id === c.id)?.report.stats[0].value ?? "")
                    : c.status === "analyzing"
                      ? "Analyzing…"
                      : c.status === "error"
                        ? "Failed"
                        : "Waiting"}
                </span>
                <small>{c.name}</small>
              </button>
              {c.status === "done" && (
                <select
                  className="input mova-outcome"
                  aria-label={`Clip ${i + 1} result`}
                  value={c.outcome}
                  onChange={(e) => patchClip(c.id, { outcome: e.target.value })}
                >
                  <option value="">Result…</option>
                  {def.outcomes.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              )}
              {c.status === "error" && <p className="mova-error">{c.error}</p>}
            </div>
          ))}
        </section>
      )}

      {active && fix && (
        <>
          <section className="mova-hero">
            <div className="mova-hero-text">
              <div className="mova-kicker">
                {label.trim() || def.label} · {viewLabel}
                {def.side ? ` · ${def.side.options.find((o) => o.value === side)?.label}` : ""}
              </div>
              <h2 className="mova-headline">{fix.title}</h2>
              <p className="mova-why">{fix.why}</p>
              <div className="mova-stats">
                {active.report.stats.map((s) => (
                  <div key={s.label} className="mova-stat">
                    <b>{s.value}</b>
                    <small>{s.label}</small>
                  </div>
                ))}
              </div>
              <p className="mova-fine">
                {multi ? `Clip ${activeIndex + 1} of ${analyzed.length} shown. ` : ""}
                Distances scaled to {Math.floor(heightInches / 12)}&prime;{heightInches % 12}&Prime;. Pose found in{" "}
                {Math.round(active.report.coverage * 100)}% of frames.
              </p>
              <div className="mova-export mova-noprint">
                {canExportVideo() && (
                  <button type="button" className="btn btn-secondary" disabled={exporting !== null} onClick={exportVideo}>
                    {exporting !== null ? `Recording… ${Math.round(exporting * 100)}%` : "Download overlay video"}
                  </button>
                )}
                {exportError && <p className="mova-error">{exportError}</p>}
              </div>
            </div>
            <div
              className="mova-player"
              style={{
                aspectRatio: `${active.clip.size.w} / ${active.clip.size.h}`,
                maxWidth: `calc(70vh * ${active.clip.size.w / active.clip.size.h})`,
              }}
            >
              <video ref={playerRef} key={active.clip.id} src={active.clip.url} controls playsInline muted loop />
              <canvas ref={overlayRef} aria-hidden="true" />
            </div>
          </section>

          {multi && (
            <SessionSummary
              defs={defs}
              summary={summary}
              flags={flags}
              outcomes={analyzed.map((a) => a.clip.outcome)}
              clipCount={analyzed.length}
            />
          )}

          <section className="mova-section">
            <h2 className="mova-h2">Key positions{multi ? `: clip ${activeIndex + 1}` : ""}</h2>
            <p className="mova-fine mova-noprint">Picked automatically. If one is off, nudge it with the slider.</p>
            <div className="mova-frames">
              {active.report.keyFrames.map((k) => {
                const still = stills[`${active.clip.id}|${k.key}|${k.index}|${highlight.join(",")}`];
                return (
                  <figure key={k.key} className="mova-frame">
                    {still ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a local data URL, nothing to optimize
                      <img src={still} alt={`${k.label} with pose lines drawn on`} />
                    ) : (
                      <div className="mova-frame-ph" style={{ aspectRatio: `${active.clip.size.w} / ${active.clip.size.h}` }} />
                    )}
                    <figcaption>
                      <b>{k.label}</b>
                      <span className="mova-adjust mova-noprint">
                        <input
                          type="range"
                          min={0}
                          max={active.clip.frames.length - 1}
                          value={k.index}
                          aria-label={`${k.label} frame`}
                          onChange={(e) => moveKey(active.clip, k.key, Number(e.target.value))}
                        />
                        <button type="button" className="btn btn-secondary" onClick={() => jumpTo(active.clip, k.index)}>
                          {fmt(active.clip.frames[k.index]?.t, 2)}s
                        </button>
                      </span>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </section>

          <section className="mova-section">
            <h2 className="mova-h2">What the numbers show{multi ? `: clip ${activeIndex + 1}` : ""}</h2>
            <FindingsList findings={active.report.findings} movement={movement} flagged={multi ? flaggedIn : undefined} />
          </section>

          <FixSection
            fix={fix}
            movement={movement}
            clipNote={multi ? "The session's fix: the fault flagged in the most clips." : undefined}
          />

          <MobilityScreenCard
            ctx={{ movement, fixId: fix.id, side: def.side ? side : undefined }}
            screen={screen}
            onChange={setScreen}
          />

          <section className="card mova-section mova-save">
            <h2 className="mova-h2">Your read, and save</h2>
            <textarea
              className="input mova-note"
              rows={4}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What you saw, what to work on first, and when to film again."
              aria-label="Clinician note"
            />
            {note.trim() && <p className="mova-print-only mova-note-print">{note}</p>}
            <div className="mova-save-row mova-noprint">
              <label className="mova-field">
                <span>Patient</span>
                <select className="input" value={patientId} onChange={(e) => setPatientId(e.target.value)}>
                  <option value="">No patient (saved unlinked)</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.patientCode} · {p.condition}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mova-field">
                <span>Label</span>
                <input
                  className="input"
                  value={label}
                  maxLength={60}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Driver, range"
                />
              </label>
              <label className="mova-field">
                <span>Filmed on</span>
                <input className="input" type="date" value={recordedOn} onChange={(e) => setRecordedOn(e.target.value)} />
              </label>
            </div>
            <p className="mova-fine mova-noprint">
              Use a patient code or a short label, not a name. Patients come from your Clinician Dashboard.
            </p>
            <div className="mova-file-row mova-noprint">
              <button type="button" className="btn btn-primary" disabled={pending !== null} onClick={save}>
                {pending === "save" ? "Saving…" : "Save session"}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={pending !== null || !patientId || fix.drills.length === 0}
                onClick={assign}
                title={patientId ? undefined : "Pick a patient first"}
              >
                {pending === "assign" ? "Assigning…" : "Assign drills as home program"}
              </button>
            </div>
            {status && (
              <p className={status.kind === "ok" ? "mova-ok" : "mova-error"} role="status">
                {status.text}
              </p>
            )}
          </section>
        </>
      )}

      {(comparables.length >= 2 || savedThisView.length > 0) && (
        <section className="card mova-section mova-noprint">
          <h2 className="mova-h2">Compare</h2>
          <p className="mova-fine">
            Two clips from this session, or saved sessions ({patientCode ?? "unlinked"}, {viewLabel.toLowerCase()} view),
            overlaid as stick figures at each key position.
          </p>
          <div className="mova-save-row">
            {[
              { value: compareA, set: setCompareA, label: "First" },
              { value: compareB, set: setCompareB, label: "Second" },
            ].map((s) => (
              <label key={s.label} className="mova-field">
                <span>{s.label}</span>
                <select className="input" value={s.value} onChange={(e) => s.set(e.target.value)}>
                  <option value="">Choose…</option>
                  {comparables.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {cA && cB && cA.id !== cB.id && <CompareView a={cA} b={cB} defs={defs} />}
        </section>
      )}

      <section className="card mova-section mova-noprint">
        <h2 className="mova-h2">Progress: {patientCode ?? "unlinked sessions"}</h2>
        {savedThisView.length === 0 ? (
          <p className="mova-fine">
            No saved {def.label.toLowerCase()} sessions here yet ({viewLabel.toLowerCase()} view). Pick a patient in the
            save panel to see theirs.
          </p>
        ) : (
          <ProgressTable sessions={savedThisView} defs={defs} onDelete={remove} />
        )}
      </section>

      <ReferenceLibrary movement={movement} />

      <details className="card mova-section mova-checklist mova-noprint" open={!active}>
        <summary>Filming checklist: {def.label.toLowerCase()}</summary>
        <ul>
          {def.checklist.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
