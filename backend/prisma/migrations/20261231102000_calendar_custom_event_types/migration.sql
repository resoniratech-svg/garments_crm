-- AlterEnum
ALTER TYPE "CalendarEventType" ADD VALUE IF NOT EXISTS 'OTHER';

-- AlterTable
ALTER TABLE "calendar_events" ADD COLUMN IF NOT EXISTS "custom_event_type" VARCHAR(80);

-- CreateTable
CREATE TABLE IF NOT EXISTS "calendar_event_types" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calendar_event_types_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "calendar_event_types_tenant_id_idx" ON "calendar_event_types"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "calendar_event_types_tenant_id_name_key" ON "calendar_event_types"("tenant_id", "name");

-- AddForeignKey
ALTER TABLE "calendar_event_types" ADD CONSTRAINT "calendar_event_types_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_event_types" ADD CONSTRAINT "calendar_event_types_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE SET NULL ON UPDATE CASCADE;
