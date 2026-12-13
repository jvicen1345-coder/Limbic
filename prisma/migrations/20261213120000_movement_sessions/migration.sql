-- Movement Analysis saved sessions (see the MovementSession model). Numbers and pose landmarks only:
-- the clips themselves are analyzed in the browser and never stored.
-- CreateTable
CREATE TABLE "MovementSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "patientId" TEXT,
    "patientCode" TEXT,
    "label" TEXT,
    "movement" TEXT NOT NULL,
    "view" TEXT NOT NULL,
    "side" TEXT,
    "heightInches" INTEGER NOT NULL,
    "clipCount" INTEGER NOT NULL DEFAULT 1,
    "headline" TEXT NOT NULL,
    "fixTitle" TEXT NOT NULL,
    "metrics" JSONB NOT NULL,
    "findings" JSONB NOT NULL,
    "drills" JSONB NOT NULL,
    "screen" JSONB NOT NULL DEFAULT '{}',
    "outcomes" JSONB NOT NULL DEFAULT '[]',
    "keyFrames" JSONB NOT NULL,
    "aspect" REAL NOT NULL,
    "note" TEXT,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MovementSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MovementSession_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "ClinicalPatient" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MovementSession_userId_recordedAt_idx" ON "MovementSession"("userId", "recordedAt");

-- CreateIndex
CREATE INDEX "MovementSession_patientId_movement_recordedAt_idx" ON "MovementSession"("patientId", "movement", "recordedAt");
