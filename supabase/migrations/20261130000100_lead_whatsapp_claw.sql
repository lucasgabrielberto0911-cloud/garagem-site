-- Migration: suporte a leads automáticos do WhatsApp da loja (origem `whatsapp-claw`).
-- NÃO aplicar automaticamente. Revisar e aplicar manualmente no SQL Editor do Supabase
-- somente após autorização. Idempotente (segura para reexecução e CI).

BEGIN;

-- Telefone só com dígitos nacionais (10 ou 11), no mesmo critério de src/lib/phone-br.ts.
ALTER TABLE "LeadVenda"
  ADD COLUMN IF NOT EXISTS "phoneNormalized" TEXT;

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
