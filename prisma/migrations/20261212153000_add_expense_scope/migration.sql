-- CreateEnum
CREATE TYPE "ExpenseScope" AS ENUM ('DAILY', 'MONTHLY');

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN "scope" "ExpenseScope" NOT NULL DEFAULT 'DAILY';

-- CreateIndex
CREATE INDEX "expenses_restaurant_id_scope_expense_date_idx" ON "expenses"("restaurant_id", "scope", "expense_date");
