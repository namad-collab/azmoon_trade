ALTER TABLE "Challenge"
ADD COLUMN "riskTimeZone" TEXT NOT NULL DEFAULT 'UTC';

CREATE TABLE "DailyRiskBaseline" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "dayKey" VARCHAR(10) NOT NULL,
    "baselineEquity" DECIMAL(18,2) NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DailyRiskBaseline_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DailyRiskBaseline_accountId_dayKey_key"
ON "DailyRiskBaseline"("accountId", "dayKey");

CREATE INDEX "DailyRiskBaseline_accountId_capturedAt_idx"
ON "DailyRiskBaseline"("accountId", "capturedAt");

ALTER TABLE "DailyRiskBaseline"
ADD CONSTRAINT "DailyRiskBaseline_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "Account"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
