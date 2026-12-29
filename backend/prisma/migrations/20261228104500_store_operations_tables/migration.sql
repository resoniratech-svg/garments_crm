-- CreateEnum
CREATE TYPE "ReturnResolution" AS ENUM ('REFUND', 'STORE_CREDIT', 'EXCHANGE');

-- CreateEnum
CREATE TYPE "ReturnInspectionOutcome" AS ENUM ('ACCEPTED_FOR_RESTOCK', 'DAMAGED_NON_SELLABLE', 'REJECTED');

-- CreateEnum
CREATE TYPE "StoreCreditTxType" AS ENUM ('ISSUED', 'REDEEMED', 'ADJUSTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ClosingStatus" ADD VALUE 'SUBMITTED';
ALTER TYPE "ClosingStatus" ADD VALUE 'APPROVED';

-- AlterEnum
ALTER TYPE "StoreSaleStatus" ADD VALUE 'PARTIALLY_RETURNED';

-- AlterTable
ALTER TABLE "credit_notes" ADD COLUMN     "issued_at" TIMESTAMPTZ(6),
ADD COLUMN     "resolution" "ReturnResolution",
ADD COLUMN     "return_id" UUID,
ADD COLUMN     "store_sale_id" UUID,
ADD COLUMN     "walk_in_customer_name" VARCHAR(150),
ADD COLUMN     "walk_in_customer_phone" VARCHAR(10),
ALTER COLUMN "invoice_id" DROP NOT NULL,
ALTER COLUMN "customer_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "return_lines" ADD COLUMN     "refund_amount" DECIMAL(14,2),
ADD COLUMN     "store_sale_line_id" UUID,
ADD COLUMN     "unit_price" DECIMAL(14,4);

-- AlterTable
ALTER TABLE "returns" ADD COLUMN     "approved_at" TIMESTAMPTZ(6),
ADD COLUMN     "inspected_at" TIMESTAMPTZ(6),
ADD COLUMN     "inspected_by_user_id" UUID,
ADD COLUMN     "inspection_notes" TEXT,
ADD COLUMN     "inspection_outcome" "ReturnInspectionOutcome",
ADD COLUMN     "resolution" "ReturnResolution" NOT NULL DEFAULT 'STORE_CREDIT',
ADD COLUMN     "stock_restored" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "store_sale_id" UUID,
ADD COLUMN     "walk_in_customer_name" VARCHAR(150),
ADD COLUMN     "walk_in_customer_phone" VARCHAR(10),
ALTER COLUMN "customer_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "store_daily_closings" ADD COLUMN     "approved_at" TIMESTAMPTZ(6),
ADD COLUMN     "approved_by_user_id" UUID,
ADD COLUMN     "card_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "closing_number" VARCHAR(60),
ADD COLUMN     "gross_sales" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "other_non_cash_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "transactions_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "upi_total" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "store_sale_lines" ADD COLUMN     "discount_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "tax_pct" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "store_sales" ADD COLUMN     "cash_tendered" DECIMAL(14,2),
ADD COLUMN     "change_amount" DECIMAL(14,2),
ADD COLUMN     "order_discount_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "payment_method" "PaymentMethod",
ADD COLUMN     "store_credit_applied" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "walk_in_customer_name" VARCHAR(150),
ADD COLUMN     "walk_in_customer_phone" VARCHAR(10),
ADD COLUMN     "warehouse_id" UUID;

-- CreateTable
CREATE TABLE "return_exchanges" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "replacement_product_variant_id" UUID NOT NULL,
    "warehouse_id" UUID,
    "store_id" UUID,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,4) NOT NULL,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(14,2) NOT NULL,
    "issued_by_user_id" UUID,
    "issued_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "return_exchanges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_sale_payments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "store_sale_id" UUID NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "cash_tendered" DECIMAL(14,2),
    "change_amount" DECIMAL(14,2),
    "reference_number" VARCHAR(150),
    "received_by_user_id" UUID NOT NULL,
    "paid_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_sale_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_store_credits" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_store_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_credit_transactions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "transaction_type" "StoreCreditTxType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "balance_after" DECIMAL(14,2) NOT NULL,
    "return_id" UUID,
    "credit_note_id" UUID,
    "store_sale_id" UUID,
    "remarks" TEXT,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_credit_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "return_exchanges_tenant_id_idx" ON "return_exchanges"("tenant_id");

