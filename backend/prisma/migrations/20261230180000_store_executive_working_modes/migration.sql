-- CreateEnum
CREATE TYPE "SalesWorkingMode" AS ENUM ('FIELD', 'IN_HOUSE');

-- CreateEnum
CREATE TYPE "SalesChannel" AS ENUM ('FIELD', 'IN_HOUSE', 'UNATTRIBUTED');

-- AlterTable
ALTER TABLE "users"
ADD COLUMN "authorized_working_modes" "SalesWorkingMode"[] NOT NULL DEFAULT ARRAY[]::"SalesWorkingMode"[],
ADD COLUMN "default_working_mode" "SalesWorkingMode";

-- AlterTable
ALTER TABLE "quotations"
ADD COLUMN "sales_channel" "SalesChannel";

-- AlterTable
ALTER TABLE "sales_orders"
ADD COLUMN "sales_channel" "SalesChannel";

-- AlterTable
ALTER TABLE "store_sales"
ADD COLUMN "sales_channel" "SalesChannel" NOT NULL DEFAULT 'IN_HOUSE';

-- CreateTable
CREATE TABLE "user_store_assignments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_store_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_store_assignments_tenant_id_idx" ON "user_store_assignments"("tenant_id");

-- CreateIndex
CREATE INDEX "user_store_assignments_tenant_id_user_id_idx" ON "user_store_assignments"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "user_store_assignments_tenant_id_store_id_idx" ON "user_store_assignments"("tenant_id", "store_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_store_assignments_tenant_id_user_id_store_id_key" ON "user_store_assignments"("tenant_id", "user_id", "store_id");

-- AddForeignKey
ALTER TABLE "user_store_assignments" ADD CONSTRAINT "user_store_assignments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_store_assignments" ADD CONSTRAINT "user_store_assignments_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_store_assignments" ADD CONSTRAINT "user_store_assignments_tenant_id_store_id_fkey" FOREIGN KEY ("tenant_id", "store_id") REFERENCES "stores"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
