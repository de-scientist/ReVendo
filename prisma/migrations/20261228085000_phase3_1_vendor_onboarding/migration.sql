-- CreateEnum
CREATE TYPE "VendorApplicationStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "VendorApplication" (
    "id" VARCHAR(30) NOT NULL,
    "userId" VARCHAR(30) NOT NULL,
    "businessName" VARCHAR(120) NOT NULL,
    "businessDescription" TEXT NOT NULL,
    "businessLocation" VARCHAR(160) NOT NULL,
    "county" VARCHAR(80) NOT NULL,
    "town" VARCHAR(80) NOT NULL,
    "businessEmail" VARCHAR(255),
    "businessPhone" VARCHAR(20),
    "businessRegistrationNumber" VARCHAR(100),
    "supportingDocuments" JSONB,
    "status" "VendorApplicationStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedByUserId" VARCHAR(30),
    "rejectionReason" VARCHAR(500),
    "suspensionReason" VARCHAR(500),
    "withdrawalReason" VARCHAR(500),
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorApplication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VendorApplication_userId_key" ON "VendorApplication"("userId");

-- CreateIndex
CREATE INDEX "VendorApplication_status_createdAt_idx" ON "VendorApplication"("status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorApplication_county_town_idx" ON "VendorApplication"("county", "town");

-- AddForeignKey
ALTER TABLE "VendorApplication" ADD CONSTRAINT "VendorApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorApplication" ADD CONSTRAINT "VendorApplication_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
