-- CreateEnum
CREATE TYPE "PlatformAdminStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'LOCKED');

-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('PENDING', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "TenantFilePurpose" AS ENUM ('LOGO', 'FAVICON', 'LOGIN_BACKGROUND', 'PROFILE_IMAGE', 'DOCUMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('INVITED', 'ACTIVE', 'INACTIVE', 'SUSPENDED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "RoleStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "DataScopeType" AS ENUM ('OWN', 'ASSIGNED', 'BRANCH', 'STORE', 'WAREHOUSE', 'COMPANY');

-- CreateEnum
CREATE TYPE "PermissionEffect" AS ENUM ('GRANT', 'DENY');

-- CreateEnum
CREATE TYPE "DelegationStatus" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ApprovalRuleStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ApprovalRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ApprovalDecisionType" AS ENUM ('APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "IdempotencyStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "BranchStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "StoreStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "WarehouseType" AS ENUM ('MAIN', 'REGIONAL', 'RETAIL_BACKROOM', 'TRANSIT', 'QUARANTINE', 'DAMAGED');

-- CreateEnum
CREATE TYPE "WarehouseStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "WorkingCalendarStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- AlterTable
ALTER TABLE "approval_decisions" ADD COLUMN     "approval_request_id" UUID NOT NULL,
ADD COLUMN     "comments" TEXT,
ADD COLUMN     "decided_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "decided_by_user_id" UUID NOT NULL,
ADD COLUMN     "decision" "ApprovalDecisionType" NOT NULL,
ADD COLUMN     "tenant_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "approval_requests" ADD COLUMN     "approval_rule_id" UUID NOT NULL,
ADD COLUMN     "completed_at" TIMESTAMPTZ(6),
ADD COLUMN     "entity_id" UUID NOT NULL,
ADD COLUMN     "entity_type" VARCHAR(100) NOT NULL,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "request_data" JSONB NOT NULL,
ADD COLUMN     "requested_by_user_id" UUID NOT NULL,
ADD COLUMN     "status" "ApprovalRequestStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "tenant_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "approval_rules" ADD COLUMN     "action" VARCHAR(60) NOT NULL,
ADD COLUMN     "conditions" JSONB NOT NULL,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by_user_id" UUID,
ADD COLUMN     "module" VARCHAR(60) NOT NULL,
ADD COLUMN     "name" VARCHAR(150) NOT NULL,
ADD COLUMN     "required_approvals" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "status" "ApprovalRuleStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- AlterTable
ALTER TABLE "branches" ADD COLUMN     "address" JSONB,
ADD COLUMN     "branch_code" VARCHAR(50) NOT NULL,
ADD COLUMN     "branch_name" VARCHAR(150) NOT NULL,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "email" VARCHAR(255),
ADD COLUMN     "is_head_office" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "phone" VARCHAR(10),
ADD COLUMN     "status" "BranchStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- AlterTable
ALTER TABLE "idempotency_records" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "endpoint" VARCHAR(255) NOT NULL,
ADD COLUMN     "expires_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "idempotency_key" VARCHAR(255) NOT NULL,
ADD COLUMN     "request_hash" VARCHAR(128) NOT NULL,
ADD COLUMN     "response_body" JSONB,
ADD COLUMN     "response_status" INTEGER,
ADD COLUMN     "status" "IdempotencyStatus" NOT NULL DEFAULT 'IN_PROGRESS',
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- AlterTable
ALTER TABLE "permission_delegations" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "delegate_user_id" UUID NOT NULL,
ADD COLUMN     "delegator_user_id" UUID NOT NULL,
ADD COLUMN     "expires_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "permission_id" UUID NOT NULL,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "scope_configuration" JSONB,
ADD COLUMN     "starts_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "status" "DelegationStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tenant_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "permissions" ADD COLUMN     "action" VARCHAR(60) NOT NULL,
ADD COLUMN     "code" VARCHAR(120) NOT NULL,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "is_system_permission" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "module" VARCHAR(60) NOT NULL;

-- AlterTable
ALTER TABLE "platform_admins" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "email" VARCHAR(255) NOT NULL,
ADD COLUMN     "full_name" VARCHAR(150) NOT NULL,
ADD COLUMN     "last_login_at" TIMESTAMPTZ(6),
ADD COLUMN     "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "password_hash" TEXT NOT NULL,
ADD COLUMN     "phone" VARCHAR(10),
ADD COLUMN     "status" "PlatformAdminStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- AlterTable
ALTER TABLE "platform_audit_logs" ADD COLUMN     "action" VARCHAR(100) NOT NULL,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "entity_id" UUID,
ADD COLUMN     "entity_type" VARCHAR(100) NOT NULL,
ADD COLUMN     "ip_address" VARCHAR(45),
ADD COLUMN     "new_values" JSONB,
ADD COLUMN     "old_values" JSONB,
ADD COLUMN     "platform_admin_id" UUID,
ADD COLUMN     "reason" TEXT;

-- AlterTable
ALTER TABLE "platform_sessions" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "expires_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "ip_address" VARCHAR(45),
ADD COLUMN     "platform_admin_id" UUID NOT NULL,
ADD COLUMN     "refresh_token_hash" TEXT NOT NULL,
ADD COLUMN     "revoked_at" TIMESTAMPTZ(6),
ADD COLUMN     "user_agent" TEXT;

-- AlterTable
ALTER TABLE "role_field_permissions" ADD COLUMN     "can_edit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "can_view" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "field_code" VARCHAR(100) NOT NULL,
ADD COLUMN     "module" VARCHAR(60) NOT NULL,
ADD COLUMN     "role_id" UUID NOT NULL,
ADD COLUMN     "tenant_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "role_permissions" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "granted" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "permission_id" UUID NOT NULL,
ADD COLUMN     "role_id" UUID NOT NULL,
ADD COLUMN     "tenant_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "roles" ADD COLUMN     "code" VARCHAR(60) NOT NULL,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by_user_id" UUID,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "is_system_role" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "name" VARCHAR(100) NOT NULL,
ADD COLUMN     "status" "RoleStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "address" JSONB,
ADD COLUMN     "branch_id" UUID NOT NULL,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "phone" VARCHAR(10),
ADD COLUMN     "status" "StoreStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "store_code" VARCHAR(50) NOT NULL,
ADD COLUMN     "store_name" VARCHAR(150) NOT NULL,
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- AlterTable
ALTER TABLE "tenant_audit_logs" ADD COLUMN     "action" VARCHAR(100) NOT NULL,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "entity_id" UUID,
ADD COLUMN     "entity_type" VARCHAR(100) NOT NULL,
ADD COLUMN     "ip_address" VARCHAR(45),
ADD COLUMN     "module" VARCHAR(60) NOT NULL,
ADD COLUMN     "new_values" JSONB,
ADD COLUMN     "old_values" JSONB,
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "user_id" UUID;

-- AlterTable
ALTER TABLE "tenant_brandings" ADD COLUMN     "accent_color" VARCHAR(7),
ADD COLUMN     "favicon_file_id" UUID,
ADD COLUMN     "login_background_file_id" UUID,
ADD COLUMN     "logo_file_id" UUID,
ADD COLUMN     "primary_color" VARCHAR(7),
ADD COLUMN     "secondary_color" VARCHAR(7),
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- AlterTable
ALTER TABLE "tenant_files" ADD COLUMN     "bucket" VARCHAR(100) NOT NULL,
ADD COLUMN     "checksum" VARCHAR(128),
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "mime_type" VARCHAR(127) NOT NULL,
ADD COLUMN     "object_key" TEXT NOT NULL,
ADD COLUMN     "original_file_name" VARCHAR(255) NOT NULL,
ADD COLUMN     "purpose" "TenantFilePurpose" NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "size_bytes" BIGINT NOT NULL,
ADD COLUMN     "storage_provider" VARCHAR(50) NOT NULL,
ADD COLUMN     "stored_file_name" VARCHAR(255) NOT NULL,
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "uploaded_by_user_id" UUID;

-- AlterTable
ALTER TABLE "tenant_profiles" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
ADD COLUMN     "display_name" VARCHAR(150) NOT NULL,
ADD COLUMN     "email" VARCHAR(255),
ADD COLUMN     "legal_name" VARCHAR(200),
ADD COLUMN     "locale" VARCHAR(16) NOT NULL DEFAULT 'en-US',
ADD COLUMN     "phone" VARCHAR(10),
ADD COLUMN     "registered_address" JSONB,
ADD COLUMN     "tax_registration_number" VARCHAR(100),
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "website" VARCHAR(255);

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "activated_at" TIMESTAMPTZ(6),
ADD COLUMN     "closed_at" TIMESTAMPTZ(6),
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "registered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "slug" VARCHAR(100) NOT NULL,
ADD COLUMN     "status" "TenantStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "suspended_at" TIMESTAMPTZ(6),
ADD COLUMN     "trial_ends_at" TIMESTAMPTZ(6),
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- AlterTable
ALTER TABLE "user_data_scopes" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "module" VARCHAR(60) NOT NULL,
ADD COLUMN     "scope_reference_id" UUID,
ADD COLUMN     "scope_type" "DataScopeType" NOT NULL,
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "user_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "user_invitations" ADD COLUMN     "accepted_at" TIMESTAMPTZ(6),
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "email" VARCHAR(255) NOT NULL,
ADD COLUMN     "expires_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "invitation_token_hash" TEXT NOT NULL,
ADD COLUMN     "invited_by_user_id" UUID NOT NULL,
ADD COLUMN     "role_id" UUID NOT NULL,
ADD COLUMN     "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "tenant_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "user_permission_overrides" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "effect" "PermissionEffect" NOT NULL,
ADD COLUMN     "expires_at" TIMESTAMPTZ(6),
ADD COLUMN     "granted_by_user_id" UUID NOT NULL,
ADD COLUMN     "permission_id" UUID NOT NULL,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "user_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "user_roles" ADD COLUMN     "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "assigned_by_user_id" UUID,
ADD COLUMN     "expires_at" TIMESTAMPTZ(6),
ADD COLUMN     "role_id" UUID NOT NULL,
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "user_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "user_sessions" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "expires_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "ip_address" VARCHAR(45),
ADD COLUMN     "refresh_token_hash" TEXT NOT NULL,
ADD COLUMN     "revoked_at" TIMESTAMPTZ(6),
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "user_agent" TEXT,
ADD COLUMN     "user_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "designation" VARCHAR(100),
ADD COLUMN     "email" VARCHAR(255) NOT NULL,
ADD COLUMN     "employee_code" VARCHAR(50),
ADD COLUMN     "employment_type" "EmploymentType",
ADD COLUMN     "first_name" VARCHAR(100) NOT NULL,
ADD COLUMN     "last_login_at" TIMESTAMPTZ(6),
ADD COLUMN     "last_name" VARCHAR(100) NOT NULL,
ADD COLUMN     "password_hash" TEXT NOT NULL,
ADD COLUMN     "phone" VARCHAR(10),
ADD COLUMN     "profile_image_file_id" UUID,
ADD COLUMN     "reporting_manager_id" UUID,
ADD COLUMN     "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- AlterTable
ALTER TABLE "warehouses" ADD COLUMN     "address" JSONB,
ADD COLUMN     "branch_id" UUID,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "status" "WarehouseStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "warehouse_code" VARCHAR(50) NOT NULL,
ADD COLUMN     "warehouse_name" VARCHAR(150) NOT NULL,
ADD COLUMN     "warehouse_type" "WarehouseType" NOT NULL DEFAULT 'MAIN';

-- AlterTable
ALTER TABLE "working_calendar_holidays" ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "holiday_date" DATE NOT NULL,
ADD COLUMN     "holiday_name" VARCHAR(150) NOT NULL,
ADD COLUMN     "is_recurring" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "working_calendar_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "working_calendars" ADD COLUMN     "break_configuration" JSONB,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "end_time" VARCHAR(5) NOT NULL,
ADD COLUMN     "is_default" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "name" VARCHAR(150) NOT NULL,
ADD COLUMN     "start_time" VARCHAR(5) NOT NULL,
ADD COLUMN     "status" "WorkingCalendarStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tenant_id" UUID NOT NULL,
ADD COLUMN     "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "working_days" JSONB NOT NULL;

-- DropTable
DROP TABLE "plan_entitlements";

-- DropTable
DROP TABLE "subscription_plans";

-- DropTable
DROP TABLE "tenant_subscription_history";

-- DropTable
DROP TABLE "tenant_subscriptions";

-- DropTable
DROP TABLE "tenant_usage_counters";

-- CreateIndex
CREATE INDEX "approval_decisions_tenant_id_idx" ON "approval_decisions"("tenant_id");

-- CreateIndex
CREATE INDEX "approval_decisions_tenant_id_approval_request_id_idx" ON "approval_decisions"("tenant_id", "approval_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_decisions_tenant_id_approval_request_id_decided_by_key" ON "approval_decisions"("tenant_id", "approval_request_id", "decided_by_user_id");

-- CreateIndex
CREATE INDEX "approval_requests_tenant_id_idx" ON "approval_requests"("tenant_id");

-- CreateIndex
CREATE INDEX "approval_requests_tenant_id_status_idx" ON "approval_requests"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "approval_requests_tenant_id_entity_type_entity_id_idx" ON "approval_requests"("tenant_id", "entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_tenant_id_id_key" ON "approval_requests"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "approval_rules_tenant_id_idx" ON "approval_rules"("tenant_id");

-- CreateIndex
CREATE INDEX "approval_rules_tenant_id_module_action_status_idx" ON "approval_rules"("tenant_id", "module", "action", "status");

-- CreateIndex
CREATE UNIQUE INDEX "approval_rules_tenant_id_id_key" ON "approval_rules"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "branches_tenant_id_idx" ON "branches"("tenant_id");

-- CreateIndex
CREATE INDEX "branches_tenant_id_status_idx" ON "branches"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "branches_tenant_id_id_key" ON "branches"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "branches_tenant_id_branch_code_key" ON "branches"("tenant_id", "branch_code");

-- CreateIndex
CREATE INDEX "idempotency_records_tenant_id_idx" ON "idempotency_records"("tenant_id");

-- CreateIndex
CREATE INDEX "idempotency_records_expires_at_idx" ON "idempotency_records"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_tenant_id_idempotency_key_endpoint_key" ON "idempotency_records"("tenant_id", "idempotency_key", "endpoint");

-- CreateIndex
CREATE INDEX "permission_delegations_tenant_id_idx" ON "permission_delegations"("tenant_id");

-- CreateIndex
CREATE INDEX "permission_delegations_tenant_id_delegate_user_id_status_idx" ON "permission_delegations"("tenant_id", "delegate_user_id", "status");

-- CreateIndex
CREATE INDEX "permission_delegations_tenant_id_delegator_user_id_idx" ON "permission_delegations"("tenant_id", "delegator_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "permissions_module_idx" ON "permissions"("module");

-- CreateIndex
CREATE UNIQUE INDEX "platform_admins_email_key" ON "platform_admins"("email");

-- CreateIndex
CREATE INDEX "platform_admins_status_idx" ON "platform_admins"("status");

-- CreateIndex
CREATE INDEX "platform_audit_logs_platform_admin_id_idx" ON "platform_audit_logs"("platform_admin_id");

-- CreateIndex
CREATE INDEX "platform_audit_logs_entity_type_entity_id_idx" ON "platform_audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "platform_audit_logs_created_at_idx" ON "platform_audit_logs"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_sessions_refresh_token_hash_key" ON "platform_sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "platform_sessions_platform_admin_id_idx" ON "platform_sessions"("platform_admin_id");

-- CreateIndex
CREATE INDEX "platform_sessions_expires_at_idx" ON "platform_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "role_field_permissions_tenant_id_idx" ON "role_field_permissions"("tenant_id");

-- CreateIndex
CREATE INDEX "role_field_permissions_tenant_id_role_id_idx" ON "role_field_permissions"("tenant_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_field_permissions_tenant_id_role_id_module_field_code_key" ON "role_field_permissions"("tenant_id", "role_id", "module", "field_code");

-- CreateIndex
CREATE INDEX "role_permissions_tenant_id_idx" ON "role_permissions"("tenant_id");

-- CreateIndex
CREATE INDEX "role_permissions_tenant_id_role_id_idx" ON "role_permissions"("tenant_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_tenant_id_role_id_permission_id_key" ON "role_permissions"("tenant_id", "role_id", "permission_id");

-- CreateIndex
CREATE INDEX "roles_tenant_id_idx" ON "roles"("tenant_id");

-- CreateIndex
CREATE INDEX "roles_tenant_id_status_idx" ON "roles"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "roles_tenant_id_id_key" ON "roles"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roles_tenant_id_code_key" ON "roles"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "stores_tenant_id_idx" ON "stores"("tenant_id");

-- CreateIndex
CREATE INDEX "stores_tenant_id_branch_id_idx" ON "stores"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "stores_tenant_id_status_idx" ON "stores"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stores_tenant_id_id_key" ON "stores"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stores_tenant_id_store_code_key" ON "stores"("tenant_id", "store_code");

-- CreateIndex
CREATE INDEX "tenant_audit_logs_tenant_id_idx" ON "tenant_audit_logs"("tenant_id");

-- CreateIndex
CREATE INDEX "tenant_audit_logs_tenant_id_module_entity_type_entity_id_idx" ON "tenant_audit_logs"("tenant_id", "module", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "tenant_audit_logs_tenant_id_created_at_idx" ON "tenant_audit_logs"("tenant_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_brandings_tenant_id_key" ON "tenant_brandings"("tenant_id");

-- CreateIndex
CREATE INDEX "tenant_files_tenant_id_idx" ON "tenant_files"("tenant_id");

-- CreateIndex
CREATE INDEX "tenant_files_tenant_id_purpose_idx" ON "tenant_files"("tenant_id", "purpose");

-- CreateIndex
CREATE INDEX "tenant_files_tenant_id_uploaded_by_user_id_idx" ON "tenant_files"("tenant_id", "uploaded_by_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_files_tenant_id_id_key" ON "tenant_files"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_files_tenant_id_object_key_key" ON "tenant_files"("tenant_id", "object_key");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_profiles_tenant_id_key" ON "tenant_profiles"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenants_slug_key" ON "tenants"("slug");

-- CreateIndex
CREATE INDEX "tenants_status_idx" ON "tenants"("status");

-- CreateIndex
CREATE INDEX "user_data_scopes_tenant_id_idx" ON "user_data_scopes"("tenant_id");

-- CreateIndex
CREATE INDEX "user_data_scopes_tenant_id_user_id_module_idx" ON "user_data_scopes"("tenant_id", "user_id", "module");

-- CreateIndex
CREATE UNIQUE INDEX "user_data_scopes_tenant_id_user_id_module_scope_type_scope__key" ON "user_data_scopes"("tenant_id", "user_id", "module", "scope_type", "scope_reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_invitations_invitation_token_hash_key" ON "user_invitations"("invitation_token_hash");

-- CreateIndex
CREATE INDEX "user_invitations_tenant_id_idx" ON "user_invitations"("tenant_id");

-- CreateIndex
CREATE INDEX "user_invitations_tenant_id_email_idx" ON "user_invitations"("tenant_id", "email");

-- CreateIndex
CREATE INDEX "user_invitations_tenant_id_status_idx" ON "user_invitations"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "user_permission_overrides_tenant_id_idx" ON "user_permission_overrides"("tenant_id");

-- CreateIndex
CREATE INDEX "user_permission_overrides_tenant_id_user_id_idx" ON "user_permission_overrides"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_permission_overrides_tenant_id_user_id_permission_id_key" ON "user_permission_overrides"("tenant_id", "user_id", "permission_id");

-- CreateIndex
CREATE INDEX "user_roles_tenant_id_idx" ON "user_roles"("tenant_id");

-- CreateIndex
CREATE INDEX "user_roles_tenant_id_user_id_idx" ON "user_roles"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "user_roles_tenant_id_role_id_idx" ON "user_roles"("tenant_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_tenant_id_user_id_role_id_key" ON "user_roles"("tenant_id", "user_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_refresh_token_hash_key" ON "user_sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "user_sessions_tenant_id_idx" ON "user_sessions"("tenant_id");

-- CreateIndex
CREATE INDEX "user_sessions_tenant_id_user_id_idx" ON "user_sessions"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "user_sessions_expires_at_idx" ON "user_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "users_tenant_id_idx" ON "users"("tenant_id");

-- CreateIndex
CREATE INDEX "users_tenant_id_status_idx" ON "users"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "users_tenant_id_reporting_manager_id_idx" ON "users"("tenant_id", "reporting_manager_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_tenant_id_id_key" ON "users"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "users_tenant_id_email_key" ON "users"("tenant_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "users_tenant_id_employee_code_key" ON "users"("tenant_id", "employee_code");

-- CreateIndex
CREATE INDEX "warehouses_tenant_id_idx" ON "warehouses"("tenant_id");

-- CreateIndex
CREATE INDEX "warehouses_tenant_id_branch_id_idx" ON "warehouses"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "warehouses_tenant_id_status_idx" ON "warehouses"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_tenant_id_id_key" ON "warehouses"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_tenant_id_warehouse_code_key" ON "warehouses"("tenant_id", "warehouse_code");

-- CreateIndex
CREATE INDEX "working_calendar_holidays_tenant_id_idx" ON "working_calendar_holidays"("tenant_id");

-- CreateIndex
CREATE INDEX "working_calendar_holidays_tenant_id_working_calendar_id_hol_idx" ON "working_calendar_holidays"("tenant_id", "working_calendar_id", "holiday_date");

-- CreateIndex
CREATE UNIQUE INDEX "working_calendar_holidays_tenant_id_working_calendar_id_hol_key" ON "working_calendar_holidays"("tenant_id", "working_calendar_id", "holiday_date", "holiday_name");

-- CreateIndex
CREATE INDEX "working_calendars_tenant_id_idx" ON "working_calendars"("tenant_id");

-- CreateIndex
CREATE INDEX "working_calendars_tenant_id_status_idx" ON "working_calendars"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "working_calendars_tenant_id_id_key" ON "working_calendars"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "working_calendars_tenant_id_name_key" ON "working_calendars"("tenant_id", "name");

-- AddForeignKey
ALTER TABLE "platform_sessions" ADD CONSTRAINT "platform_sessions_platform_admin_id_fkey" FOREIGN KEY ("platform_admin_id") REFERENCES "platform_admins"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_platform_admin_id_fkey" FOREIGN KEY ("platform_admin_id") REFERENCES "platform_admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_profiles" ADD CONSTRAINT "tenant_profiles_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_brandings" ADD CONSTRAINT "tenant_brandings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_brandings" ADD CONSTRAINT "tenant_brandings_tenant_id_logo_file_id_fkey" FOREIGN KEY ("tenant_id", "logo_file_id") REFERENCES "tenant_files"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tenant_brandings" ADD CONSTRAINT "tenant_brandings_tenant_id_favicon_file_id_fkey" FOREIGN KEY ("tenant_id", "favicon_file_id") REFERENCES "tenant_files"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tenant_brandings" ADD CONSTRAINT "tenant_brandings_tenant_id_login_background_file_id_fkey" FOREIGN KEY ("tenant_id", "login_background_file_id") REFERENCES "tenant_files"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tenant_files" ADD CONSTRAINT "tenant_files_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_files" ADD CONSTRAINT "tenant_files_tenant_id_uploaded_by_user_id_fkey" FOREIGN KEY ("tenant_id", "uploaded_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_profile_image_file_id_fkey" FOREIGN KEY ("tenant_id", "profile_image_file_id") REFERENCES "tenant_files"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_reporting_manager_id_fkey" FOREIGN KEY ("tenant_id", "reporting_manager_id") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_invitations" ADD CONSTRAINT "user_invitations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_invitations" ADD CONSTRAINT "user_invitations_tenant_id_role_id_fkey" FOREIGN KEY ("tenant_id", "role_id") REFERENCES "roles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_invitations" ADD CONSTRAINT "user_invitations_tenant_id_invited_by_user_id_fkey" FOREIGN KEY ("tenant_id", "invited_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_tenant_id_role_id_fkey" FOREIGN KEY ("tenant_id", "role_id") REFERENCES "roles"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_field_permissions" ADD CONSTRAINT "role_field_permissions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_field_permissions" ADD CONSTRAINT "role_field_permissions_tenant_id_role_id_fkey" FOREIGN KEY ("tenant_id", "role_id") REFERENCES "roles"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_tenant_id_role_id_fkey" FOREIGN KEY ("tenant_id", "role_id") REFERENCES "roles"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_tenant_id_assigned_by_user_id_fkey" FOREIGN KEY ("tenant_id", "assigned_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "user_data_scopes" ADD CONSTRAINT "user_data_scopes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_data_scopes" ADD CONSTRAINT "user_data_scopes_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "user_permission_overrides_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "user_permission_overrides_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "user_permission_overrides_tenant_id_granted_by_user_id_fkey" FOREIGN KEY ("tenant_id", "granted_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "user_permission_overrides_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_delegations" ADD CONSTRAINT "permission_delegations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_delegations" ADD CONSTRAINT "permission_delegations_tenant_id_delegator_user_id_fkey" FOREIGN KEY ("tenant_id", "delegator_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_delegations" ADD CONSTRAINT "permission_delegations_tenant_id_delegate_user_id_fkey" FOREIGN KEY ("tenant_id", "delegate_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_delegations" ADD CONSTRAINT "permission_delegations_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rules" ADD CONSTRAINT "approval_rules_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rules" ADD CONSTRAINT "approval_rules_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_tenant_id_approval_rule_id_fkey" FOREIGN KEY ("tenant_id", "approval_rule_id") REFERENCES "approval_rules"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_tenant_id_requested_by_user_id_fkey" FOREIGN KEY ("tenant_id", "requested_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_decisions" ADD CONSTRAINT "approval_decisions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_decisions" ADD CONSTRAINT "approval_decisions_tenant_id_approval_request_id_fkey" FOREIGN KEY ("tenant_id", "approval_request_id") REFERENCES "approval_requests"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_decisions" ADD CONSTRAINT "approval_decisions_tenant_id_decided_by_user_id_fkey" FOREIGN KEY ("tenant_id", "decided_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_audit_logs" ADD CONSTRAINT "tenant_audit_logs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_audit_logs" ADD CONSTRAINT "tenant_audit_logs_tenant_id_user_id_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stores" ADD CONSTRAINT "stores_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stores" ADD CONSTRAINT "stores_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "working_calendars" ADD CONSTRAINT "working_calendars_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "working_calendar_holidays" ADD CONSTRAINT "working_calendar_holidays_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "working_calendar_holidays" ADD CONSTRAINT "working_calendar_holidays_tenant_id_working_calendar_id_fkey" FOREIGN KEY ("tenant_id", "working_calendar_id") REFERENCES "working_calendars"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Custom PostgreSQL CHECK Constraints (Permanent 10-Digit Phone-Number Rule)
ALTER TABLE "platform_admins"
  ADD CONSTRAINT "chk_platform_admins_phone_10_digits"
  CHECK ("phone" IS NULL OR "phone" ~ '^[0-9]{10}$');

ALTER TABLE "tenant_profiles"
  ADD CONSTRAINT "chk_tenant_profiles_phone_10_digits"
  CHECK ("phone" IS NULL OR "phone" ~ '^[0-9]{10}$');

ALTER TABLE "users"
  ADD CONSTRAINT "chk_users_phone_10_digits"
  CHECK ("phone" IS NULL OR "phone" ~ '^[0-9]{10}$');

ALTER TABLE "branches"
  ADD CONSTRAINT "chk_branches_phone_10_digits"
  CHECK ("phone" IS NULL OR "phone" ~ '^[0-9]{10}$');

ALTER TABLE "stores"
  ADD CONSTRAINT "chk_stores_phone_10_digits"
  CHECK ("phone" IS NULL OR "phone" ~ '^[0-9]{10}$');

-- Custom Partial Unique Indexes
CREATE UNIQUE INDEX "uq_working_calendars_default_per_tenant"
  ON "working_calendars" ("tenant_id")
  WHERE "is_default" = true;

CREATE UNIQUE INDEX "uq_branches_head_office_per_tenant"
  ON "branches" ("tenant_id")
  WHERE "is_head_office" = true;

CREATE UNIQUE INDEX "uq_user_data_scopes_null_ref"
  ON "user_data_scopes" ("tenant_id", "user_id", "module", "scope_type")
  WHERE "scope_reference_id" IS NULL;
