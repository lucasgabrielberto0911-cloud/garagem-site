DROP INDEX IF EXISTS "VehicleCost_idempotencyKey_key";
ALTER TABLE "VehicleCost"
  DROP COLUMN IF EXISTS "payloadHash",
  DROP COLUMN IF EXISTS "idempotencyKey";
