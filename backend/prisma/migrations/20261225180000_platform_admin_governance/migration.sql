-- CreateEnum
CREATE TYPE "PlatformAdminRole" AS ENUM ('PLATFORM_SUPER_ADMIN', 'PLATFORM_OPERATIONS', 'BILLING_OPERATOR');

-- CreateEnum
CREATE TYPE "SupportAccessStatus" AS ENUM ('PENDING_APPROVAL', 'ACTIVE', 'EXPIRED', 'REVOKED', 'REJECTED');

-- AlterTable
ALTER TABLE "platform_admins" ADD COLUMN     "role" "PlatformAdminRole" NOT NULL DEFAULT 'PLATFORM_SUPER_ADMIN';

-- AlterTable
ALTER TABLE "platform_audit_logs" ADD COLUMN     "category" VARCHAR(60),
ADD COLUMN     "outcome" VARCHAR(30) NOT NULL DEFAULT 'Success',
ADD COLUMN     "target_tenant_id" UUID;

-- CreateTable
CREATE TABLE "support_access_requests" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requested_by_platform_admin_id" UUID NOT NULL,
    "approver_name" VARCHAR(150) NOT NULL DEFAULT 'Tenant Company Super Admin',
    "approved_by_user_id" UUID,
    "reason" TEXT NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "status" "SupportAccessStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "granted_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "support_access_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_settings" (
    "id" UUID NOT NULL,
    "singleton_key" VARCHAR(30) NOT NULL DEFAULT 'DEFAULT',
    "default_trial_days" INTEGER NOT NULL DEFAULT 14,
    "max_support_minutes" INTEGER NOT NULL DEFAULT 60,
    "default_region" VARCHAR(80) NOT NULL DEFAULT 'ap-south-1',
    "enforce_mfa" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_platform_admin_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "support_access_requests_tenant_id_status_idx" ON "support_access_requests"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "support_access_requests_requested_by_platform_admin_id_crea_idx" ON "support_access_requests"("requested_by_platform_admin_id", "created_at");

-- CreateIndex
CREATE INDEX "support_access_requests_status_expires_at_idx" ON "support_access_requests"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_settings_singleton_key_key" ON "platform_settings"("singleton_key");

-- CreateIndex
CREATE INDEX "platform_admins_role_idx" ON "platform_admins"("role");

-- CreateIndex
CREATE INDEX "platform_audit_logs_target_tenant_id_idx" ON "platform_audit_logs"("target_tenant_id");

-- CreateIndex
CREATE INDEX "platform_audit_logs_category_idx" ON "platform_audit_logs"("category");

-- AddForeignKey
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_target_tenant_id_fkey" FOREIGN KEY ("target_tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_access_requests" ADD CONSTRAINT "support_access_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_access_requests" ADD CONSTRAINT "support_access_requests_requested_by_platform_admin_id_fkey" FOREIGN KEY ("requested_by_platform_admin_id") REFERENCES "platform_admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_access_requests" ADD CONSTRAINT "support_access_requests_tenant_id_approved_by_user_id_fkey" FOREIGN KEY ("tenant_id", "approved_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updated_by_platform_admin_id_fkey" FOREIGN KEY ("updated_by_platform_admin_id") REFERENCES "platform_admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Check Constraints
ALTER TABLE "support_access_requests"
  ADD CONSTRAINT "chk_support_access_duration" CHECK ("duration_minutes" >= 15 AND "duration_minutes" <= 480);

ALTER TABLE "platform_settings"
  ADD CONSTRAINT "chk_platform_settings_bounds" CHECK (
    "default_trial_days" >= 1 AND "default_trial_days" <= 365 AND
    "max_support_minutes" >= 15 AND "max_support_minutes" <= 480
  );
