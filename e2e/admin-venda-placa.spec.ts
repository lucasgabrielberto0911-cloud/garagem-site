import { test as base, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomInt, randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/");
const localDatabase =
  process.env.E2E_TEST === "1" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) &&
  ["/ci", "/garagem_e2e"].includes(database.pathname);

const db = new PrismaClient();

type PlateFixture = {
  adminId: string;
  customerId: string;
  vehicleWithoutPlateId: string;
  vehicleWithPlateId: string;
  withoutPlateModel: string;
  withPlateModel: string;
};

const test = base.extend<{ plateData: PlateFixture }>({
  plateData: async ({ page, context, baseURL }, run) => {
    const suffix = randomUUID().slice(0, 8);
    const email = `venda-placa-${suffix}@local.test`;
    const password = "venda-placa-local-123";
    const admin = await db.admin.create({
      data: {
        name: "Teste Placa na Venda",
        email,
        passwordHash: await bcrypt.hash(password, 4),
      },
    });
    const customer = await db.customer.create({
      data: {
        name: `Comprador Placa ${suffix}`,
        cpf: "52998224725",
        phone: `279${randomInt(10000000, 99999999)}`,
        address: "Rua Fictícia, 100, Linhares/ES",
      },
    });
    const withoutPlateModel = `Onix Sem Placa ${suffix}`;
    const withPlateModel = `Argo Com Placa ${suffix}`;
    const [vehicleWithoutPlate, vehicleWithPlate] = await Promise.all([
      db.vehicle.create({
        data: {
          brand: "Chevrolet",
          model: withoutPlateModel,
          year: 2022,
          yearModel: 2023,
          km: 34500,
          price: 68900,
          fuel: "Flex",
          transmission: "Manual",
          color: "Prata",
          plate: null,
        },
      }),
      db.vehicle.create({
        data: {
          brand: "Fiat",
          model: withPlateModel,
          year: 2022,
          yearModel: 2023,
          km: 25000,
          price: 62000,
          fuel: "Flex",
          transmission: "Manual",
          color: "Branco",
          plate: "XYZ9K88",
          plateEnd: "8",
        },
      }),
    ]);

    try {
      await page.route("**/fotos/**", (route) =>
        route.fulfill({
          path: "public/branding/placeholder-car.png",
          contentType: "image/png",
        }),
      );
      await page.route("**/*.supabase.co/storage/**", (route) => route.abort());
      await page.setExtraHTTPHeaders({
        "X-Forwarded-For": `198.19.${randomInt(256)}.${randomInt(1, 255)}`,
      });
      const login = await page.request.post("/api/auth/login", {
        data: { email, password },
      });
      expect(login.ok()).toBeTruthy();
      const cookie = login.headers()["set-cookie"].split(";")[0];
      await context.addCookies([
        {
          name: "session",
          value: cookie.slice("session=".length),
          url: baseURL!,
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);

      await run({
        adminId: admin.id,
        customerId: customer.id,
        vehicleWithoutPlateId: vehicleWithoutPlate.id,
        vehicleWithPlateId: vehicleWithPlate.id,
        withoutPlateModel,
        withPlateModel,
      });
    } finally {
      const ids = [vehicleWithoutPlate.id, vehicleWithPlate.id];
      const sales = await db.sale.findMany({
        where: { vehicleId: { in: ids } },
        select: { id: true },
      });
      if (sales.length) {
        await db.afterSaleTask.deleteMany({
          where: { saleId: { in: sales.map((s) => s.id) } },
        });
      }
      await db.sale.deleteMany({ where: { vehicleId: { in: ids } } });
      await db.commercialDocument.deleteMany({
        where: { vehicleId: { in: ids } },
      });
      await db.vehicleReservation.deleteMany({
        where: { vehicleId: { in: ids } },
      });
      await db.vehicle.deleteMany({ where: { id: { in: ids } } });
      await db.customer.delete({ where: { id: customer.id } });
      await db.adminAudit.deleteMany({ where: { adminId: admin.id } });
      await db.adminDraft.deleteMany({ where: { adminId: admin.id } });
      await db.admin.delete({ where: { id: admin.id } });
    }
  },
});

test.afterAll(async () => {
  await db.$disconnect();
});

test.describe("placa na venda quando veículo não tem placa cadastrada", () => {
  test.skip(!localDatabase, "Requer banco local de teste (E2E_TEST=1).");

  test("exibe campo só quando sem placa, valida, acompanha troca de carro, grava no cadastro e sai no contrato", async ({
    page,
    plateData,
  }, testInfo) => {
    await page.goto(
      `/admin/vendas/nova?veiculo=${plateData.vehicleWithoutPlateId}&cliente=${plateData.customerId}`,
    );

    const plateField = page.locator('[data-sale-field="plate"]');
    const formAlert = page.locator('p[role="alert"]');
    await expect(plateField).toBeVisible();

    // Sem placa: bloqueia avanço e foca o campo.
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(formAlert).toContainText(/placa do veículo/i);
    await expect(plateField).toBeFocused();

    // Placa inválida: bloqueia avanço.
    await plateField.fill("ABC12");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(formAlert).toContainText(/Placa do veículo inválida/i);

    // Preenche placa Mercosul em minúsculas com traço -> normaliza/formata.
    await plateField.fill("abc-1d23");
    await expect(plateField).toHaveValue("ABC1D23");

    if (
      process.env.CAPTURE_PLATE_SCREENSHOT &&
      testInfo.project.name === "desktop"
    ) {
      await page
        .locator('[data-sale-section="vehicle"]')
        .screenshot({ path: process.env.CAPTURE_PLATE_SCREENSHOT });
    }

    // Troca para carro COM placa -> campo de placa desaparece.
    const vehicleSearch = page.getByPlaceholder("Buscar veículo", {
      exact: true,
    });
    await vehicleSearch.click();
    await vehicleSearch.fill(plateData.withPlateModel);
    await page
      .getByRole("option", { name: new RegExp(plateData.withPlateModel) })
      .click();
    await expect(plateField).toHaveCount(0);

    // Volta para carro SEM placa -> campo reaparece limpo (não carrega placa anterior).
    await vehicleSearch.click();
    await vehicleSearch.fill(plateData.withoutPlateModel);
    await page
      .getByRole("option", { name: new RegExp(plateData.withoutPlateModel) })
      .click();
    await expect(plateField).toBeVisible();
    await expect(plateField).toHaveValue("");

    // Preenche placa válida e conclui a venda.
    await plateField.fill("abc-1d23");
    await page.getByRole("button", { name: "Continuar" }).click();

    // Etapa 2: Pagamento à vista/PIX.
    await page.getByRole("button", { name: "À vista/PIX" }).click();
    await page.getByRole("button", { name: /Usar o restante/i }).click();
    await page.getByRole("button", { name: "Continuar" }).click();

    // Etapa 3: Revisão mostra a placa informada.
    await expect(page.getByText(/Placa: ABC1D23/)).toBeVisible();
    await page
      .getByRole("button", { name: "Gerar contrato e registrar venda" })
      .click();

    await expect(
      page.getByRole("heading", { name: "Venda registrada" }),
    ).toBeVisible();

    const updatedVehicle = await db.vehicle.findUniqueOrThrow({
      where: { id: plateData.vehicleWithoutPlateId },
      select: { plate: true, plateEnd: true, status: true },
    });
    expect(updatedVehicle.status).toBe("vendido");
    expect(updatedVehicle.plate).toBe("ABC1D23");
    expect(updatedVehicle.plateEnd).toBe("3");

    const contract = await db.commercialDocument.findFirstOrThrow({
      where: {
        vehicleId: plateData.vehicleWithoutPlateId,
        kind: "contrato",
      },
      orderBy: { createdAt: "desc" },
    });
    expect((contract.snapshot as { plate?: string }).plate).toBe("ABC1D23");

    const pdfResponse = await page.request.get(
      `/api/admin/documentos/${contract.id}`,
    );
    expect(pdfResponse.ok()).toBeTruthy();
    const pdfDoc = await PDFDocument.load(await pdfResponse.body());
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  test("carro que já tem placa cadastrada não exibe campo novo na venda", async ({
    page,
    plateData,
  }) => {
    await page.goto(
      `/admin/vendas/nova?veiculo=${plateData.vehicleWithPlateId}&cliente=${plateData.customerId}`,
    );
    await expect(page.locator('[data-sale-field="chassis"]')).toBeVisible();
    await expect(page.locator('[data-sale-field="plate"]')).toHaveCount(0);
  });

  test("reemissão de contrato oferece campo de placa quando carro não tem placa, grava no cadastro e preserva histórico", async ({
    page,
    plateData,
  }) => {
    await db.vehicle.update({
      where: { id: plateData.vehicleWithoutPlateId },
      data: { status: "vendido", plate: null, plateEnd: null },
    });
    const sale = await db.sale.create({
      data: {
        vehicleId: plateData.vehicleWithoutPlateId,
        customerId: plateData.customerId,
        salePrice: 68900,
        paymentMethod: "À vista/PIX",
        saleDate: new Date(),
      },
    });
    const oldContract = await db.commercialDocument.create({
      data: {
        vehicleId: plateData.vehicleWithoutPlateId,
        kind: "contrato",
        snapshot: {
          customer: "Comprador Placa",
          customerId: plateData.customerId,
          cpf: "52998224725",
          phone: "27999991234",
          vehicle: `Chevrolet ${plateData.withoutPlateModel}`,
          plate: "",
          total: 68900,
          amount: 68900,
          payment: "À vista/PIX",
          payments: [{ method: "pix", amount: 68900 }],
          conditions: "",
          seller: "Garagem",
          date: new Date(Date.now() - 60_000).toISOString(),
          saleId: sale.id,
        },
      },
    });

    await page.goto(`/admin/vendas?venda=${sale.id}`);
    const contractDetails = page.locator("details#contrato");
    await contractDetails.locator("summary").click();

    const plateInput = contractDetails.locator('input[name="plate"]');
    await expect(plateInput).toBeVisible();
    await plateInput.fill("abc-1234");
    await expect(plateInput).toHaveValue("ABC-1234");

    await contractDetails
      .getByRole("button", { name: "Emitir nova versão do contrato", exact: true })
      .click();

    await expect(contractDetails).toContainText("Operação registrada.");
    await expect(plateInput).toHaveCount(0);

    const updatedVehicle = await db.vehicle.findUniqueOrThrow({
      where: { id: plateData.vehicleWithoutPlateId },
      select: { plate: true, plateEnd: true },
    });
    expect(updatedVehicle.plate).toBe("ABC1234");
    expect(updatedVehicle.plateEnd).toBe("4");

    const docs = await db.commercialDocument.findMany({
      where: { vehicleId: plateData.vehicleWithoutPlateId, kind: "contrato" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    expect(docs).toHaveLength(2);
    expect(docs[0].id).toBe(oldContract.id);
    expect((docs[0].snapshot as { plate?: string }).plate).toBe("");
    expect((docs[1].snapshot as { plate?: string }).plate).toBe("ABC1234");
  });
});
