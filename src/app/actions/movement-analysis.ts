"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { drillsToHep } from "@/lib/movement-report";
import {
  MOVEMENT_KINDS,
  sessionFromRow,
  validateSessionInput,
  type SavedMovementSession,
} from "@/lib/movement-session";
import type { MovementKind, ReportDrill } from "@/lib/movement-types";
import { assignHEP, type ClinicianDashboardResult } from "./clinician-dashboard";

/**
 * Movement Analysis (/pro/movement-analysis) server actions: saving, listing and deleting
 * sessions, and handing a session's drills to a patient's home program.
 *
 * Same conventions as app/actions/force-lab.ts: the acting user always comes from the
 * session, never the client; every patient and session id is checked against that user
 * before it is read or written. The analysis itself happens in the browser; what arrives
 * here is numbers and landmarks, validated by lib/movement-session.ts.
 */

async function requireProUser() {
  const user = await getCurrentUser();
  if (!user || !user.isPro) return null;
  return user;
}

async function requireOwnedPatient(userId: string, patientId: string) {
  const patient = await prisma.clinicalPatient.findUnique({ where: { id: patientId } });
  if (!patient || patient.userId !== userId) return null;
  return patient;
}

export async function saveMovementSession(
  raw: unknown,
): Promise<ClinicianDashboardResult<{ session: SavedMovementSession }>> {
  const user = await requireProUser();
  if (!user) return { ok: false, error: "Not authorized." };
  const parsed = validateSessionInput(raw);
  if (!parsed.ok) return parsed;
  const v = parsed.value;

  let patientCode: string | null = null;
  if (v.patientId) {
    const patient = await requireOwnedPatient(user.id, v.patientId);
    if (!patient) return { ok: false, error: "Patient not found." };
    patientCode = patient.patientCode;
  }

  const row = await prisma.movementSession.create({
    data: {
      userId: user.id,
      patientId: v.patientId ?? null,
      patientCode,
      label: v.label ?? null,
      movement: v.movement,
      view: v.view,
      side: v.side ?? null,
      heightInches: v.heightInches,
      clipCount: v.clipCount,
      headline: v.headline,
      fixTitle: v.fixTitle,
      metrics: v.metrics as object,
      findings: v.findings as object,
      drills: v.drills as object,
      screen: v.screen as object,
      outcomes: v.outcomes,
      keyFrames: v.keyFrames as object,
      aspect: v.aspect,
      note: v.note ?? null,
      recordedAt: v.recordedOn ? new Date(`${v.recordedOn}T12:00:00`) : new Date(),
    },
  });

  revalidatePath("/pro/movement-analysis");
  if (v.patientId) revalidatePath("/pro/dashboard");
  return { ok: true, session: sessionFromRow(row) };
}

/** Saved sessions, oldest first: one patient's, or (patientId "unlinked") the ones saved
 *  without a patient. Optionally one movement only. */
export async function getMovementSessions(
  patientId: string,
  movement?: MovementKind,
): Promise<SavedMovementSession[]> {
  const user = await requireProUser();
  if (!user) return [];
  if (patientId !== "unlinked" && !(await requireOwnedPatient(user.id, patientId))) return [];
  const rows = await prisma.movementSession.findMany({
    where: {
      userId: user.id,
      patientId: patientId === "unlinked" ? null : patientId,
      ...(movement && MOVEMENT_KINDS.includes(movement) ? { movement } : {}),
    },
    orderBy: { recordedAt: "asc" },
    take: 200,
  });
  return rows.map(sessionFromRow);
}

export async function deleteMovementSession(sessionId: string): Promise<ClinicianDashboardResult> {
  const user = await requireProUser();
  if (!user) return { ok: false, error: "Not authorized." };
  const row = await prisma.movementSession.findUnique({ where: { id: sessionId }, select: { userId: true, patientId: true } });
  if (!row || row.userId !== user.id) return { ok: false, error: "Session not found." };
  await prisma.movementSession.delete({ where: { id: sessionId } });
  revalidatePath("/pro/movement-analysis");
  if (row.patientId) revalidatePath("/pro/dashboard");
  return { ok: true };
}

/** "Assign as home program": the session's drills become a HEP assignment on the patient,
 *  through the Clinician Dashboard's own assignHEP, so it shows up wherever assigned
 *  programs already do (the dashboard and the Patient Brief). */
export async function assignMovementDrills(
  patientId: string,
  programName: string,
  drills: ReportDrill[],
): Promise<ClinicianDashboardResult> {
  const user = await requireProUser();
  if (!user) return { ok: false, error: "Not authorized." };
  const clean = (Array.isArray(drills) ? drills : []).slice(0, 6).filter(
    (d) => typeof d?.name === "string" && typeof d?.how === "string" && typeof d?.dose === "string",
  );
  if (clean.length === 0) return { ok: false, error: "No drills to assign." };
  const name = typeof programName === "string" && programName.trim() ? programName.trim().slice(0, 120) : "Movement Analysis drills";
  const result = await assignHEP(patientId, null, name, drillsToHep(clean));
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}
