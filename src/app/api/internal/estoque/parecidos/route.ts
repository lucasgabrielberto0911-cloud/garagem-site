import { NextResponse } from "next/server";
import { AiError, aiFailureText } from "@/lib/admin-ai/nvidia-client";
import {
  INTERNAL_NO_STORE_HEADERS,
  hasValidClawBearerAuth,
  internalUnauthorizedResponse,
} from "@/lib/internal-auth";
import {
  SimilarVehiclesInputError,
  SimilarVehiclesNotFoundError,
  findSimilarPublicVehicles,
} from "@/lib/internal-similar-vehicles";

export async function POST(request: Request) {
  if (!hasValidClawBearerAuth(request)) {
    return internalUnauthorizedResponse();
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "JSON inválido." },
      { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }

  try {
    const result = await findSimilarPublicVehicles(body);
    return NextResponse.json(result, {
      status: 200,
      headers: INTERNAL_NO_STORE_HEADERS,
    });
  } catch (error) {
    if (error instanceof SimilarVehiclesInputError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    if (error instanceof SimilarVehiclesNotFoundError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 404, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    if (error instanceof AiError) {
      return NextResponse.json(
        {
          ok: false,
          error: `Busca de veículos parecidos indisponível no momento (${aiFailureText(error.failure, error.status)}).`,
        },
        { status: 503, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    console.error("[internal/estoque/parecidos] falha ao buscar veículos parecidos.");
    return NextResponse.json(
      {
        ok: false,
        error: "Busca de veículos parecidos indisponível no momento.",
      },
      { status: 503, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }
}
