-- A cancelled payment that can still be paid until its QR expires is checked once more after that.
ALTER TABLE "Payment" ADD COLUMN "lateCheckedAt" TIMESTAMP(3);

-- Payments cancelled more than a day ago are past the point where that check is done: mark them as already checked,
-- so the first sweep after this migration doesn't ask the provider about (or flag) old history.
UPDATE "Payment" SET "lateCheckedAt" = CURRENT_TIMESTAMP
WHERE "status" = 'CANCELLED' AND "expiresAt" < CURRENT_TIMESTAMP - INTERVAL '1 day';
