import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { loadBackupConfig, loadRestoreConfig } from "./lib/config";
import {
  assertSafeTarEntries,
  computeFileSha256,
  createPrivateTempDir,
  createTarGzArchive,
  decryptFile,
  encryptFile,
  extractTarGzSafely,
  secureRemoveDir,
  summarizeDirectoryObjects,
  verifySha256Match,
} from "./lib/crypto";
import {
  assertBackupSourceUrl,
  assertSafeRestoreTargetUrl,
  isLocalDisposableHost,
  isSupabaseHost,
} from "./lib/guard";
import {
  compareManifestWithRestore,
  formatSha256File,
  parseManifest,
  parseSha256File,
  type BackupManifest,
} from "./lib/manifest";
import {
  maskDatabaseUrl,
  maskSecrets,
  parsePgConnectionEnv,
} from "./lib/mask";
import {
  buildBackupFileName,
  getSidecarFileNames,
  getUtcIsoWeekKey,
  parseBackupFileName,
  planRetention,
} from "./lib/retention";

describe("mask.ts — mascaramento de credenciais e parsing PG*", () => {
  it("mascara senha em URL Postgres mantendo host, porta e banco", () => {
    const masked = maskDatabaseUrl(
      "postgresql://backup_ro:SenhaSuperSecreta!99@db.exemplo-ficticio.supabase.co:5432/postgres?sslmode=require&token=abc123",
    );
    assert.equal(
      masked,
      "postgresql://backup_ro:***@db.exemplo-ficticio.supabase.co:5432/postgres?sslmode=require&token=***",
    );
    assert.ok(!masked.includes("SenhaSuperSecreta"));
    assert.ok(!masked.includes("abc123"));
  });

  it("nunca vaza URL malformada contendo senha", () => {
    const masked = maskDatabaseUrl("postgresql://user:segredo-bruto@host invalido");
    assert.equal(masked, "<url-invalida-mascarada>");
    assert.ok(!masked.includes("segredo-bruto"));
  });

  it("mascara segredos conhecidos com caracteres especiais de regex e padrões de log", () => {
    const secret = "s3cr3t$+*?(ficticio)";
    const text =
      `Falha ao conectar postgresql://u:outraSenha@host:5432/db com ${secret} ` +
      "Authorization: Bearer tok_ficticio_123456789 e BACKUP_GPG_PASSPHRASE=minha-frase-secreta";
    const masked = maskSecrets(text, [secret]);

    assert.ok(!masked.includes(secret));
    assert.ok(!masked.includes("outraSenha"));
    assert.ok(!masked.includes("tok_ficticio_123456789"));
    assert.ok(!masked.includes("minha-frase-secreta"));
    assert.ok(masked.includes("postgresql://u:***@host:5432/db"));
    assert.ok(masked.includes("Bearer ***"));
    assert.ok(masked.includes("BACKUP_GPG_PASSPHRASE=***"));
  });

  it("extrai variáveis PG* sem precisar passar senha em argv", () => {
    const pg = parsePgConnectionEnv(
      "postgresql://leitura:Minha%23Senha@127.0.0.1:5433/garagem_local?sslmode=prefer",
    );
    assert.deepEqual(pg, {
      PGHOST: "127.0.0.1",
      PGPORT: "5433",
      PGUSER: "leitura",
      PGDATABASE: "garagem_local",
      PGPASSWORD: "Minha#Senha",
      PGSSLMODE: "prefer",
    });
  });

  it("rejeita protocolo diferente de postgres://", () => {
    assert.throws(
      () => parsePgConnectionEnv("https://exemplo.invalid/db"),
      /Protocolo inválido/,
    );
  });
});

