-- CreateEnum
CREATE TYPE "TargetAssignmentScopeType" AS ENUM ('EMPLOYEE', 'DIRECT_REPORTS', 'STORE');

-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('TASK', 'APPROVAL', 'INVENTORY', 'SYSTEM');

-- AlterEnum
ALTER TYPE "LeadSource" ADD VALUE 'OTHER';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LeaveDayMode" ADD VALUE 'FIRST_HALF';
ALTER TYPE "LeaveDayMode" ADD VALUE 'SECOND_HALF';

-- AlterEnum
ALTER TYPE "SalesOrderStatus" ADD VALUE 'PENDING_APPROVAL';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TargetStatus" ADD VALUE 'PENDING_APPROVAL';
ALTER TYPE "TargetStatus" ADD VALUE 'REJECTED';

-- AlterTable
ALTER TABLE "call_logs" ADD COLUMN     "linked_task_id" UUID;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "latitude" DECIMAL(10,7),
ADD COLUMN     "longitude" DECIMAL(10,7),
ADD COLUMN     "map_zone" JSONB;

-- AlterTable
ALTER TABLE "dispatches" ADD COLUMN     "carrier" VARCHAR(120),
ADD COLUMN     "is_partial" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "field_visits" ADD COLUMN     "actual_distance_km" DECIMAL(8,2),
ADD COLUMN     "actual_task_minutes" INTEGER,
ADD COLUMN     "actual_travel_minutes" INTEGER,
ADD COLUMN     "delay_minutes" INTEGER,
ADD COLUMN     "expected_distance_km" DECIMAL(8,2),
ADD COLUMN     "expected_task_minutes" INTEGER,
ADD COLUMN     "expected_travel_minutes" INTEGER,
ADD COLUMN     "linked_task_id" UUID,
ADD COLUMN     "map_zone" JSONB,
ADD COLUMN     "sequence_order" INTEGER;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "custom_lead_source" VARCHAR(100);

-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "handover_note" TEXT;

-- AlterTable
ALTER TABLE "quotations" ADD COLUMN     "warehouse_id" UUID;

-- AlterTable
ALTER TABLE "sales_orders" ADD COLUMN     "payment_terms" VARCHAR(150),
ADD COLUMN     "warehouse_id" UUID;

-- AlterTable
ALTER TABLE "sales_targets" ADD COLUMN     "approval_note" TEXT,
ADD COLUMN     "approved_at" TIMESTAMPTZ(6),
ADD COLUMN     "approved_by_user_id" UUID,
ADD COLUMN     "period_label" VARCHAR(30);

-- AlterTable
ALTER TABLE "target_assignments" ADD COLUMN     "assignment_scope_type" "TargetAssignmentScopeType" NOT NULL DEFAULT 'EMPLOYEE',
ADD COLUMN     "manager_id" UUID;

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "expected_minutes" INTEGER;

-- CreateTable
CREATE TABLE "sales_target_settings" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "basis" "MeasurementBasis" NOT NULL DEFAULT 'CONFIRMED_ORDER',
    "include_quotations" BOOLEAN NOT NULL DEFAULT false,
    "quote_approval_discount_threshold" DECIMAL(5,2) NOT NULL DEFAULT 5.00,
    "default_avg_travel_speed_kmh" DECIMAL(6,2) NOT NULL DEFAULT 30.00,
    "default_visit_task_minutes" INTEGER NOT NULL DEFAULT 10,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sales_target_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_target_revisions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sales_target_id" UUID NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "previous_status" "TargetStatus",
    "new_status" "TargetStatus",
    "previous_amount" DECIMAL(14,2),
    "new_amount" DECIMAL(14,2),
    "previous_owner_id" UUID,
    "new_owner_id" UUID,
    "effective_from" DATE,
    "effective_to" DATE,
    "reason" TEXT,
    "changed_by_user_id" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_target_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_balances" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "casual_total" DECIMAL(5,1) NOT NULL DEFAULT 12.0,
    "sick_total" DECIMAL(5,1) NOT NULL DEFAULT 8.0,
    "earned_total" DECIMAL(5,1) NOT NULL DEFAULT 15.0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "message" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL DEFAULT 'SYSTEM',
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(6),
    "target_route" VARCHAR(200),
    "required_module" VARCHAR(60),
    "related_entity_type" VARCHAR(60),
    "related_entity_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "task_assignments" BOOLEAN NOT NULL DEFAULT true,
    "overdue_alerts" BOOLEAN NOT NULL DEFAULT true,
    "meeting_reminders" BOOLEAN NOT NULL DEFAULT true,
    "approvals" BOOLEAN NOT NULL DEFAULT true,
    "low_stock" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_target_settings_tenant_id_key" ON "sales_target_settings"("tenant_id");

