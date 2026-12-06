-- Retires the Home daily insight: the card, its daily cron and lib are gone, so nothing
-- reads or writes these columns anymore. The stored values were one generated paragraph
-- per reader per day, so dropping them loses nothing worth keeping.
ALTER TABLE "User" DROP COLUMN "dailyInsight";
ALTER TABLE "User" DROP COLUMN "dailyInsightDate";
