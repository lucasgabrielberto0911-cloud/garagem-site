/**
 * Busca interna de veículos do estoque do admin (inclui em preparação, reservado e vendido)
 * para o Claw identificar o carro antes de lançar um gasto.
 * Nunca retorna placa, chassi, RENAVAM, CPF, nome de dono ou preço de compra.
 */
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import {
  INTERNAL_NO_STORE_HEADERS,
  hasValidClawGastosAuth,
  internalUnauthorizedResponse,
} from "@/lib/internal-auth";
import {
  ClawGastosInputError,
  searchVehiclesForClawCost,
} from "@/lib/internal-claw-gastos";
import { checkClawGastosRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const ip = clientIp(request.headers) ?? "unknown";
  const limit = await checkClawGastosRateLimit(ip);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: "Muitas tentativas. Aguarde antes de tentar novamente." },
      {
        status: 429,
        headers: {
          ...INTERNAL_NO_STORE_HEADERS,
          "Retry-After": String(limit.retryAfterSec ?? 60),
        },
      },
    );
  }

  if (!hasValidClawGastosAuth(request)) {
    return internalUnauthorizedResponse();
  }

  const url = new URL(request.url);
  const query = url.searchParams.get("q");

  try {
    const vehicles = await searchVehiclesForClawCost(query);
    return NextResponse.json(
      { ok: true, vehicles },
      { status: 200, headers: INTERNAL_NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof ClawGastosInputError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    console.error("[internal/gastos/veiculos] erro_busca");
    return NextResponse.json(
      { ok: false, error: "Não foi possível buscar veículos." },
      { status: 500, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }
}