describe("guard.ts — proteção anti-produção e validação de URLs", () => {
  it("identifica hosts Supabase e hosts locais descartáveis", () => {
    assert.equal(isSupabaseHost("db.projficticio.supabase.co"), true);
    assert.equal(isSupabaseHost("aws-0-sa-east-1.pooler.supabase.com"), true);
    assert.equal(isSupabaseHost("127.0.0.1"), false);
    assert.equal(isLocalDisposableHost("127.0.0.1"), true);
    assert.equal(isLocalDisposableHost("localhost"), true);
    assert.equal(isLocalDisposableHost("::1"), true);
    assert.equal(isLocalDisposableHost("postgres"), true);
    assert.equal(isLocalDisposableHost("db.projficticio.supabase.co"), false);
  });

  it("recusa Transaction Pooler (porta 6543 ou pgbouncer=true) no dump", () => {
    assert.throws(
      () =>
        assertBackupSourceUrl(
          "postgresql://postgres.ref:senha@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true",
        ),
      /Transaction Pooler/,
    );

    const ok = assertBackupSourceUrl(
      "postgresql://postgres:senha@db.projficticio.supabase.co:5432/postgres?sslmode=require",
    );
    assert.equal(ok.port, "5432");
    assert.ok(!ok.maskedUrl.includes("senha"));
  });

  it("recusa restauração em cima de Supabase ou host remoto no modo padrão (drill)", () => {
    assert.throws(
      () =>
        assertSafeRestoreTargetUrl(
          "postgresql://postgres:senha@db.projficticio.supabase.co:5432/postgres",
        ),
      /BLOQUEIO DE SEGURANÇA/,
    );

    assert.throws(
      () =>
        assertSafeRestoreTargetUrl(
          "postgresql://postgres:senha@aws-0-sa-east-1.pooler.supabase.com:5432/postgres",
        ),
      /BLOQUEIO DE SEGURANÇA/,
    );

    assert.throws(
      () =>
        assertSafeRestoreTargetUrl(
          "postgresql://postgres:senha@banco-externo.exemplo.invalid:5432/prod",
        ),
      /BLOQUEIO DE SEGURANÇA/,
    );
  });

  it("aceita Postgres local descartável no restore-drill", () => {
    const target = assertSafeRestoreTargetUrl(
      "postgresql://postgres:postgres@127.0.0.1:5432/drill_db",
    );
    assert.equal(target.hostname, "127.0.0.1");
    assert.equal(target.database, "drill_db");
  });

  it("bloqueia PRODUCTION_PROJECT_REF e PRODUCTION_DB_HOSTS mesmo em modo DR remoto", () => {
    assert.throws(
      () =>
        assertSafeRestoreTargetUrl(
          "postgresql://postgres.prodref123:senha@aws-0-sa-east-1.pooler.supabase.com:5432/postgres",
          {
            productionProjectRef: "prodref123",
            allowRemoteDisasterRecovery: true,
            confirmDisasterRecoveryHost: "aws-0-sa-east-1.pooler.supabase.com",
          },
        ),
      /referencia o projeto de produção/,
    );

    assert.throws(
      () =>
        assertSafeRestoreTargetUrl(
          "postgresql://postgres:senha@db.prodref123.supabase.co:5432/postgres",
          {
            productionHosts: ["db.prodref123.supabase.co"],
            allowRemoteDisasterRecovery: true,
            confirmDisasterRecoveryHost: "db.prodref123.supabase.co",
          },
        ),
      /PRODUCTION_DB_HOSTS/,
    );
  });

  it("permite modo DR remoto apenas para projeto NOVO com confirmação exata do hostname", () => {
    assert.throws(
      () =>
        assertSafeRestoreTargetUrl(
          "postgresql://postgres:senha@db.novoprojeto.supabase.co:5432/postgres",
          {
            productionProjectRef: "prodref123",
            allowRemoteDisasterRecovery: true,
            confirmDisasterRecoveryHost: "host-errado.supabase.co",
          },
        ),
      /--confirm-host/,
    );

    const ok = assertSafeRestoreTargetUrl(
      "postgresql://postgres:senha@db.novoprojeto.supabase.co:5432/postgres",
      {
        productionProjectRef: "prodref123",
        allowRemoteDisasterRecovery: true,
        confirmDisasterRecoveryHost: "db.novoprojeto.supabase.co",
      },
    );
    assert.equal(ok.hostname, "db.novoprojeto.supabase.co");
  });
});

