-- CreateEnum
CREATE TYPE "TeamStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "LabelAction" AS ENUM ('GENERATED', 'PNG', 'SVG', 'PDF_SHEET', 'PRINT', 'REGENERATED');

-- CreateEnum
CREATE TYPE "DispatchMode" AS ENUM ('OWN_FLEET', 'COURIER_PARCEL', 'TRANSPORT_LORRY', 'OTHER');

-- AlterTable
ALTER TABLE "dispatches" ADD COLUMN     "custom_dispatch_mode" VARCHAR(100),
ADD COLUMN     "dispatch_mode" "DispatchMode",
ADD COLUMN     "driver_name" VARCHAR(120),
ADD COLUMN     "driver_phone" VARCHAR(10);

-- AlterTable
ALTER TABLE "sales_orders" ADD COLUMN     "delivery_address" TEXT;

-- AlterTable
ALTER TABLE "stock_transfers" ADD COLUMN     "carrier_name" VARCHAR(120),
ADD COLUMN     "custom_dispatch_mode" VARCHAR(100),
ADD COLUMN     "dispatch_mode" "DispatchMode",
ADD COLUMN     "dispatched_by_user_id" UUID,
ADD COLUMN     "driver_name" VARCHAR(120),
ADD COLUMN     "driver_phone" VARCHAR(10),
ADD COLUMN     "received_by_user_id" UUID;

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "team_id" UUID;

-- CreateTable
CREATE TABLE "platform_plans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "seat_limit" INTEGER NOT NULL,
    "storage_limit_gb" INTEGER NOT NULL,
    "monthly_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "annual_fee" DECIMAL(12,2),
    "monthly_fee_label" VARCHAR(80),
    "highlights" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "includes_multi_branch" BOOLEAN NOT NULL DEFAULT true,
    "includes_advanced_analytics" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by_platform_admin_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "platform_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "lead_id" UUID,
    "branch_id" UUID,
    "created_by_user_id" UUID NOT NULL,
    "status" "TeamStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_members" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "label_print_logs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "product_id" UUID,
    "product_variant_id" UUID NOT NULL,
    "sku" VARCHAR(100) NOT NULL,
    "product_name" VARCHAR(200) NOT NULL,
    "action" "LabelAction" NOT NULL,
    "template" VARCHAR(40) NOT NULL DEFAULT 'standard',
    "copies" INTEGER NOT NULL DEFAULT 1,
    "performed_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "label_print_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_plans_code_key" ON "platform_plans"("code");

-- CreateIndex
CREATE INDEX "platform_plans_is_active_idx" ON "platform_plans"("is_active");

-- CreateIndex
CREATE INDEX "teams_tenant_id_idx" ON "teams"("tenant_id");

-- CreateIndex
CREATE INDEX "teams_tenant_id_branch_id_idx" ON "teams"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "teams_tenant_id_status_idx" ON "teams"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "teams_tenant_id_id_key" ON "teams"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "teams_tenant_id_name_key" ON "teams"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "team_members_tenant_id_idx" ON "team_members"("tenant_id");

-- CreateIndex
CREATE INDEX "team_members_tenant_id_user_id_idx" ON "team_members"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "team_members_tenant_id_team_id_user_id_key" ON "team_members"("tenant_id", "team_id", "user_id");

-- CreateIndex
CREATE INDEX "label_print_logs_tenant_id_idx" ON "label_print_logs"("tenant_id");

-- CreateIndex
CREATE INDEX "label_print_logs_tenant_id_product_variant_id_created_at_idx" ON "label_print_logs"("tenant_id", "product_variant_id", "created_at");

-- CreateIndex
CREATE INDEX "label_print_logs_tenant_id_sku_created_at_idx" ON "label_print_logs"("tenant_id", "sku", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "label_print_logs_tenant_id_id_key" ON "label_print_logs"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "platform_plans" ADD CONSTRAINT "platform_plans_updated_by_platform_admin_id_fkey" FOREIGN KEY ("updated_by_platform_admin_id") REFERENCES "platform_admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_tenant_id_lead_id_fkey" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_tenant_id_team_id_fkey" FOREIGN KEY ("tenant_id", "team_id") REFERENCES "teams"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_print_logs" ADD CONSTRAINT "label_print_logs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_print_logs" ADD CONSTRAINT "label_print_logs_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_print_logs" ADD CONSTRAINT "label_print_logs_tenant_id_product_variant_id_fkey" FOREIGN KEY ("tenant_id", "product_variant_id") REFERENCES "product_variants"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_print_logs" ADD CONSTRAINT "label_print_logs_tenant_id_performed_by_user_id_fkey" FOREIGN KEY ("tenant_id", "performed_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_tenant_id_dispatched_by_user_id_fkey" FOREIGN KEY ("tenant_id", "dispatched_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_tenant_id_received_by_user_id_fkey" FOREIGN KEY ("tenant_id", "received_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_tenant_id_team_id_fkey" FOREIGN KEY ("tenant_id", "team_id") REFERENCES "teams"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CheckConstraints
ALTER TABLE "platform_plans" ADD CONSTRAINT "chk_platform_plans_limits" CHECK (
  "seat_limit" >= 1 AND "storage_limit_gb" >= 1 AND "monthly_fee" >= 0 AND
  ("annual_fee" IS NULL OR "annual_fee" >= 0)
);
ALTER TABLE "label_print_logs" ADD CONSTRAINT "chk_label_print_logs_copies" CHECK ("copies" >= 1);
ALTER TABLE "stock_transfers" ADD CONSTRAINT "chk_stock_transfers_driver_phone" CHECK ("driver_phone" IS NULL OR "driver_phone" ~ '^[0-9]{10}$');
ALTER TABLE "dispatches" ADD CONSTRAINT "chk_dispatches_driver_phone" CHECK ("driver_phone" IS NULL OR "driver_phone" ~ '^[0-9]{10}$');
