-- Outfits (looks) for "Try the look": catalogue products worn together, one per place on the figure. Additive only.
CREATE TYPE "LookSlot" AS ENUM ('HEAD', 'EYES', 'TOP', 'BOTTOM', 'SHOES', 'CARRY');

CREATE TABLE "Look" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mood" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Look_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LookItem" (
    "id" TEXT NOT NULL,
    "lookId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "slot" "LookSlot" NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LookItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Look_active_position_idx" ON "Look"("active", "position");

CREATE UNIQUE INDEX "LookItem_lookId_slot_key" ON "LookItem"("lookId", "slot");

CREATE UNIQUE INDEX "LookItem_lookId_productId_key" ON "LookItem"("lookId", "productId");

CREATE INDEX "LookItem_productId_idx" ON "LookItem"("productId");

-- Deleting an outfit removes its pieces; deleting a product removes it from every outfit (archived products are filtered when serving).
ALTER TABLE "LookItem" ADD CONSTRAINT "LookItem_lookId_fkey" FOREIGN KEY ("lookId") REFERENCES "Look"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LookItem" ADD CONSTRAINT "LookItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
