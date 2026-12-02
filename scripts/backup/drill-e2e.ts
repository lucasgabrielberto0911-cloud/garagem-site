#!/usr/bin/env npx tsx
/**
 * Teste automatizado ponta a ponta (backup → criptografia → verificação de adulteração → restore → conferência)
 * usando dados 100% SINTÉTICOS e bancos Postgres LOCAIS descartáveis.
 *
 * NUNCA aponta para produção: ambos os bancos (origem e destino) passam pelo
 * guard anti-produção (`assertSafeRestoreTargetUrl`).
 *
 * Como rodar localmente (com Docker):
 *   docker run --rm --name pg-backup-drill -e POSTGRES_PASSWORD=postgres -p 55432:5432 -d postgres:17-alpine
 *   # crie dois bancos: drill_source e drill_target
 *   DRILL_SOURCE_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:55432/drill_source" \
 *   DRILL_TARGET_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:55432/drill_target" \
 *   npx tsx scripts/backup/drill-e2e.ts
 */

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBackupConfig, loadRestoreConfig } from "./lib/config";
import { createPrivateTempDir, secureRemoveDir } from "./lib/crypto";
import { assertSafeRestoreTargetUrl } from "./lib/guard";
import { resetPublicSchemaDisposable, runPsqlSql } from "./lib/postgres";
import { runRestoreDrill } from "./restore-drill";
import { runBackup } from "./run-backup";

/**
 * Schema sintético representativo das tabelas críticas da Garagem
 * (incluindo nomes CamelCase do Prisma, FK, depoimentos e trigger imutável).
 * Todos os dados são fictícios e óbvios (nunca dados reais).
 */
const SYNTHETIC_SCHEMA_AND_DATA_SQL = `
CREATE TABLE public."Vehicle" (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  brand text NOT NULL,
  model text NOT NULL,
  year integer NOT NULL,
  plate text NOT NULL,
  price integer NOT NULL,
  status text NOT NULL DEFAULT 'AVAILABLE'
);

CREATE TABLE public."Photo" (
  id text PRIMARY KEY,
  "vehicleId" text NOT NULL REFERENCES public."Vehicle"(id) ON DELETE CASCADE,
  url text NOT NULL,
  "order" integer NOT NULL DEFAULT 0
);

CREATE TABLE public."Testimonial" (
  id text PRIMARY KEY,
  author text NOT NULL,
  quote text NOT NULL,
  visible boolean NOT NULL DEFAULT true
);

CREATE TABLE public."Customer" (
  id text PRIMARY KEY,
  name text NOT NULL,
  cpf text NOT NULL,
  phone text NOT NULL,
  email text NOT NULL
);

CREATE TABLE public."PurchasePolicyVersion" (
  id text PRIMARY KEY,
  version integer NOT NULL UNIQUE,
  notes text NOT NULL
);

CREATE OR REPLACE FUNCTION public.purchase_snapshot_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Registro imutável para auditoria';
END;
$$;

CREATE TRIGGER purchase_policy_immutable
  BEFORE UPDATE OR DELETE ON public."PurchasePolicyVersion"
  FOR EACH ROW EXECUTE FUNCTION public.purchase_snapshot_immutable();

INSERT INTO public."Vehicle" (id, slug, brand, model, year, plate, price, status) VALUES
  ('veh_sintetico_1', 'fiat-argo-2023-sintetico', 'Fiat', 'Argo Drive', 2023, 'ABC1D23', 68900, 'AVAILABLE'),
  ('veh_sintetico_2', 'honda-hrv-2022-sintetico', 'Honda', 'HR-V EXL', 2022, 'XYZ9K88', 118500, 'SOLD');

INSERT INTO public."Photo" (id, "vehicleId", url, "order") VALUES
  ('pho_sintetico_1', 'veh_sintetico_1', '/api/fotos/sintetico/argo-1.webp', 0),
  ('pho_sintetico_2', 'veh_sintetico_1', '/api/fotos/sintetico/argo-2.webp', 1),
  ('pho_sintetico_3', 'veh_sintetico_2', '/api/fotos/sintetico/hrv-1.webp', 0);

INSERT INTO public."Testimonial" (id, author, quote, visible) VALUES
  ('dep_sintetico_1', 'Cliente Ficticio Um', 'Atendimento rapido na Garagem (teste sintetico).', true),
  ('dep_sintetico_2', 'Cliente Ficticio Dois', 'Carro revisado e entrega tranquila (teste sintetico).', true);

INSERT INTO public."Customer" (id, name, cpf, phone, email) VALUES
  ('cli_sintetico_1', 'Fulano Teste Sintetico', '123.456.789-09', '(27) 99999-0001', 'teste.ficticio@example.invalid');

INSERT INTO public."PurchasePolicyVersion" (id, version, notes) VALUES
  ('pol_sintetico_1', 1, 'Politica ficticia de teste para trigger imutavel');
`;