-- CreateIndex
CREATE INDEX "sales_target_revisions_tenant_id_idx" ON "sales_target_revisions"("tenant_id");

-- CreateIndex
CREATE INDEX "sales_target_revisions_tenant_id_sales_target_id_changed_at_idx" ON "sales_target_revisions"("tenant_id", "sales_target_id", "changed_at");

-- CreateIndex
CREATE INDEX "leave_balances_tenant_id_idx" ON "leave_balances"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_balances_tenant_id_employee_id_year_key" ON "leave_balances"("tenant_id", "employee_id", "year");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_idx" ON "notifications"("tenant_id");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_user_id_is_read_created_at_idx" ON "notifications"("tenant_id", "user_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_category_idx" ON "notifications"("tenant_id", "category");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_tenant_id_id_key" ON "notifications"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "notification_preferences_tenant_id_idx" ON "notification_preferences"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_tenant_id_user_id_key" ON "notification_preferences"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "target_assignments_tenant_id_manager_id_idx" ON "target_assignments"("tenant_id", "manager_id");

-- AddForeignKey
ALTER TABLE "sales_targets" ADD CONSTRAINT "sales_targets_tenant_id_approved_by_user_id_fkey" FOREIGN KEY ("tenant_id", "approved_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_target_settings" ADD CONSTRAINT "sales_target_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_target_revisions" ADD CONSTRAINT "sales_target_revisions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_target_revisions" ADD CONSTRAINT "sales_target_revisions_tenant_id_sales_target_id_fkey" FOREIGN KEY ("tenant_id", "sales_target_id") REFERENCES "sales_targets"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_target_revisions" ADD CONSTRAINT "sales_target_revisions_tenant_id_changed_by_user_id_fkey" FOREIGN KEY ("tenant_id", "changed_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "target_assignments" ADD CONSTRAINT "target_assignments_tenant_id_manager_id_fkey" FOREIGN KEY ("tenant_id", "manager_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_tenant_id_warehouse_id_fkey" FOREIGN KEY ("tenant_id", "warehouse_id") REFERENCES "warehouses"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_tenant_id_warehouse_id_fkey" FOREIGN KEY ("tenant_id", "warehouse_id") REFERENCES "warehouses"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_tenant_id_linked_task_id_fkey" FOREIGN KEY ("tenant_id", "linked_task_id") REFERENCES "tasks"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_tenant_id_linked_task_id_fkey" FOREIGN KEY ("tenant_id", "linked_task_id") REFERENCES "tasks"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balances" ADD CONSTRAINT "leave_balances_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balances" ADD CONSTRAINT "leave_balances_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Check Constraints
ALTER TABLE "customers"
  ADD CONSTRAINT "chk_customers_latitude" CHECK ("latitude" IS NULL OR ("latitude" >= -90 AND "latitude" <= 90)),
  ADD CONSTRAINT "chk_customers_longitude" CHECK ("longitude" IS NULL OR ("longitude" >= -180 AND "longitude" <= 180));

ALTER TABLE "field_visits"
  ADD CONSTRAINT "chk_field_visits_sequence_order" CHECK ("sequence_order" IS NULL OR "sequence_order" >= 1),
  ADD CONSTRAINT "chk_field_visits_distances_non_neg" CHECK (
    ("expected_distance_km" IS NULL OR "expected_distance_km" >= 0) AND
    ("actual_distance_km" IS NULL OR "actual_distance_km" >= 0)
  ),
  ADD CONSTRAINT "chk_field_visits_durations_non_neg" CHECK (
    ("expected_travel_minutes" IS NULL OR "expected_travel_minutes" >= 0) AND
    ("expected_task_minutes" IS NULL OR "expected_task_minutes" >= 0) AND
    ("actual_travel_minutes" IS NULL OR "actual_travel_minutes" >= 0) AND
    ("actual_task_minutes" IS NULL OR "actual_task_minutes" >= 0)
  );

ALTER TABLE "tasks"
  ADD CONSTRAINT "chk_tasks_expected_minutes" CHECK ("expected_minutes" IS NULL OR "expected_minutes" >= 0);

ALTER TABLE "sales_target_settings"
  ADD CONSTRAINT "chk_sales_target_settings_positive" CHECK (
    "quote_approval_discount_threshold" >= 0 AND
    "quote_approval_discount_threshold" <= 100 AND
    "default_avg_travel_speed_kmh" > 0 AND
    "default_visit_task_minutes" >= 0
  );

ALTER TABLE "leave_balances"
  ADD CONSTRAINT "chk_leave_balances_non_neg" CHECK (
    "casual_total" >= 0 AND "sick_total" >= 0 AND "earned_total" >= 0
  );
