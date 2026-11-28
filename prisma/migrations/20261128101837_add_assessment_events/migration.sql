-- CreateEnum
CREATE TYPE "AssessmentKind" AS ENUM ('SCORE', 'CORRECTION', 'EXAM', 'POINTS', 'PROMOTION');

-- CreateTable
CREATE TABLE "assessment_events" (
    "id" TEXT NOT NULL,
    "kind" "AssessmentKind" NOT NULL,
    "sessionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "policyVersion" INTEGER NOT NULL,
    "supersedesId" TEXT,
    "note" TEXT,
    "clientKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assessment_events_clientKey_key" ON "assessment_events"("clientKey");
