-- CreateEnum
CREATE TYPE "CategoryStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BrandStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "AttributeDataType" AS ENUM ('STRING', 'NUMBER', 'BOOLEAN', 'ENUM');

-- AlterEnum
BEGIN;
CREATE TYPE "ProductStatus_new" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');
ALTER TABLE "public"."Product" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Product" ALTER COLUMN "status" TYPE "ProductStatus_new" USING ("status"::text::"ProductStatus_new");
ALTER TYPE "ProductStatus" RENAME TO "ProductStatus_old";
ALTER TYPE "ProductStatus_new" RENAME TO "ProductStatus";
DROP TYPE "public"."ProductStatus_old";
ALTER TABLE "Product" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
COMMIT;

-- DropForeignKey
ALTER TABLE "Product" DROP CONSTRAINT "Product_sellerId_fkey";

-- DropForeignKey
ALTER TABLE "ProductImage" DROP CONSTRAINT "ProductImage_productId_fkey";

-- DropIndex
DROP INDEX "Product_sellerId_status_idx";

-- DropIndex
DROP INDEX "Product_status_priceMinor_idx";

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "description" VARCHAR(1000),
ADD COLUMN     "status" "CategoryStatus" NOT NULL DEFAULT 'DRAFT',
ALTER COLUMN "slug" SET DATA TYPE VARCHAR(140);

-- AlterTable
ALTER TABLE "Product" DROP COLUMN "condition",
DROP COLUMN "currency",
DROP COLUMN "location",
DROP COLUMN "priceMinor",
DROP COLUMN "sellerId",
DROP COLUMN "stock",
DROP COLUMN "title",
ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "brandId" VARCHAR(30) NOT NULL,
ADD COLUMN     "gtin" VARCHAR(14),
ADD COLUMN     "manufacturerPartNumber" VARCHAR(100),
ADD COLUMN     "model" VARCHAR(140) NOT NULL,
ADD COLUMN     "name" VARCHAR(200) NOT NULL,
ADD COLUMN     "normalizedModel" VARCHAR(140) NOT NULL,
ADD COLUMN     "normalizedMpn" VARCHAR(100),
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "slug" VARCHAR(220) NOT NULL;

-- DropTable
DROP TABLE "ProductImage";

-- DropEnum
DROP TYPE "ProductCondition";

-- CreateTable
CREATE TABLE "Brand" (
    "id" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "normalizedName" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "description" VARCHAR(1000),
    "logoMediaId" VARCHAR(120),
    "status" "BrandStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Brand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoryAttributeDefinition" (
    "id" VARCHAR(30) NOT NULL,
    "categoryId" VARCHAR(30) NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "dataType" "AttributeDataType" NOT NULL,
    "unit" VARCHAR(40),
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "allowedValues" JSONB,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategoryAttributeDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductSpecificationValue" (
    "id" VARCHAR(30) NOT NULL,
    "productId" VARCHAR(30) NOT NULL,
    "attributeDefinitionId" VARCHAR(30) NOT NULL,
    "valueString" VARCHAR(500),
    "valueNumber" DOUBLE PRECISION,
    "valueBoolean" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductSpecificationValue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Brand_normalizedName_key" ON "Brand"("normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "Brand_slug_key" ON "Brand"("slug");

-- CreateIndex
CREATE INDEX "Brand_status_name_idx" ON "Brand"("status", "name");

-- CreateIndex
CREATE INDEX "CategoryAttributeDefinition_categoryId_sortOrder_idx" ON "CategoryAttributeDefinition"("categoryId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CategoryAttributeDefinition_categoryId_key_key" ON "CategoryAttributeDefinition"("categoryId", "key");

-- CreateIndex
CREATE INDEX "ProductSpecificationValue_attributeDefinitionId_valueString_idx" ON "ProductSpecificationValue"("attributeDefinitionId", "valueString");

-- CreateIndex
CREATE INDEX "ProductSpecificationValue_attributeDefinitionId_valueNumber_idx" ON "ProductSpecificationValue"("attributeDefinitionId", "valueNumber");

-- CreateIndex
CREATE INDEX "ProductSpecificationValue_attributeDefinitionId_valueBoolea_idx" ON "ProductSpecificationValue"("attributeDefinitionId", "valueBoolean");

-- CreateIndex
CREATE UNIQUE INDEX "ProductSpecificationValue_productId_attributeDefinitionId_key" ON "ProductSpecificationValue"("productId", "attributeDefinitionId");

-- CreateIndex
CREATE INDEX "Category_status_sortOrder_idx" ON "Category"("status", "sortOrder");

-- CreateIndex
CREATE INDEX "Category_status_parentId_sortOrder_idx" ON "Category"("status", "parentId", "sortOrder");

-- CreateIndex
CREATE INDEX "Category_name_idx" ON "Category"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Product_gtin_key" ON "Product"("gtin");

-- CreateIndex
CREATE INDEX "Product_status_brandId_createdAt_idx" ON "Product"("status", "brandId", "createdAt");

-- CreateIndex
CREATE INDEX "Product_brandId_normalizedModel_idx" ON "Product"("brandId", "normalizedModel");

-- CreateIndex
CREATE INDEX "Product_name_idx" ON "Product"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Product_brandId_normalizedMpn_key" ON "Product"("brandId", "normalizedMpn");

-- AddForeignKey
ALTER TABLE "CategoryAttributeDefinition" ADD CONSTRAINT "CategoryAttributeDefinition_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductSpecificationValue" ADD CONSTRAINT "ProductSpecificationValue_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductSpecificationValue" ADD CONSTRAINT "ProductSpecificationValue_attributeDefinitionId_fkey" FOREIGN KEY ("attributeDefinitionId") REFERENCES "CategoryAttributeDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
