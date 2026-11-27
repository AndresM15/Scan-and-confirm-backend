-- AlterTable
ALTER TABLE "DoseLog" ADD COLUMN     "clientEventId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "DoseLog_userId_clientEventId_key" ON "DoseLog"("userId", "clientEventId");