export async function runEndToEndDrill(): Promise<void> {
  // Ambos origem e destino precisam ser bancos locais descartáveis!
  const sourceTarget = assertSafeRestoreTargetUrl(
    process.env.DRILL_SOURCE_DATABASE_URL,
    {},
    "DRILL_SOURCE_DATABASE_URL",
  );
  const restoreTarget = assertSafeRestoreTargetUrl(
    process.env.DRILL_TARGET_DATABASE_URL,
    {},
    "DRILL_TARGET_DATABASE_URL",
  );

  if (sourceTarget.rawUrl === restoreTarget.rawUrl) {
    throw new Error(
      "DRILL_SOURCE_DATABASE_URL e DRILL_TARGET_DATABASE_URL devem apontar para bancos diferentes.",
    );
  }

  console.log(`[drill-e2e] Origem sintética: ${sourceTarget.maskedUrl}`);
  console.log(`[drill-e2e] Destino descartável: ${restoreTarget.maskedUrl}`);

  const workDir = await createPrivateTempDir("garagem-drill-e2e-");
  const backupDir = path.join(workDir, "backups");
  const storageFixtureDir = path.join(workDir, "storage-fixture");

  try {
    // 1. Prepara dados sintéticos no banco de origem + arquivos dummy de storage.
    await resetPublicSchemaDisposable(sourceTarget.rawUrl);
    await runPsqlSql(sourceTarget.rawUrl, SYNTHETIC_SCHEMA_AND_DATA_SQL);

    await fs.mkdir(path.join(storageFixtureDir, "documentos"), { recursive: true });
    await fs.writeFile(
      path.join(storageFixtureDir, "documentos", "contrato-ficticio.txt"),
      "Documento ficticio para teste de backup e restore.\n",
      "utf8",
    );
    await fs.writeFile(
      path.join(storageFixtureDir, "documentos", "vistoria-ficticia.txt"),
      "Laudo sintetico placa ABC1D23.\n",
      "utf8",
    );

    const syntheticPassphrase = "chave-ficticia-para-teste-e2e-nao-usar-em-prod-2026";

    // 2. Executa o backup completo real (pg_dump + storage + gpg AES256 + sha256 + manifest).
    const backupConfig = loadBackupConfig({
      BACKUP_DATABASE_URL: sourceTarget.rawUrl,
      BACKUP_LOCAL_DIR: backupDir,
      BACKUP_CRYPTO_TOOL: "gpg",
      BACKUP_GPG_PASSPHRASE: syntheticPassphrase,
      BACKUP_STORAGE_LOCAL_DIR: storageFixtureDir,
      BACKUP_STORAGE_LOCAL_BUCKET_ID: "local:documentos-sinteticos",
      BACKUP_STORAGE_LOCAL_INCLUDE_IN_ARCHIVE: "true",
      BACKUP_RETENTION_DAILY: "7",
      BACKUP_RETENTION_WEEKLY: "4",
      BACKUP_RETENTION_MONTHLY: "6",
    });

    const backupOut = await runBackup(backupConfig, {
      dryRun: false,
      skipStorage: false,
      skipOffsite: true,
      skipRetention: false,
    });

    assert.equal(backupOut.manifest.database.tables.Vehicle, 2);
    assert.equal(backupOut.manifest.database.tables.Photo, 3);
    assert.equal(backupOut.manifest.database.tables.Testimonial, 2);
    assert.equal(backupOut.manifest.database.tables.Customer, 1);
    assert.equal(backupOut.manifest.database.tables.PurchasePolicyVersion, 1);
    assert.equal(backupOut.manifest.storage.totalObjects, 2);

    // 3. Executa o restore drill real no banco alvo descartável.
    const restoreConfig = loadRestoreConfig({
      RESTORE_DATABASE_URL: restoreTarget.rawUrl,
      BACKUP_LOCAL_DIR: backupDir,
      BACKUP_GPG_PASSPHRASE: syntheticPassphrase,
    });

    const drillOut = await runRestoreDrill(restoreConfig, {
      archivePath: backupOut.archivePath,
      resetPublic: true,
      allowRemoteDisasterRecovery: false,
    });

    assert.equal(drillOut.comparison.ok, true);
    assert.equal(drillOut.comparison.checkedTables, 5);
    assert.equal(drillOut.comparison.actualTotalRows, 9);

    // 4. Confirma que a trigger de imutabilidade também foi restaurada intacta!
    let triggerBlockedUpdate = false;
    try {
      await runPsqlSql(
        restoreTarget.rawUrl,
        `UPDATE public."PurchasePolicyVersion" SET notes = 'tentativa' WHERE id = 'pol_sintetico_1';`,
      );
    } catch {
      triggerBlockedUpdate = true;
    }
    assert.equal(
      triggerBlockedUpdate,
      true,
      "A trigger purchase_policy_immutable deve permanecer ativa após a restauração.",
    );

    // 5. Confirma que pacote adulterado é recusado pelo checksum SHA-256.
    const tamperedPath = path.join(workDir, "tampered.tar.gz.gpg");
    const rawArchive = await fs.readFile(backupOut.archivePath);
    rawArchive[rawArchive.length - 1] ^= 0xff;
    await fs.writeFile(tamperedPath, rawArchive);
    await fs.copyFile(backupOut.sha256Path, `${tamperedPath}.sha256`);

    await assert.rejects(
      () =>
        runRestoreDrill(restoreConfig, {
          archivePath: tamperedPath,
          resetPublic: false,
          allowRemoteDisasterRecovery: false,
        }),
      /FALHA DE INTEGRIDADE SHA-256/,
    );

    console.log("[drill-e2e] TODOS OS CENÁRIOS PASSARAM (backup, restore, trigger, anti-adulteração).");
  } finally {
    await secureRemoveDir(workDir);
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runEndToEndDrill().catch((err) => {
    console.error(`[drill-e2e] FALHOU: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
