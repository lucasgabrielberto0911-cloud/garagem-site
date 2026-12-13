import { NextResponse } from "next/server";
import {
  extractPainelLojaToken,
  verifyPainelLojaToken,
} from "@/lib/painel-loja";
import { getPainelLojaData } from "@/lib/painel-loja-data";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

/**
 * Rota somente leitura de agregados da loja para o aplicativo nativo do monitor.
 * Exige o token configurado em `PAINEL_LOJA_TOKEN` via `Authorization: Bearer ...`
 * ou `X-Painel-Token`. Nunca retorna PII, placa, cliente ou preço de compra.
 */
export async function GET(request: Request) {
  const expectedToken = process.env.PAINEL_LOJA_TOKEN?.trim() ?? "";
  if (!expectedToken) {
    return NextResponse.json(
      { error: "Painel da loja desativado." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const providedToken = extractPainelLojaToken(request.headers);
  if (!verifyPainelLojaToken(providedToken, expectedToken)) {
    return NextResponse.json(
      { error: "Não autorizado." },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const payload = await getPainelLojaData();
    return NextResponse.json(payload, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar os indicadores da loja." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