describe("config.ts — validação fail-closed de variáveis de ambiente", () => {
  it("falha fechado quando faltam variáveis obrigatórias", () => {
    assert.throws(() => loadBackupConfig({}), /BACKUP_DATABASE_URL/);

    assert.throws(
      () =>
        loadBackupConfig({
          BACKUP_DATABASE_URL: "postgresql://postgres:senha@127.0.0.1:5432/db",
        }),
      /BACKUP_LOCAL_DIR/,
    );

    assert.throws(
      () =>
        loadBackupConfig({
          BACKUP_DATABASE_URL: "postgresql://postgres:senha@127.0.0.1:5432/db",
          BACKUP_LOCAL_DIR: "/tmp/backups",
          BACKUP_CRYPTO_TOOL: "age",
        }),
      /BACKUP_AGE_RECIPIENT/,
    );
  });

  it("rejeita chave age malformada e passphrase GPG curta", () => {
    assert.throws(
      () =>
        loadBackupConfig({
          BACKUP_DATABASE_URL: "postgresql://postgres:senha@127.0.0.1:5432/db",
          BACKUP_LOCAL_DIR: "/tmp/backups",
          BACKUP_CRYPTO_TOOL: "age",
          BACKUP_AGE_RECIPIENT: "chave-invalida",
        }),
      /BACKUP_AGE_RECIPIENT inválido/,
    );

    assert.throws(
      () =>
        loadBackupConfig({
          BACKUP_DATABASE_URL: "postgresql://postgres:senha@127.0.0.1:5432/db",
          BACKUP_LOCAL_DIR: "/tmp/backups",
          BACKUP_CRYPTO_TOOL: "gpg",
          BACKUP_GPG_PASSPHRASE: "curta123",
        }),
      /mínimo 16 caracteres/,
    );
  });

  it("falha fechado se R2 ou Supabase Storage estiverem ativados sem credenciais", () => {
    assert.throws(
      () =>
        loadBackupConfig({
          BACKUP_DATABASE_URL: "postgresql://postgres:senha@127.0.0.1:5432/db",
          BACKUP_LOCAL_DIR: "/tmp/backups",
          BACKUP_CRYPTO_TOOL: "age",
          BACKUP_AGE_RECIPIENT: "age1ficticiopublickey00000000000000000000000000000000000000",
          BACKUP_R2_ENABLED: "1",
        }),
      /BACKUP_R2_ACCOUNT_ID/,
    );

    assert.throws(
      () =>
        loadBackupConfig({
          BACKUP_DATABASE_URL: "postgresql://postgres:senha@127.0.0.1:5432/db",
          BACKUP_LOCAL_DIR: "/tmp/backups",
          BACKUP_CRYPTO_TOOL: "age",
          BACKUP_AGE_RECIPIENT: "age1ficticiopublickey00000000000000000000000000000000000000",
          BACKUP_SUPABASE_STORAGE_BUCKETS: "documentos",
        }),
      /BACKUP_SUPABASE_S3_ENDPOINT/,
    );
  });

  it("carrega config completa e inclui todos os segredos em secretsToMask", () => {
    const cfg = loadBackupConfig({
      BACKUP_DATABASE_URL: "postgresql://backup_ro:DbPassFicticia!@127.0.0.1:5432/db",
      BACKUP_LOCAL_DIR: "/tmp/backups-garagem",
      BACKUP_CRYPTO_TOOL: "gpg",
      BACKUP_GPG_PASSPHRASE: "frase-ficticia-longa-para-teste-unit-2026",
      BACKUP_R2_ENABLED: "1",
      BACKUP_R2_ACCOUNT_ID: "acc_ficticio",
      BACKUP_R2_ACCESS_KEY_ID: "r2_ak_ficticio",
      BACKUP_R2_SECRET_ACCESS_KEY: "r2_sk_ficticio_secreto",
      BACKUP_R2_BUCKET: "garagem-estoque",
      BACKUP_R2_LOCAL_MIRROR_DIR: "/tmp/r2-mirror",
      BACKUP_RETENTION_DAILY: "10",
      BACKUP_RETENTION_WEEKLY: "5",
      BACKUP_RETENTION_MONTHLY: "12",
    });

    assert.equal(cfg.retention.daily, 10);
    assert.equal(cfg.retention.weekly, 5);
    assert.equal(cfg.retention.monthly, 12);
    assert.ok(cfg.secretsToMask.includes("DbPassFicticia!"));
    assert.ok(cfg.secretsToMask.includes("frase-ficticia-longa-para-teste-unit-2026"));
    assert.ok(cfg.secretsToMask.includes("r2_sk_ficticio_secreto"));
  });

  it("loadRestoreConfig aplica bloqueio anti-produção via env", () => {
    assert.throws(
      () =>
        loadRestoreConfig({
          RESTORE_DATABASE_URL: "postgresql://postgres:x@db.abc.supabase.co:5432/postgres",
        }),
      /BLOQUEIO DE SEGURANÇA/,
    );

    const ok = loadRestoreConfig({
      RESTORE_DATABASE_URL: "postgresql://postgres:x@127.0.0.1:5432/drill",
      BACKUP_GPG_PASSPHRASE: "frase-ficticia-longa-para-teste-unit-2026",
    });
    assert.equal(ok.database.hostname, "127.0.0.1");
    assert.ok(ok.secretsToMask.includes("frase-ficticia-longa-para-teste-unit-2026"));
  });
});

