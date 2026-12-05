-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'ORGANIZER', 'ADMIN');

-- CreateEnum
CREATE TYPE "ChallengeStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'RUNNING', 'FINISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AccountMode" AS ENUM ('PRACTICE', 'EXAM');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'PASSED', 'FAILED', 'CLOSED');

-- CreateEnum
CREATE TYPE "TradeSide" AS ENUM ('LONG', 'SHORT');

-- CreateEnum
CREATE TYPE "TradeStatus" AS ENUM ('OPEN', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ParticipantStatus" AS ENUM ('REGISTERED', 'ACTIVE', 'PASSED', 'FAILED', 'DISQUALIFIED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "organizerApprovedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Challenge" (
    "id" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "reviewedById" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" "ChallengeStatus" NOT NULL DEFAULT 'DRAFT',
    "symbol" TEXT NOT NULL,
    "allowedTimeframes" TEXT[],
    "startingBalance" DECIMAL(18,2) NOT NULL,
    "maxOpenPositions" INTEGER,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "profitTargetPct" DECIMAL(8,3) NOT NULL,
    "dailyLossLimitPct" DECIMAL(8,3) NOT NULL,
    "totalLossLimitPct" DECIMAL(8,3) NOT NULL,
    "floatingRiskLimitPct" DECIMAL(8,3),
    "riskTimeZone" TEXT NOT NULL DEFAULT 'UTC',
    "hideSymbol" BOOLEAN NOT NULL DEFAULT false,
    "hideTimeframe" BOOLEAN NOT NULL DEFAULT false,
    "hidePriceScale" BOOLEAN NOT NULL DEFAULT false,
    "rulesSnapshot" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Challenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "challengeId" UUID,
    "mode" "AccountMode" NOT NULL,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "initialBalance" DECIMAL(18,2) NOT NULL,
    "balance" DECIMAL(18,2) NOT NULL,
    "equity" DECIMAL(18,2) NOT NULL,
    "replaySymbol" TEXT,
    "replayTimeframe" TEXT,
    "replayCursor" INTEGER NOT NULL DEFAULT 0,
    "lastReplayStepAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChallengeParticipant" (
    "id" UUID NOT NULL,
    "challengeId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "status" "ParticipantStatus" NOT NULL DEFAULT 'REGISTERED',
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalReturnPct" DECIMAL(10,4),
    "finalRank" INTEGER,
    CONSTRAINT "ChallengeParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trade" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "symbol" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "side" "TradeSide" NOT NULL,
    "status" "TradeStatus" NOT NULL DEFAULT 'OPEN',
    "quantity" DECIMAL(18,6) NOT NULL,
    "entryPrice" DECIMAL(20,10) NOT NULL,
    "stopLoss" DECIMAL(20,10),
    "takeProfit" DECIMAL(20,10),
    "exitPrice" DECIMAL(20,10),
    "realizedPnl" DECIMAL(18,2),
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    CONSTRAINT "Trade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TradeEvent" (
    "id" BIGSERIAL NOT NULL,
    "tradeId" UUID NOT NULL,
    "actorUserId" UUID,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TradeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChallengeReplayCandle" (
    "challengeId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "open" DECIMAL(20,10) NOT NULL,
    "high" DECIMAL(20,10) NOT NULL,
    "low" DECIMAL(20,10) NOT NULL,
    "close" DECIMAL(20,10) NOT NULL,
    "volume" DECIMAL(24,8),
    CONSTRAINT "ChallengeReplayCandle_pkey" PRIMARY KEY ("challengeId", "sequence")
);

-- CreateTable
CREATE TABLE "MarketCandle" (
    "symbol" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "open" DECIMAL(20,10) NOT NULL,
    "high" DECIMAL(20,10) NOT NULL,
    "low" DECIMAL(20,10) NOT NULL,
    "close" DECIMAL(20,10) NOT NULL,
    "volume" DECIMAL(24,8),
    CONSTRAINT "MarketCandle_pkey" PRIMARY KEY ("symbol", "timeframe", "openedAt")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "actorUserId" UUID,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyRiskBaseline" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "dayKey" VARCHAR(10) NOT NULL,
    "baselineEquity" DECIMAL(18,2) NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DailyRiskBaseline_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "Challenge_status_startsAt_endsAt_idx" ON "Challenge"("status", "startsAt", "endsAt");
CREATE INDEX "Challenge_createdById_createdAt_idx" ON "Challenge"("createdById", "createdAt");
CREATE INDEX "Account_userId_createdAt_idx" ON "Account"("userId", "createdAt");
CREATE INDEX "Account_challengeId_idx" ON "Account"("challengeId");
CREATE UNIQUE INDEX "ChallengeParticipant_accountId_key" ON "ChallengeParticipant"("accountId");
CREATE INDEX "ChallengeParticipant_challengeId_finalRank_idx" ON "ChallengeParticipant"("challengeId", "finalRank");
CREATE UNIQUE INDEX "ChallengeParticipant_challengeId_userId_key" ON "ChallengeParticipant"("challengeId", "userId");
CREATE INDEX "Trade_accountId_openedAt_idx" ON "Trade"("accountId", "openedAt");
CREATE INDEX "Trade_accountId_status_idx" ON "Trade"("accountId", "status");
CREATE INDEX "TradeEvent_tradeId_createdAt_idx" ON "TradeEvent"("tradeId", "createdAt");
CREATE INDEX "ChallengeReplayCandle_challengeId_openedAt_idx" ON "ChallengeReplayCandle"("challengeId", "openedAt");
CREATE UNIQUE INDEX "ChallengeReplayCandle_challengeId_openedAt_key" ON "ChallengeReplayCandle"("challengeId", "openedAt");
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");
CREATE INDEX "AuditLog_actorUserId_createdAt_idx" ON "AuditLog"("actorUserId", "createdAt");
CREATE INDEX "DailyRiskBaseline_accountId_capturedAt_idx" ON "DailyRiskBaseline"("accountId", "capturedAt");
CREATE UNIQUE INDEX "DailyRiskBaseline_accountId_dayKey_key" ON "DailyRiskBaseline"("accountId", "dayKey");

-- AddForeignKey
ALTER TABLE "Challenge" ADD CONSTRAINT "Challenge_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Challenge" ADD CONSTRAINT "Challenge_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Account" ADD CONSTRAINT "Account_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ChallengeParticipant" ADD CONSTRAINT "ChallengeParticipant_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChallengeParticipant" ADD CONSTRAINT "ChallengeParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChallengeParticipant" ADD CONSTRAINT "ChallengeParticipant_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TradeEvent" ADD CONSTRAINT "TradeEvent_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "Trade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChallengeReplayCandle" ADD CONSTRAINT "ChallengeReplayCandle_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DailyRiskBaseline" ADD CONSTRAINT "DailyRiskBaseline_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Preserve data invariants that Prisma's schema language cannot express directly.
ALTER TABLE "ChallengeReplayCandle"
ADD CONSTRAINT "ChallengeReplayCandle_sequence_nonnegative_check"
CHECK ("sequence" >= 0);

ALTER TABLE "ChallengeReplayCandle"
ADD CONSTRAINT "ChallengeReplayCandle_ohlc_consistency_check"
CHECK (
  "high" >= "low"
  AND "high" >= "open"
  AND "high" >= "close"
  AND "low" <= "open"
  AND "low" <= "close"
);