-- CreateIndex
CREATE INDEX "return_exchanges_tenant_id_return_id_idx" ON "return_exchanges"("tenant_id", "return_id");

-- CreateIndex
CREATE UNIQUE INDEX "return_exchanges_tenant_id_id_key" ON "return_exchanges"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "store_sale_payments_tenant_id_idx" ON "store_sale_payments"("tenant_id");

-- CreateIndex
CREATE INDEX "store_sale_payments_tenant_id_store_sale_id_idx" ON "store_sale_payments"("tenant_id", "store_sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "store_sale_payments_tenant_id_id_key" ON "store_sale_payments"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "customer_store_credits_tenant_id_idx" ON "customer_store_credits"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_store_credits_tenant_id_id_key" ON "customer_store_credits"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_store_credits_tenant_id_customer_id_key" ON "customer_store_credits"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "store_credit_transactions_tenant_id_idx" ON "store_credit_transactions"("tenant_id");

-- CreateIndex
CREATE INDEX "store_credit_transactions_tenant_id_customer_id_created_at_idx" ON "store_credit_transactions"("tenant_id", "customer_id", "created_at");

-- CreateIndex
CREATE INDEX "store_credit_transactions_tenant_id_wallet_id_idx" ON "store_credit_transactions"("tenant_id", "wallet_id");

-- CreateIndex
CREATE UNIQUE INDEX "store_credit_transactions_tenant_id_id_key" ON "store_credit_transactions"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "credit_notes_tenant_id_return_id_idx" ON "credit_notes"("tenant_id", "return_id");

-- CreateIndex
CREATE INDEX "credit_notes_tenant_id_store_sale_id_idx" ON "credit_notes"("tenant_id", "store_sale_id");

-- CreateIndex
CREATE INDEX "returns_tenant_id_store_sale_id_idx" ON "returns"("tenant_id", "store_sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "store_daily_closings_tenant_id_id_key" ON "store_daily_closings"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "store_daily_closings_tenant_id_closing_number_key" ON "store_daily_closings"("tenant_id", "closing_number");

-- CreateIndex
CREATE UNIQUE INDEX "store_sale_lines_tenant_id_id_key" ON "store_sale_lines"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_tenant_id_return_id_fkey" FOREIGN KEY ("tenant_id", "return_id") REFERENCES "returns"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_tenant_id_store_sale_id_fkey" FOREIGN KEY ("tenant_id", "store_sale_id") REFERENCES "store_sales"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "returns" ADD CONSTRAINT "returns_tenant_id_store_sale_id_fkey" FOREIGN KEY ("tenant_id", "store_sale_id") REFERENCES "store_sales"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "returns" ADD CONSTRAINT "returns_tenant_id_inspected_by_user_id_fkey" FOREIGN KEY ("tenant_id", "inspected_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_lines" ADD CONSTRAINT "return_lines_tenant_id_store_sale_line_id_fkey" FOREIGN KEY ("tenant_id", "store_sale_line_id") REFERENCES "store_sale_lines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_exchanges" ADD CONSTRAINT "return_exchanges_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_exchanges" ADD CONSTRAINT "return_exchanges_tenant_id_return_id_fkey" FOREIGN KEY ("tenant_id", "return_id") REFERENCES "returns"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_exchanges" ADD CONSTRAINT "return_exchanges_tenant_id_replacement_product_variant_id_fkey" FOREIGN KEY ("tenant_id", "replacement_product_variant_id") REFERENCES "product_variants"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_exchanges" ADD CONSTRAINT "return_exchanges_tenant_id_warehouse_id_fkey" FOREIGN KEY ("tenant_id", "warehouse_id") REFERENCES "warehouses"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_exchanges" ADD CONSTRAINT "return_exchanges_tenant_id_store_id_fkey" FOREIGN KEY ("tenant_id", "store_id") REFERENCES "stores"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_exchanges" ADD CONSTRAINT "return_exchanges_tenant_id_issued_by_user_id_fkey" FOREIGN KEY ("tenant_id", "issued_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sales_tenant_id_warehouse_id_fkey" FOREIGN KEY ("tenant_id", "warehouse_id") REFERENCES "warehouses"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_sale_payments" ADD CONSTRAINT "store_sale_payments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_sale_payments" ADD CONSTRAINT "store_sale_payments_tenant_id_store_sale_id_fkey" FOREIGN KEY ("tenant_id", "store_sale_id") REFERENCES "store_sales"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_sale_payments" ADD CONSTRAINT "store_sale_payments_tenant_id_received_by_user_id_fkey" FOREIGN KEY ("tenant_id", "received_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_daily_closings" ADD CONSTRAINT "store_daily_closings_tenant_id_approved_by_user_id_fkey" FOREIGN KEY ("tenant_id", "approved_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_store_credits" ADD CONSTRAINT "customer_store_credits_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_store_credits" ADD CONSTRAINT "customer_store_credits_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_credit_transactions" ADD CONSTRAINT "store_credit_transactions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_credit_transactions" ADD CONSTRAINT "store_credit_transactions_tenant_id_wallet_id_fkey" FOREIGN KEY ("tenant_id", "wallet_id") REFERENCES "customer_store_credits"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_credit_transactions" ADD CONSTRAINT "store_credit_transactions_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_credit_transactions" ADD CONSTRAINT "store_credit_transactions_tenant_id_return_id_fkey" FOREIGN KEY ("tenant_id", "return_id") REFERENCES "returns"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_credit_transactions" ADD CONSTRAINT "store_credit_transactions_tenant_id_credit_note_id_fkey" FOREIGN KEY ("tenant_id", "credit_note_id") REFERENCES "credit_notes"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_credit_transactions" ADD CONSTRAINT "store_credit_transactions_tenant_id_store_sale_id_fkey" FOREIGN KEY ("tenant_id", "store_sale_id") REFERENCES "store_sales"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_credit_transactions" ADD CONSTRAINT "store_credit_transactions_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CheckConstraints
ALTER TABLE "store_sales" ADD CONSTRAINT "chk_store_sales_walkin_phone" CHECK ("walk_in_customer_phone" IS NULL OR "walk_in_customer_phone" ~ '^[0-9]{10}$');
ALTER TABLE "store_sales" ADD CONSTRAINT "chk_store_sales_amounts" CHECK (
  "order_discount_pct" >= 0 AND "order_discount_pct" <= 100 AND
  "store_credit_applied" >= 0 AND
  ("cash_tendered" IS NULL OR "cash_tendered" >= 0) AND
  ("change_amount" IS NULL OR "change_amount" >= 0)
);

ALTER TABLE "store_sale_lines" ADD CONSTRAINT "chk_store_sale_lines_pct" CHECK (
  "discount_pct" >= 0 AND "discount_pct" <= 100 AND
  "tax_pct" >= 0 AND "tax_pct" <= 100
);

ALTER TABLE "store_sale_payments" ADD CONSTRAINT "chk_store_sale_payments_amounts" CHECK (
  "amount" >= 0 AND
  ("cash_tendered" IS NULL OR "cash_tendered" >= 0) AND
  ("change_amount" IS NULL OR "change_amount" >= 0)
);

ALTER TABLE "returns" ADD CONSTRAINT "chk_returns_walkin_phone" CHECK ("walk_in_customer_phone" IS NULL OR "walk_in_customer_phone" ~ '^[0-9]{10}$');
ALTER TABLE "return_lines" ADD CONSTRAINT "chk_return_lines_amounts" CHECK (
  ("unit_price" IS NULL OR "unit_price" >= 0) AND
  ("refund_amount" IS NULL OR "refund_amount" >= 0)
);

ALTER TABLE "return_exchanges" ADD CONSTRAINT "chk_return_exchanges_amounts" CHECK (
  "quantity" > 0 AND "unit_price" >= 0 AND "tax_amount" >= 0 AND "line_total" >= 0
);

ALTER TABLE "credit_notes" ADD CONSTRAINT "chk_credit_notes_walkin_phone" CHECK ("walk_in_customer_phone" IS NULL OR "walk_in_customer_phone" ~ '^[0-9]{10}$');

ALTER TABLE "store_daily_closings" ADD CONSTRAINT "chk_store_daily_closings_metrics" CHECK (
  "transactions_count" >= 0 AND
  "card_total" >= 0 AND
  "upi_total" >= 0 AND
  "other_non_cash_total" >= 0 AND
  "gross_sales" >= 0
);

ALTER TABLE "customer_store_credits" ADD CONSTRAINT "chk_customer_store_credits_balance" CHECK ("balance" >= 0);
ALTER TABLE "store_credit_transactions" ADD CONSTRAINT "chk_store_credit_tx_amounts" CHECK ("amount" > 0 AND "balance_after" >= 0);