describe("manifest.ts — parsing, validação, comparação e SHA-256", () => {
  const sampleManifest: BackupManifest = {
    version: 1,
    project: "garagem-site",
    createdAt: "2026-12-02T05:30:00.000Z",
    archiveFileName: "garagem-backup-20261202T053000Z.tar.gz.age",
    archiveSha256: "a".repeat(64),
    archiveSizeBytes: 123456,
    cryptoTool: "age",
    database: {
      engine: "pg_dump",
      schemasIncluded: ["public"],
      schemasExcluded: ["auth", "storage"],
      rolesIncluded: false,
      dumpFiles: ["schema.sql", "data.sql"],
      tables: {
        Vehicle: 42,
        Photo: 310,
        Testimonial: 18,
        Customer: 95,
      },
      totalRows: 465,
    },
    storage: {
      buckets: [
        {
          bucketId: "r2:garagem-estoque",
          source: "r2",
          objectCount: 620,
          totalBytes: 45_000_000,
          includedInArchive: false,
        },
        {
          bucketId: "supabase:documentos",
          source: "supabase-s3",
          objectCount: 15,
          totalBytes: 3_200_000,
          includedInArchive: true,
        },
      ],
      totalObjects: 635,
      totalBytes: 48_200_000,
    },
    retentionPolicy: { daily: 7, weekly: 4, monthly: 6 },
  };

  it("faz round-trip de JSON e rejeita manifestos corrompidos", () => {
    const parsed = parseManifest(JSON.stringify(sampleManifest));
    assert.deepEqual(parsed, sampleManifest);

    assert.throws(() => parseManifest("{invalido"), /Manifesto JSON inválido/);
    assert.throws(
      () => parseManifest(JSON.stringify({ ...sampleManifest, version: 2 })),
      /versão não suportada/,
    );
    assert.throws(
      () => parseManifest(JSON.stringify({ ...sampleManifest, archiveSha256: "abc" })),
      /64 dígitos/,
    );
  });

  it("aprova comparação quando tabelas e storage batem 100%", () => {
    const result = compareManifestWithRestore(sampleManifest, {
      tables: { Vehicle: 42, Photo: 310, Testimonial: 18, Customer: 95 },
      storageBuckets: [
        {
          bucketId: "supabase:documentos",
          objectCount: 15,
          totalBytes: 3_200_000,
        },
      ],
    });
    assert.equal(result.ok, true);
    assert.equal(result.checkedTables, 4);
    assert.equal(result.actualTotalRows, 465);
    assert.deepEqual(result.tableDiffs, []);
    assert.deepEqual(result.storageDiffs, []);
  });

  it("detecta divergência de linhas, tabela faltante, extra e divergência no storage", () => {
    const result = compareManifestWithRestore(sampleManifest, {
      tables: {
        Vehicle: 41, // faltou 1
        Photo: 310,
        // Testimonial faltando!
        Customer: 95,
        TabelaExtra: 3,
      },
      storageBuckets: [
        {
          bucketId: "supabase:documentos",
          objectCount: 14,
          totalBytes: 3_000_000,
        },
      ],
    });
    assert.equal(result.ok, false);
    assert.equal(result.tableDiffs.length, 3);
    assert.deepEqual(
      result.tableDiffs.map((d) => `${d.table}:${d.reason}`),
      ["TabelaExtra:extra", "Testimonial:missing", "Vehicle:count_mismatch"],
    );
    assert.equal(result.storageDiffs.length, 1);
    assert.equal(result.storageDiffs[0].bucketId, "supabase:documentos");
  });

  it("formata e interpreta arquivo .sha256 compatível com sha256sum", () => {
    const hash = "0123456789abcdef".repeat(4);
    const content = formatSha256File(hash, "garagem-backup-20261202T053000Z.tar.gz.age");
    const parsed = parseSha256File(content);
    assert.equal(parsed.hash, hash);
    assert.equal(parsed.fileName, "garagem-backup-20261202T053000Z.tar.gz.age");
  });
});

