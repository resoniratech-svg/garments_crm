-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY', 'ANNUAL');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'TRIAL', 'EXPIRING_SOON', 'SUSPENDED', 'CANCELLED');

-- AlterTable
ALTER TABLE "tenant_brandings" ADD COLUMN     "logo_variant" VARCHAR(30),
ADD COLUMN     "theme_config" JSONB;

-- AlterTable
ALTER TABLE "tenant_profiles" ADD COLUMN     "currency_symbol" VARCHAR(10) NOT NULL DEFAULT '$',
ADD COLUMN     "date_format" VARCHAR(30) NOT NULL DEFAULT 'MMM DD, YYYY',
ADD COLUMN     "sector_descriptor" VARCHAR(200),
ALTER COLUMN "currency" SET DATA TYPE VARCHAR(6);

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "region" VARCHAR(80),
ADD COLUMN     "renewal_date" DATE,
ADD COLUMN "workspace_code" VARCHAR(50);
UPDATE "tenants" SET "workspace_code" = UPPER("slug") WHERE "workspace_code" IS NULL;
ALTER TABLE "tenants" ALTER COLUMN "workspace_code" SET NOT NULL;

-- CreateTable
CREATE TABLE "tenant_subscriptions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "plan_name" VARCHAR(60) NOT NULL DEFAULT 'Starter',
    "billing_cycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
    "subscription_price" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" VARCHAR(6) NOT NULL DEFAULT 'USD',
    "seats_limit" INTEGER NOT NULL DEFAULT 25,
    "storage_limit_gb" INTEGER NOT NULL DEFAULT 10,
    "enabled_modules" JSONB NOT NULL,
    "renewal_date" DATE,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenant_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenant_subscriptions_tenant_id_key" ON "tenant_subscriptions"("tenant_id");

-- CreateIndex
CREATE INDEX "tenant_subscriptions_status_idx" ON "tenant_subscriptions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "tenants_workspace_code_key" ON "tenants"("workspace_code");

-- AddForeignKey
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CHECK constraints for tenant_subscriptions
ALTER TABLE "tenant_subscriptions"
  ADD CONSTRAINT "chk_tenant_subscriptions_non_negative"
  CHECK ("subscription_price" >= 0 AND "seats_limit" >= 1 AND "storage_limit_gb" >= 1);
