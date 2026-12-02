-- Cut-outs remember the photo they were made from (additive; existing rows get NULL).
ALTER TABLE "MediaAsset" ADD COLUMN "sourceId" TEXT;

CREATE INDEX "MediaAsset_sourceId_idx" ON "MediaAsset"("sourceId");

ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
