-- AlterTable
ALTER TABLE "branches" ADD COLUMN     "address_line" TEXT,
ADD COLUMN     "branch_type" VARCHAR(80) NOT NULL DEFAULT 'Regional Branch',
ADD COLUMN     "city" VARCHAR(100),
ADD COLUMN     "manager_id" UUID,
ADD COLUMN     "postal_code" VARCHAR(20),
ADD COLUMN     "state" VARCHAR(100),
ADD COLUMN     "tax_registration_number" VARCHAR(100);

-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "address_line" TEXT,
ADD COLUMN     "city" VARCHAR(100),
ADD COLUMN     "email" VARCHAR(255),
ADD COLUMN     "manager_id" UUID,
ADD COLUMN     "postal_code" VARCHAR(20),
ADD COLUMN     "state" VARCHAR(100),
ADD COLUMN     "store_type" VARCHAR(80) NOT NULL DEFAULT 'Retail Outlet',
ADD COLUMN     "working_hours" VARCHAR(100);

-- AlterTable
ALTER TABLE "warehouses" ADD COLUMN     "address_line" TEXT,
ADD COLUMN     "city" VARCHAR(100),
ADD COLUMN     "email" VARCHAR(255),
ADD COLUMN     "phone" VARCHAR(10),
ADD COLUMN     "postal_code" VARCHAR(20),
ADD COLUMN     "state" VARCHAR(100),
ADD COLUMN     "supervisor_id" UUID,
ADD COLUMN     "utilization_pct" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "zones_count" INTEGER NOT NULL DEFAULT 1,
DROP COLUMN "warehouse_type",
ADD COLUMN     "warehouse_type" VARCHAR(80) NOT NULL DEFAULT 'Regional Depot';

-- DropEnum
DROP TYPE "WarehouseType";

-- CreateIndex
CREATE INDEX "branches_tenant_id_manager_id_idx" ON "branches"("tenant_id", "manager_id");

-- CreateIndex
CREATE INDEX "stores_tenant_id_manager_id_idx" ON "stores"("tenant_id", "manager_id");

-- CreateIndex
CREATE INDEX "warehouses_tenant_id_supervisor_id_idx" ON "warehouses"("tenant_id", "supervisor_id");

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_tenant_id_manager_id_fkey" FOREIGN KEY ("tenant_id", "manager_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stores" ADD CONSTRAINT "stores_tenant_id_manager_id_fkey" FOREIGN KEY ("tenant_id", "manager_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_tenant_id_supervisor_id_fkey" FOREIGN KEY ("tenant_id", "supervisor_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Warehouse CHECK constraints (10-digit phone, zones 1..200, utilization 0..100)
ALTER TABLE "warehouses"
  ADD CONSTRAINT "chk_warehouses_phone_10_digits"
  CHECK ("phone" IS NULL OR "phone" ~ '^[0-9]{10}$');

ALTER TABLE "warehouses"
  ADD CONSTRAINT "chk_warehouses_zones_range"
  CHECK ("zones_count" >= 1 AND "zones_count" <= 200);

ALTER TABLE "warehouses"
  ADD CONSTRAINT "chk_warehouses_utilization_range"
  CHECK ("utilization_pct" >= 0 AND "utilization_pct" <= 100);
