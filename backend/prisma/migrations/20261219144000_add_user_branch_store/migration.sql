-- AlterTable
ALTER TABLE "users" ADD COLUMN     "branch_id" UUID,
ADD COLUMN     "store_id" UUID,
ALTER COLUMN "password_hash" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "users_tenant_id_branch_id_idx" ON "users"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "users_tenant_id_store_id_idx" ON "users"("tenant_id", "store_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_store_id_fkey" FOREIGN KEY ("tenant_id", "store_id") REFERENCES "stores"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

