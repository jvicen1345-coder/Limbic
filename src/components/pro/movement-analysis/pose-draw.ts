/** Drawing helpers for Movement Analysis: the skeleton overlay on video and stills, and the
 *  overlay-video export. Browser-only (canvas, MediaRecorder). */

import { LM, SKELETON, type Landmark, type PoseFrame } from "@/lib/movement-analysis";

const DOTS = [LM.nose, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30];

/** Draws the skeleton, the spine line (mid-hip to mid-shoulder) in green, and the
 *  `highlight` landmarks in red: the points the report measures. */
export function drawPose(ctx: CanvasRenderingContext2D, lms: Landmark[], w: number, h: number, highlight: number[]) {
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
  for (const i of DOTS) {
    ctx.beginPath();
    ctx.fillStyle = highlight.includes(i) ? "#ff6a5c" : "#ffffff";
    ctx.arc(lms[i].x * w, lms[i].y * h, line * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Index of the sampled frame nearest to time t. Frames are in time order. */
export function frameAt(frames: PoseFrame[], t: number): number {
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

/** The best recording format this browser offers: MP4 where it can (Safari, recent Chrome),
 *  otherwise WebM. */
function recorderType(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const [mime, ext] of [
    ["video/mp4;codecs=avc1", "mp4"],
    ["video/mp4", "mp4"],
    ["video/webm;codecs=vp9", "webm"],
    ["video/webm", "webm"],
  ] as const) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  }
  return null;
}

export function canExportVideo(): boolean {
  return recorderType() !== null && typeof HTMLCanvasElement !== "undefined" && "captureStream" in HTMLCanvasElement.prototype;
}

/** Plays the clip once in real time with the skeleton drawn on, recording the result. The
 *  output stays on the device as a download, like everything else on the page. */
export async function exportOverlayVideo(
  url: string,
  frames: PoseFrame[],
  highlight: number[],
  onProgress: (share: number) => void,
): Promise<{ blob: Blob; ext: string }> {
  const type = recorderType();
  if (!type) throw new Error("This browser can't record video.");
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("Couldn't load the clip."));
  });
  const scale = Math.min(1, 1080 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't draw the video.");

  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  let raf = 0;
  const draw = () => {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const f = frames[frameAt(frames, video.currentTime)];
    if (f?.landmarks) drawPose(ctx, f.landmarks, canvas.width, canvas.height, highlight);
    onProgress(video.duration ? video.currentTime / video.duration : 0);
    raf = requestAnimationFrame(draw);
  };

  video.currentTime = 0;
  recorder.start(250);
  draw();
  await video.play();
  await new Promise<void>((resolve) => {
    video.onended = () => resolve();
  });
  cancelAnimationFrame(raf);
  draw();
  cancelAnimationFrame(raf);
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  onProgress(1);
  return { blob: new Blob(chunks, { type: type.mime.split(";")[0] }), ext: type.ext };
}
