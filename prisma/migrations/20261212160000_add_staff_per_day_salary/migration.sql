-- AlterTable
ALTER TABLE "staff" ADD COLUMN "per_day_salary" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- Backfill existing staff per_day_salary from monthly_salary / 30
UPDATE "staff" SET "per_day_salary" = ROUND("monthly_salary" / 30, 2) WHERE "per_day_salary" = 0 AND "monthly_salary" > 0;
