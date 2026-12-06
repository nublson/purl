-- CreateTable
CREATE TABLE "idea_files" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ideaId" TEXT,
    "url" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "mimeType" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "duration" INTEGER,
    "detachedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idea_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idea_files_userId_url_idx" ON "idea_files"("userId", "url");

-- CreateIndex
CREATE INDEX "idea_files_ideaId_idx" ON "idea_files"("ideaId");

-- CreateIndex
CREATE UNIQUE INDEX "idea_files_userId_fileKey_key" ON "idea_files"("userId", "fileKey");

-- AddForeignKey
ALTER TABLE "idea_files" ADD CONSTRAINT "idea_files_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idea_files" ADD CONSTRAINT "idea_files_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "ideas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

