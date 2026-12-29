-- CreateEnum
CREATE TYPE "FieldVisitStopStatus" AS ENUM ('PENDING', 'IN_TRANSIT', 'ARRIVED', 'COMPLETED');

-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'SALES';

-- AlterTable
ALTER TABLE "calendar_events" ADD COLUMN     "linked_task_id" UUID;

-- AlterTable
ALTER TABLE "field_visits" ADD COLUMN     "start_location_name" VARCHAR(200);

-- AlterTable
ALTER TABLE "meetings" ADD COLUMN     "linked_task_id" UUID,
ADD COLUMN     "reminder_minutes" INTEGER;

-- AlterTable
ALTER TABLE "quotations" ADD COLUMN     "delivery_timeline" VARCHAR(120);

-- AlterTable
ALTER TABLE "sales_orders" ADD COLUMN     "approved_at" TIMESTAMPTZ(6),
ADD COLUMN     "approved_by_user_id" UUID;

-- CreateTable
CREATE TABLE "field_visit_stops" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "field_visit_id" UUID NOT NULL,
    "sequence_order" INTEGER NOT NULL,
    "location_name" VARCHAR(200) NOT NULL,
    "task_title" VARCHAR(200) NOT NULL,
    "customer_id" UUID,
    "departed_at" TIMESTAMPTZ(6),
    "departure_lat" DECIMAL(10,7),
    "departure_lng" DECIMAL(10,7),
    "arrived_at" TIMESTAMPTZ(6),
    "arrival_lat" DECIMAL(10,7),
    "arrival_lng" DECIMAL(10,7),
    "completed_at" TIMESTAMPTZ(6),
    "completion_lat" DECIMAL(10,7),
    "completion_lng" DECIMAL(10,7),
    "distance_km" DECIMAL(8,2),
    "travel_minutes" INTEGER,
    "on_site_minutes" INTEGER,
    "outcome" VARCHAR(150),
    "remarks" TEXT,
    "status" "FieldVisitStopStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "field_visit_stops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_visit_breaks" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "field_visit_id" UUID NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),
    "duration_minutes" INTEGER,
    "lat" DECIMAL(10,7),
    "lng" DECIMAL(10,7),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "field_visit_breaks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "field_visit_stops_tenant_id_idx" ON "field_visit_stops"("tenant_id");

-- CreateIndex
CREATE INDEX "field_visit_stops_tenant_id_field_visit_id_idx" ON "field_visit_stops"("tenant_id", "field_visit_id");

-- CreateIndex
CREATE INDEX "field_visit_stops_tenant_id_customer_id_idx" ON "field_visit_stops"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "field_visit_stops_tenant_id_id_key" ON "field_visit_stops"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "field_visit_stops_tenant_id_field_visit_id_sequence_order_key" ON "field_visit_stops"("tenant_id", "field_visit_id", "sequence_order");

-- CreateIndex
CREATE INDEX "field_visit_breaks_tenant_id_idx" ON "field_visit_breaks"("tenant_id");

-- CreateIndex
CREATE INDEX "field_visit_breaks_tenant_id_field_visit_id_idx" ON "field_visit_breaks"("tenant_id", "field_visit_id");

-- CreateIndex
CREATE UNIQUE INDEX "field_visit_breaks_tenant_id_id_key" ON "field_visit_breaks"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_tenant_id_linked_task_id_fkey" FOREIGN KEY ("tenant_id", "linked_task_id") REFERENCES "tasks"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_tenant_id_linked_task_id_fkey" FOREIGN KEY ("tenant_id", "linked_task_id") REFERENCES "tasks"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_tenant_id_approved_by_user_id_fkey" FOREIGN KEY ("tenant_id", "approved_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_stops" ADD CONSTRAINT "field_visit_stops_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_stops" ADD CONSTRAINT "field_visit_stops_tenant_id_field_visit_id_fkey" FOREIGN KEY ("tenant_id", "field_visit_id") REFERENCES "field_visits"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_stops" ADD CONSTRAINT "field_visit_stops_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_breaks" ADD CONSTRAINT "field_visit_breaks_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_breaks" ADD CONSTRAINT "field_visit_breaks_tenant_id_field_visit_id_fkey" FOREIGN KEY ("tenant_id", "field_visit_id") REFERENCES "field_visits"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CheckConstraints
ALTER TABLE "meetings" ADD CONSTRAINT "chk_meetings_reminder_minutes" CHECK ("reminder_minutes" IS NULL OR "reminder_minutes" >= 0);

ALTER TABLE "field_visit_stops" ADD CONSTRAINT "chk_field_visit_stops_sequence_order" CHECK ("sequence_order" >= 1);
ALTER TABLE "field_visit_stops" ADD CONSTRAINT "chk_field_visit_stops_metrics" CHECK (
  ("distance_km" IS NULL OR "distance_km" >= 0) AND
  ("travel_minutes" IS NULL OR "travel_minutes" >= 0) AND
  ("on_site_minutes" IS NULL OR "on_site_minutes" >= 0)
);
ALTER TABLE "field_visit_stops" ADD CONSTRAINT "chk_field_visit_stops_coords" CHECK (
  ("departure_lat" IS NULL OR ("departure_lat" >= -90 AND "departure_lat" <= 90)) AND
  ("departure_lng" IS NULL OR ("departure_lng" >= -180 AND "departure_lng" <= 180)) AND
  ("arrival_lat" IS NULL OR ("arrival_lat" >= -90 AND "arrival_lat" <= 90)) AND
  ("arrival_lng" IS NULL OR ("arrival_lng" >= -180 AND "arrival_lng" <= 180)) AND
  ("completion_lat" IS NULL OR ("completion_lat" >= -90 AND "completion_lat" <= 90)) AND
  ("completion_lng" IS NULL OR ("completion_lng" >= -180 AND "completion_lng" <= 180))
);

ALTER TABLE "field_visit_breaks" ADD CONSTRAINT "chk_field_visit_breaks_duration" CHECK ("duration_minutes" IS NULL OR "duration_minutes" >= 0);
ALTER TABLE "field_visit_breaks" ADD CONSTRAINT "chk_field_visit_breaks_coords" CHECK (
  ("lat" IS NULL OR ("lat" >= -90 AND "lat" <= 90)) AND
  ("lng" IS NULL OR ("lng" >= -180 AND "lng" <= 180))
);
