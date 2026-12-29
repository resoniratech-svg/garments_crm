-- CreateEnum
CREATE TYPE "SubscriptionChangeStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "tenant_audit_logs" ADD COLUMN     "change_summary" TEXT,
ADD COLUMN     "outcome" VARCHAR(30) NOT NULL DEFAULT 'Success',
ADD COLUMN     "record_ref" VARCHAR(100);

-- AlterTable
ALTER TABLE "tenant_subscriptions" ADD COLUMN     "storage_used_gb" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "admin_delegation_ceilings" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "admin_user_id" UUID NOT NULL,
    "configured_by_user_id" UUID NOT NULL,
    "max_scope" "DataScopeType" NOT NULL DEFAULT 'BRANCH',
    "max_modules" JSONB NOT NULL,
    "manageable_role_codes" TEXT[],
    "allowed_branch_ids" UUID[],
    "delegatable_sensitive_fields" JSONB NOT NULL,
    "delegatable_capabilities" JSONB NOT NULL,
    "note" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "admin_delegation_ceilings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_settings" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "working_hours" VARCHAR(80) NOT NULL DEFAULT '09:30 - 18:30',
    "invoice_footer_note" TEXT,
    "transfer_requires_approval" BOOLEAN NOT NULL DEFAULT true,
    "session_timeout_minutes" INTEGER NOT NULL DEFAULT 60,
    "require_mfa_for_admins" BOOLEAN NOT NULL DEFAULT false,
    "attendance_consent_notice" BOOLEAN NOT NULL DEFAULT true,
    "updated_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenant_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_change_requests" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requested_by_user_id" UUID NOT NULL,
    "current_plan_name" VARCHAR(60) NOT NULL,
    "requested_plan_name" VARCHAR(60) NOT NULL,
    "notes" TEXT,
    "status" "SubscriptionChangeStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by_platform_admin_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "review_note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscription_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_delegation_ceilings_tenant_id_idx" ON "admin_delegation_ceilings"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_delegation_ceilings_tenant_id_id_key" ON "admin_delegation_ceilings"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_delegation_ceilings_tenant_id_admin_user_id_key" ON "admin_delegation_ceilings"("tenant_id", "admin_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_settings_tenant_id_key" ON "tenant_settings"("tenant_id");

-- CreateIndex
CREATE INDEX "subscription_change_requests_tenant_id_status_created_at_idx" ON "subscription_change_requests"("tenant_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "tenant_audit_logs_tenant_id_outcome_idx" ON "tenant_audit_logs"("tenant_id", "outcome");

-- AddForeignKey
ALTER TABLE "admin_delegation_ceilings" ADD CONSTRAINT "admin_delegation_ceilings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_delegation_ceilings" ADD CONSTRAINT "admin_delegation_ceilings_tenant_id_admin_user_id_fkey" FOREIGN KEY ("tenant_id", "admin_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_delegation_ceilings" ADD CONSTRAINT "admin_delegation_ceilings_tenant_id_configured_by_user_id_fkey" FOREIGN KEY ("tenant_id", "configured_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_tenant_id_updated_by_user_id_fkey" FOREIGN KEY ("tenant_id", "updated_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "subscription_change_requests" ADD CONSTRAINT "subscription_change_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_change_requests" ADD CONSTRAINT "subscription_change_requests_tenant_id_requested_by_user_i_fkey" FOREIGN KEY ("tenant_id", "requested_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_change_requests" ADD CONSTRAINT "subscription_change_requests_reviewed_by_platform_admin_id_fkey" FOREIGN KEY ("reviewed_by_platform_admin_id") REFERENCES "platform_admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Check Constraints
ALTER TABLE "tenant_settings"
  ADD CONSTRAINT "chk_tenant_settings_session_timeout" CHECK ("session_timeout_minutes" >= 5 AND "session_timeout_minutes" <= 1440);

ALTER TABLE "tenant_subscriptions"
  ADD CONSTRAINT "chk_tenant_subscriptions_storage_used" CHECK ("storage_used_gb" >= 0);
