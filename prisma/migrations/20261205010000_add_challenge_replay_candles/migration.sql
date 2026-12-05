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

CREATE UNIQUE INDEX "ChallengeReplayCandle_challengeId_openedAt_key"
ON "ChallengeReplayCandle"("challengeId", "openedAt");

CREATE INDEX "ChallengeReplayCandle_challengeId_openedAt_idx"
ON "ChallengeReplayCandle"("challengeId", "openedAt");

ALTER TABLE "ChallengeReplayCandle"
ADD CONSTRAINT "ChallengeReplayCandle_challengeId_fkey"
FOREIGN KEY ("challengeId") REFERENCES "Challenge"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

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
