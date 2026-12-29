-- AlterTable
ALTER TABLE "product_attributes" ADD COLUMN     "category_id" UUID,
ADD COLUMN     "status" "AttributeValueStatus" NOT NULL DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "attributes" JSONB;

-- CreateIndex
CREATE INDEX "product_attributes_tenant_id_category_id_idx" ON "product_attributes"("tenant_id", "category_id");

-- AddForeignKey
ALTER TABLE "product_attributes" ADD CONSTRAINT "product_attributes_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "product_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

