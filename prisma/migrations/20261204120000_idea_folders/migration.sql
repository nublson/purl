-- AlterTable
ALTER TABLE "ideas" ADD COLUMN "folderId" TEXT;

-- CreateIndex
CREATE INDEX "ideas_userId_folderId_updatedAt_idx" ON "ideas"("userId", "folderId", "updatedAt");

-- AddForeignKey
ALTER TABLE "ideas" ADD CONSTRAINT "ideas_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