describe("retention.ts — política GFS (diário, semanal, mensal)", () => {
  it("mantém 7 diários, 4 semanais e 6 mensais e poda excedentes", () => {
    // Gera 220 dias consecutivos de backups (mais de 7 meses) até 2026-12-02.
    const files: string[] = [];
    const baseUtc = Date.UTC(2026, 11, 2, 5, 30, 0); // 2026-12-02T05:30:00Z
    for (let i = 0; i < 220; i++) {
      const date = new Date(baseUtc - i * 86_400_000);
      files.push(buildBackupFileName(date, "age"));
    }
    // Adiciona arquivos que devem ser ignorados pela retenção.
    files.push("README.txt", "garagem-backup-20261202T053000Z.tar.gz.age.sha256");

    const plan = planRetention(files, { daily: 7, weekly: 4, monthly: 6 });

    assert.deepEqual(plan.ignored, [
      "README.txt",
      "garagem-backup-20261202T053000Z.tar.gz.age.sha256",
    ]);

    const dailyCount = plan.keep.filter((d) => d.reasons.includes("daily")).length;
    const weeklyCount = plan.keep.filter((d) => d.reasons.includes("weekly")).length;
    const monthlyCount = plan.keep.filter((d) => d.reasons.includes("monthly")).length;

    assert.equal(dailyCount, 7);
    assert.equal(weeklyCount, 4);
    assert.equal(monthlyCount, 6);
    assert.ok(plan.keep[0].reasons.includes("latest"));
    assert.equal(plan.keep.length + plan.prune.length, 220);
    assert.ok(plan.prune.length > 200);
  });

  it("nunca apaga o backup mais recente e deduplica vários backups no mesmo dia", () => {
    const f1 = buildBackupFileName(new Date("2026-12-02T03:00:00Z"), "gpg");
    const f2 = buildBackupFileName(new Date("2026-12-02T06:00:00Z"), "gpg");
    const plan = planRetention([f1, f2], { daily: 1, weekly: 0, monthly: 0 });

    assert.equal(plan.keep.length, 1);
    assert.equal(plan.keep[0].fileName, f2);
    assert.equal(plan.prune.length, 1);
    assert.equal(plan.prune[0].fileName, f1);

    const zeroPlan = planRetention([f1], { daily: 0, weekly: 0, monthly: 0 });
    assert.equal(zeroPlan.keep.length, 1);
    assert.deepEqual(zeroPlan.keep[0].reasons, ["latest"]);
  });

  it("faz parsing de nomes, sidecars e semana ISO corretamente", () => {
    const name = "garagem-backup-20261202T053000Z.tar.gz.age";
    const parsed = parseBackupFileName(name);
    assert.ok(parsed);
    assert.equal(parsed.ext, "age");
    assert.equal(parsed.timestamp.toISOString(), "2026-12-02T05:30:00.000Z");
    assert.equal(parseBackupFileName("arquivo-qualquer.tar.gz"), null);
    assert.deepEqual(getSidecarFileNames(name), [
      `${name}.sha256`,
      `${name}.manifest.json`,
    ]);
    assert.equal(getUtcIsoWeekKey(new Date("2026-01-01T00:00:00Z")), "2026-W01");
  });
});

