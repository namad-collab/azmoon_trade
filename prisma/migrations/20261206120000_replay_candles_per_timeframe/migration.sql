ALTER TABLE "ChallengeReplayCandle" ADD COLUMN "timeframe" TEXT;
UPDATE "ChallengeReplayCandle" AS candle SET "timeframe"=challenge."allowedTimeframes"[1]
FROM "Challenge" AS challenge WHERE challenge."id"=candle."challengeId";
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM "ChallengeReplayCandle" WHERE "timeframe" IS NULL OR btrim("timeframe")='') THEN
  RAISE EXCEPTION 'Cannot migrate replay candles: challenge has no configured first timeframe';
 END IF;
END $$;
ALTER TABLE "ChallengeReplayCandle" ALTER COLUMN "timeframe" SET NOT NULL;
DROP INDEX "ChallengeReplayCandle_challengeId_openedAt_key";
DROP INDEX "ChallengeReplayCandle_challengeId_openedAt_idx";
ALTER TABLE "ChallengeReplayCandle" DROP CONSTRAINT "ChallengeReplayCandle_pkey";
ALTER TABLE "ChallengeReplayCandle" ADD CONSTRAINT "ChallengeReplayCandle_pkey" PRIMARY KEY("challengeId","timeframe","sequence");
CREATE UNIQUE INDEX "ChallengeReplayCandle_challengeId_timeframe_openedAt_key" ON "ChallengeReplayCandle"("challengeId","timeframe","openedAt");
CREATE INDEX "ChallengeReplayCandle_challengeId_timeframe_openedAt_idx" ON "ChallengeReplayCandle"("challengeId","timeframe","openedAt");
