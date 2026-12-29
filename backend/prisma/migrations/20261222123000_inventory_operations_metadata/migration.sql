-- AlterTable
ALTER TABLE "stock_adjustments" ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "reference_number" VARCHAR(100);

-- AlterTable
ALTER TABLE "stock_balances" ADD COLUMN     "reorder_level" DECIMAL(14,3);

-- AlterTable
ALTER TABLE "stock_counts" ADD COLUMN     "reason" VARCHAR(255),
ADD COLUMN     "reference_number" VARCHAR(100);

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "reference_number" VARCHAR(100);

-- AlterTable
ALTER TABLE "stock_transfers" ADD COLUMN     "carrier_ref" VARCHAR(120),
ADD COLUMN     "expected_arrival_date" DATE,
ADD COLUMN     "receipt_remarks" TEXT,
ADD COLUMN     "transfer_date" DATE;