describe("crypto.ts — proteção tar, criptografia real GPG AES-256 e SHA-256", () => {
  it("bloqueia path traversal em listagens de tar", () => {
    assert.doesNotThrow(() =>
      assertSafeTarEntries(["schema.sql", "data.sql", "storage/doc-1.pdf"]),
    );
    assert.throws(() => assertSafeTarEntries(["../fora.sql"]), /path traversal/);
    assert.throws(() => assertSafeTarEntries(["/etc/passwd"]), /path traversal/);
    assert.throws(() => assertSafeTarEntries(["a/../../b.sql"]), /path traversal/);
    assert.throws(() => assertSafeTarEntries(["C:\\Windows\\win.ini"]), /path traversal/);
  });

  it("executa ciclo real completo: tar.gz → gpg AES256 → sha256 → anti-adulteração → decrypt → extract", async () => {
    const workDir = await createPrivateTempDir("garagem-crypto-test-");
    const srcDir = path.join(workDir, "src");
    const extractDir = path.join(workDir, "extracted");
    const passphrase = "passphrase-ficticia-teste-crypto-2026-garagem";

    try {
      await fs.mkdir(path.join(srcDir, "storage"), { recursive: true });
      await fs.writeFile(
        path.join(srcDir, "schema.sql"),
        'CREATE TABLE "Vehicle" (id text PRIMARY KEY);\n',
        "utf8",
      );
      await fs.writeFile(
        path.join(srcDir, "data.sql"),
        "-- Dados ficticios: placa ABC1D23\n",
        "utf8",
      );
      await fs.writeFile(
        path.join(srcDir, "storage", "doc-ficticio.txt"),
        "Comprovante ficticio 001\n",
        "utf8",
      );

      const tarPath = path.join(workDir, "payload.tar.gz");
      const encPath = path.join(workDir, "garagem-backup-20261202T053000Z.tar.gz.gpg");
      const decTarPath = path.join(workDir, "decrypted.tar.gz");

      await createTarGzArchive(srcDir, ["schema.sql", "data.sql", "storage"], tarPath);
      await encryptFile({
        tool: "gpg",
        inputPath: tarPath,
        outputPath: encPath,
        gpgPassphrase: passphrase,
        secretsToMask: [passphrase],
      });

      // Arquivo criptografado não pode conter texto em claro do SQL.
      const encryptedBytes = await fs.readFile(encPath);
      assert.ok(!encryptedBytes.toString("latin1").includes("ABC1D23"));

      const sha = await computeFileSha256(encPath);
      assert.equal(sha.length, 64);
      assert.equal(verifySha256Match(sha, sha), true);
      assert.equal(verifySha256Match(sha, "0".repeat(64)), false);

      // Senha errada deve falhar na descriptografia.
      await assert.rejects(() =>
        decryptFile({
          tool: "gpg",
          inputPath: encPath,
          outputPath: decTarPath,
          gpgPassphrase: "senha-errada-ficticia-0000",
          secretsToMask: [passphrase, "senha-errada-ficticia-0000"],
        }),
      );

      // Descriptografia válida + extração segura.
      await decryptFile({
        tool: "gpg",
        inputPath: encPath,
        outputPath: decTarPath,
        gpgPassphrase: passphrase,
        secretsToMask: [passphrase],
      });

      const entries = await extractTarGzSafely(decTarPath, extractDir);
      assert.ok(entries.includes("schema.sql"));
      assert.ok(entries.includes("data.sql"));

      const restoredData = await fs.readFile(path.join(extractDir, "data.sql"), "utf8");
      assert.ok(restoredData.includes("ABC1D23"));

      const storageSummary = await summarizeDirectoryObjects(
        path.join(extractDir, "storage"),
      );
      assert.equal(storageSummary.objectCount, 1);
      assert.equal(storageSummary.totalBytes, Buffer.byteLength("Comprovante ficticio 001\n"));
    } finally {
      await secureRemoveDir(workDir);
    }

    // Confirma que a limpeza segura removeu o diretório temporário.
    const exists = await fs
      .stat(workDir)
      .then(() => true)
      .catch(() => false);
    assert.equal(exists, false);
  });
});
