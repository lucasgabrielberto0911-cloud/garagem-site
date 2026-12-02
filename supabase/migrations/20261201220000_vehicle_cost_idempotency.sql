-- Idempotência no lançamento de gastos de veículo pela API interna do Claw.
-- Reenvio com a mesma Idempotency-Key devolve o registro existente; corpo divergente devolve 409.
ALTER TABLE "VehicleCost"
  ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT,
  ADD COLUMN IF NOT EXISTS "payloadHash" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "VehicleCost_idempotencyKey_key"
  ON "VehicleCost" ("idempotencyKey");
