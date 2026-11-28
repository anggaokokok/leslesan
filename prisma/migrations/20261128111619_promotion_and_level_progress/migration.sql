-- AlterTable
ALTER TABLE "assessment_events" ALTER COLUMN "sessionId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "promotion_decisions" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "fromLevelId" TEXT NOT NULL,
    "toLevelId" TEXT NOT NULL,
    "basis" JSONB NOT NULL,
    "approverId" TEXT NOT NULL,
    "policyVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientKey" TEXT NOT NULL,

    CONSTRAINT "promotion_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "level_progresses" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "currentLevelId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "level_progresses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "promotion_decisions_clientKey_key" ON "promotion_decisions"("clientKey");

-- CreateIndex
CREATE UNIQUE INDEX "level_progresses_studentId_key" ON "level_progresses"("studentId");
