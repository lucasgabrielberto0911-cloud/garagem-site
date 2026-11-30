-- Migration: suporte a leads automáticos do WhatsApp da loja (origem `whatsapp-claw`).
-- NÃO aplicar automaticamente. Revisar e aplicar manualmente no SQL Editor do Supabase
-- somente após autorização. Idempotente (segura para reexecução e CI).

BEGIN;

-- Telefone só com dígitos nacionais (10 ou 11), no mesmo critério de src/lib/phone-br.ts.
ALTER TABLE "LeadVenda"
  ADD COLUMN IF NOT EXISTS "phoneNormalized" TEXT;

-- Backfill idempotente dos leads já existentes sem alterar "phone" original.
-- Mesma regra de normalizeBrazilPhone (src/lib/phone-br.ts):
-- só dígitos; 12/13 dígitos começando com 55 removem o 55; só 10 ou 11 dígitos;
-- DDD 11-99 (não começa com 0); 11 dígitos com 9 após DDD; 10 dígitos com 3º dígito 2-5.
-- Linhas inválidas permanecem NULL.
WITH normalized AS (
  SELECT
    id,
    CASE
      WHEN char_length(digits) IN (12, 13) AND left(digits, 2) = '55'
        THEN substr(digits, 3)
      ELSE digits
    END AS national
  FROM (
    SELECT
      id,
      regexp_replace(coalesce("phone", ''), '[^0-9]', '', 'g') AS digits
    FROM "LeadVenda"
    WHERE "phoneNormalized" IS NULL
      AND "phone" IS NOT NULL
      AND "phone" <> ''
  ) raw_digits
)
UPDATE "LeadVenda" AS l
SET "phoneNormalized" = n.national
FROM normalized AS n
WHERE l.id = n.id
  AND l."phoneNormalized" IS NULL
  AND left(n.national, 2) <> '10'
  AND (
    n.national ~ '^[1-9][0-9]9[0-9]{8}$'
    OR n.national ~ '^[1-9][0-9][2-5][0-9]{7}$'
  );

-- Identificador estável da conversa no WhatsApp (JID), quando o Claw informar.
ALTER TABLE "LeadVenda"
  ADD COLUMN IF NOT EXISTS "waChatId" TEXT;

-- Última mensagem recebida nessa conversa (o createdAt continua sendo a abertura do lead).
ALTER TABLE "LeadVenda"
  ADD COLUMN IF NOT EXISTS "lastInboundAt" TIMESTAMP(3);

-- Quem escreveu a nota da linha do tempo: admin da loja ou o Claw.
-- Hoje LeadActivity.adminId é obrigatório; o Claw não é um admin logado.
ALTER TABLE "LeadActivity"
  ADD COLUMN IF NOT EXISTS "actor" TEXT NOT NULL DEFAULT 'admin';

ALTER TABLE "LeadActivity"
  ALTER COLUMN "adminId" DROP NOT NULL;

-- Apenas 'admin' ou 'claw'. Admin de verdade precisa de adminId; o Claw, não.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'LeadActivity_actor_check'
  ) THEN
    ALTER TABLE "LeadActivity"
      ADD CONSTRAINT "LeadActivity_actor_check"
      CHECK ("actor" IN ('admin', 'claw'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'LeadActivity_actor_adminId_check'
  ) THEN
    ALTER TABLE "LeadActivity"
      ADD CONSTRAINT "LeadActivity_actor_adminId_check"
      CHECK (
        ("actor" = 'admin' AND "adminId" IS NOT NULL)
        OR ("actor" = 'claw' AND "adminId" IS NULL)
      );
  END IF;
END $$;

-- Busca e deduplicação no aplicativo (não único no banco: avaliação e compra
-- do mesmo telefone podem coexistir; lead fechado/perdido pode reabrir outro).
CREATE INDEX IF NOT EXISTS "LeadVenda_phoneNormalized_idx"
  ON "LeadVenda" ("phoneNormalized");

CREATE UNIQUE INDEX IF NOT EXISTS "LeadVenda_waChatId_key"
  ON "LeadVenda" ("waChatId")
  WHERE "waChatId" IS NOT NULL;

COMMIT;
