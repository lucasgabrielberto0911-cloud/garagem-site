-- Rollback manual da migration 20261130000100_lead_whatsapp_claw.sql.
-- Aplicar somente com autorização explícita.
-- Atenção: se houver registros em LeadActivity criados pelo Claw (adminId IS NULL),
-- decida antes entre removê-los ou atribuir um adminId válido.

BEGIN;

ALTER TABLE "LeadActivity" DROP CONSTRAINT IF EXISTS "LeadActivity_actor_adminId_check";
ALTER TABLE "LeadActivity" DROP CONSTRAINT IF EXISTS "LeadActivity_actor_check";
ALTER TABLE "LeadActivity" DROP COLUMN IF EXISTS "actor";
-- Ajustar antes se houver linhas do Claw (adminId IS NULL):
-- DELETE FROM "LeadActivity" WHERE "adminId" IS NULL;
ALTER TABLE "LeadActivity" ALTER COLUMN "adminId" SET NOT NULL;

DROP INDEX IF EXISTS "LeadVenda_waChatId_key";
DROP INDEX IF EXISTS "LeadVenda_phoneNormalized_idx";

ALTER TABLE "LeadVenda" DROP COLUMN IF EXISTS "lastInboundAt";
ALTER TABLE "LeadVenda" DROP COLUMN IF EXISTS "waChatId";
ALTER TABLE "LeadVenda" DROP COLUMN IF EXISTS "phoneNormalized";

COMMIT;
