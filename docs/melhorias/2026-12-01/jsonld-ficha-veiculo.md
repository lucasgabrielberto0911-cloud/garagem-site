# JSON-LD da ficha: garantia, carroceria, condição, disponibilidade e vendido sem preço

Pesquisa de 2 de dezembro de 2026. Nenhum arquivo de código, teste, layout ou texto do site foi alterado. O JSON-LD que está no ar continua o de `main`.

A ficha (`/estoque/[id]`) já publica um `Car` ou `Motorcycle` com oferta. Condição de seminovo, quilometragem, preço quando o carro está à venda e omissão de preço quando está vendido já são válidos no [validador do Schema.org](https://validator.schema.org/). O que o Google ainda trata como resultado enriquecido de produto não é o antigo “Vehicle listing” (aposentado em 2025): é o [product snippet](https://developers.google.com/search/docs/appearance/structured-data/product-snippet), e esse caminho exige o tipo `Product` junto de `Car`.

## Como a ficha marca o veículo hoje

O HTML sai de `vehicleJsonLd` em `src/lib/seo.ts`, chamado em `src/app/(vehicle)/estoque/[id]/page.tsx` (por volta da linha 305). O tipo é `Car` ou, se `category === "moto"`, `Motorcycle`. Os dois herdam `Vehicle` e `Product` no Schema.org, mas o Google não trata `Car` sozinho como `Product` (detalhe na prioridade 1).

| Campo | O que o código emite | Onde |
| --- | --- | --- |
| Condição | `https://schema.org/UsedCondition` no veículo e na oferta | `vehicleJsonLd`, oferta e também a lista do estoque |
| Disponibilidade | `InStock` só se `status === "disponivel"`; qualquer outro status vira `OutOfStock` | `vehicleAvailabilityUrl` |
| Preço | `price` e `priceCurrency: "BRL"` só quando não está vendido nem aguardando entrega e o preço é finito e maior que zero | `hasPublishablePrice` + `isSoldOrAwaitingDelivery` |
| Vendido | Oferta permanece, sem `price`, sem `priceCurrency` e sem `priceValidUntil` | testes em `src/lib/seo.test.ts` |
| Quilometragem | `mileageFromOdometer` com `unitCode: "KMT"` | mesmo bloco |
| Identificação | `name`, `brand`, `model`, `vehicleModelDate`, `productionDate`, `sku` = id do veículo, URL canônica, `@id` com `#veiculo` | mesmo bloco |
| Ficha técnica | cor, combustível, câmbio (`Manual`, `Automático`, `CVT` ou `Xtronic`), motor, portas e versão, só quando o dado existe e passa na limpeza | mesmo bloco |
| Fotos | URLs públicas em `image`, sem duplicar | mesmo bloco |
| Vendedor | `AutoDealer` com o mesmo `@id` da loja (`/#loja`), nome Garagem, WhatsApp, Linhares/ES e área atendida | mesmo bloco |
| Garantia | não entra | o texto visível está em `src/lib/vehicle-conditions.ts` |
| Carroceria (`bodyType`) | não entra | a classificação já existe para o catálogo da Meta em `CATALOG_BODY_RULES` |
| Placa, chassi, RENAVAM, CPF, telefone de cliente, FIPE, parcela | removidos da descrição e nunca viram propriedade | `sanitizeVehicleJsonLdDescription` |

A ficha vendida e a que aguarda entrega levam `noindex, follow` em `buildVehicleFichaMetadata` (`src/lib/vehicle-seo.ts`). O preço some do título, da descrição, do card, do WhatsApp e do JSON-LD. Isso continua obrigatório.

## O que já está bom e é válido

Validei no [Schema.org Validator](https://validator.schema.org/) um JSON-LD sintético com a forma que `vehicleJsonLd` emite hoje para um vendido: `Car`, `UsedCondition` no veículo e na oferta, `mileageFromOdometer` em `KMT` e `Offer` com `OutOfStock` e URL, sem preço. Resposta: 0 erros e 0 avisos. O Schema.org não exige preço para uma oferta existir; a [definição de Offer](https://schema.org/Offer) trata `price` como propriedade, não como obrigação do tipo.

O mesmo vale, no código e nos testes, para o disponível:

- Preço numérico e moeda `BRL` só quando o anúncio mostra preço.
- Preço 0, negativo, `NaN` ou infinito não publica oferta monetária (`hasPublishablePrice`).
- `priceValidUntil` não é inventado. A pesquisa de 19/10/2026 já tinha tirado um prazo de 30 dias que não existia no cadastro (`docs/pesquisas/2026-10-19-seo-fichas.md`).
- `itemCondition` é `UsedCondition` nos dois lugares. Seminovo é usado. O Google lista exatamente esse URL entre os valores de condição do [product snippet](https://developers.google.com/search/docs/appearance/structured-data/product-snippet) e do [merchant listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing). Repetir o mesmo valor no veículo e na oferta não é “mais de um valor”: a regra do Google é não misturar `NewCondition` com `UsedCondition`.
- `InStock` no disponível bate com o anúncio à venda. `OutOfStock` no reservado bate com o selo “Reservado” e com o fato de o carro não estar livre para qualquer comprador. Os dois URLs estão na lista que o Google aceita.
- `KMT` é o código UN/CEFACT de quilômetro. O site mostra km, não milha.
- O câmbio sai como texto em português, que é o que a ficha mostra. `vehicleTransmission` aceita texto ([Vehicle](https://schema.org/Vehicle)).
- A descrição passa por um filtro que corta placa, chassi, RENAVAM, CPF, telefone, parcela e “FIPE”. Isso está alinhado com a regra de não mandar esses dados a lugar nenhum público.
- Não há `aggregateRating` nem `review` no veículo. As estrelas ficam no JSON-LD da loja, com depoimento real. Colar a nota da loja no carro violaria a [política de review snippet](https://developers.google.com/search/docs/appearance/structured-data/review-snippet): a avaliação tem de ser daquele item, visível naquela página.
- O `sku` é o id do veículo, sem espaço. O Google pede isso para merchant listing.

O e2e `e2e/seo-fichas.spec.ts` trava o disponível em `InStock` com preço e o vendido em `OutOfStock` sem a palavra `price` no JSON. Os testes unitários de `src/lib/seo.test.ts` e `src/lib/awaiting-delivery-status.test.ts` repetem esse contrato.

## Lacunas

1. **O Google não promove `Car` sozinho a product snippet.** A documentação do product snippet, atualizada em 8 de setembro de 2026, diz com todas as letras: `Car` não é aceito automaticamente como subtipo de `Product`; para o recurso de busca é preciso `"@type": ["Product", "Car"]`. A ficha emite só `Car` ou só `Motorcycle`. O Schema.org entende a herança; o Rich Results de produto, não.
2. **Não há `warranty`.** A ficha à venda mostra a garantia: o texto do próprio veículo ou, se o campo estiver vazio, “Garantia de 3 meses (motor e câmbio)” (`vehicleWarrantyNote` e `STORE_WARRANTY` em `src/lib/vehicle-conditions.ts`). O campo `Vehicle.warranty` existe no Prisma. A propriedade certa é `Offer.warranty` apontando para `WarrantyPromise` ([Offer](https://schema.org/Offer), [WarrantyPromise](https://schema.org/WarrantyPromise)). No vendido e no aguardando entrega a faixa de garantia some da tela (`VehicleTrustNotes` e `VehicleConditions` não renderizam). O JSON-LD também não deve inventá-la ali.
3. **Não há `bodyType`.** [Car](https://schema.org/Car) e [Vehicle](https://schema.org/Vehicle) têm `bodyType` (texto, `QualitativeValue` ou URL). O site já classifica carroceria para o catálogo da Meta (`CATALOG_BODY_RULES` em `src/lib/vehicle-display.ts`: perua, picape, SUV, sedã, hatch) e devolve `OTHER` quando o modelo não casa. Essa classificação não entra no JSON-LD e não aparece como rótulo na ficha.
4. **Vendido usa `OutOfStock`, não `SoldOut`.** Os dois são válidos no Schema.org e os dois estão na lista do Google. `OutOfStock` significa “fora de estoque agora”. `SoldOut` significa “esgotado / vendido”. Para um seminovo único que a página chama de vendido, `SoldOut` descreve melhor. O validador aceitou os dois sem erro. O ganho de busca é pequeno porque a ficha vendida é `noindex`.
5. **Oferta sem preço não passa no product snippet nem no merchant listing do Google.** Os dois guias exigem `offers.price` (no merchant listing, preço maior que zero). O Schema.org aceita a oferta sem preço: confirmei no validador. O [Rich Results Test](https://search.google.com/test/rich-results) não foi apontado para uma URL de produção (não se baixa ficha nem foto de produção). Pela documentação vigente, uma oferta sem preço gera erro crítico de product snippet. Isso é o preço de não inventar valor para um carro vendido. A ficha vendida ainda é `noindex`, então esse erro não vira rich result de qualquer forma.
6. **O vendedor da oferta é uma cópia do `AutoDealer`, não um ponteiro.** O `@id` (`/#loja`) é o mesmo da home. O PR [#588](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/588) acrescenta `ContactPoint` no JSON-LD da loja, em `localBusinessJsonLd`, e não mexe em `vehicleJsonLd`. A ficha não herda esse `ContactPoint` sozinha.

## O que vale a pena melhorar

Um único PR futuro, só deste tema, em cima da branch do #588 (`reserva/seo-local-contactpoint-cidade-og`), porque os dois editam `src/lib/seo.ts`. Enquanto o #588 estiver aberto, editar `seo.ts` a partir de `main` gera conflito. A página da ficha não precisa mudar: `getVehicleByParam` já traz `warranty`, `category`, `model` e `version`, e a página já passa o veículo inteiro para `vehicleJsonLd`. Os PRs #582 e #583 também tocam `page.tsx`; este trabalho pode ficar fora deles.

### Prioridade 1 — declarar `Product` junto de `Car` ou `Motorcycle`

**Ganho.** É a única mudança que a documentação atual do Google liga à elegibilidade do product snippet. Sem isso, preço, `InStock` e `UsedCondition` de um disponível podem ser ignorados pelo recurso de produto, mesmo corretos no Schema.org. O Google não garante a aparência; a marcação só deixa a ficha disponível elegível. Ficha vendida continua `noindex` e sem preço, então o snippet de preço não é o objetivo dela.

**Risco.** Baixo para o visitante: o JSON-LD não aparece na tela. O e2e `e2e/seo-fichas.spec.ts` procura `schema["@type"] === "Car"`. Com um array, essa comparação falha e o teste precisa achar o script cujo `@type` é `Car` ou inclui `Car` (e o mesmo para `Motorcycle` no unitário). Não mudar o texto visível, o canonical nem o `noindex`.

**Fonte.** [Product snippet](https://developers.google.com/search/docs/appearance/structured-data/product-snippet), seção técnica, atualizada em 2026-09-08. O exemplo oficial é `"@type": ["Product", "Car"]`.

**Forma proposta.**

```ts
function vehicleSchemaType(category: string | undefined) {
  return category === "moto"
    ? ["Product", "Motorcycle"]
    : ["Product", "Car"];
}
```

A lista do estoque (`itemListJsonLd`) pode continuar com `Car` ou `Motorcycle` simples. Ela descreve uma coleção, e o Google pede product snippet em página de um produto, não em listagem. Mexer nela neste tema só aumenta o diff.

### Prioridade 2 — `Offer.warranty` só com o texto que a ficha mostra

**Ganho.** O Schema.org passa a dizer a mesma garantia que o visitante lê (3 meses de motor e câmbio, ou o texto cadastrado naquele carro). Não cria rich result novo: garantia não é campo obrigatório do product snippet nem do merchant listing. No Merchant Center, o atributo `warranty` de anúncio de veículo é citado para o Japão; não é um requisito desta loja no Brasil ([especificação de dados de produto](https://support.google.com/merchants/answer/7052112)). O ganho é consistência para quem consome o grafo (Google quando lê o produto, assistentes, o próprio validador), sem promessa a mais do que a página já faz.

**Risco.** Médio se a duração for inventada. O campo `warranty` é texto livre (“3 meses”, “Garantia de fábrica”). Só preencher `durationOfWarranty` quando o texto visível tiver um número de meses ou anos. `unitCode` `MON` e `ANN` são os que a [documentação de `durationOfWarranty`](https://schema.org/durationOfWarranty) cita. Não usar `warrantyScope` com a frase “Motor e câmbio”: o validador do Schema.org devolveu erro `INVALID_SCHEMA_ENUM_VALUE`. `WarrantyScope` só aceita os valores GoodRelations (`Labor-BringIn`, `PartsAndLabor-BringIn`, `PartsAndLabor-PickUp`), e nenhum deles é “só motor e câmbio”. Colocar `PartsAndLabor-BringIn` alargaria a cobertura que a loja publica (desgaste, pneu e pastilha ficam de fora). A frase fica em `name` e, no padrão da loja, em `description`.

Não emitir garantia quando `isSoldOrAwaitingDelivery` for verdadeiro. A faixa some da ficha vendida; marcar o que o leitor não vê quebra a [regra geral de dados estruturados](https://developers.google.com/search/docs/appearance/structured-data/sd-policies).

**Fonte.** [WarrantyPromise](https://schema.org/WarrantyPromise), [Offer.warranty](https://schema.org/Offer), validador do Schema.org (proposta com `MON`: 0 erros; `warrantyScope` em texto livre: 1 erro), `STORE_WARRANTY` e `vehicleWarrantyNote`.

**Forma proposta.** Função pura ao lado de `vehicleJsonLd`, coberta por teste, sem novo serviço.

```ts
function vehicleOfferWarranty(warranty: string | null | undefined, sold: boolean) {
  if (sold) return undefined;
  const own = warranty?.trim() || null;
  const name = own
    ? `Garantia deste veículo: ${own}`
    : "Garantia de 3 meses (motor e câmbio)";
  const years = own?.match(/\b(\d{1,2})\s+anos?\b/i);
  const months = own?.match(/\b(\d{1,2})\s+meses?\b/i);
  const duration = !own
    ? { value: 3, unitCode: "MON", unitText: "meses" }
    : years
      ? { value: Number(years[1]), unitCode: "ANN", unitText: "anos" }
      : months
        ? { value: Number(months[1]), unitCode: "MON", unitText: "meses" }
        : undefined;
  return {
    "@type": "WarrantyPromise",
    name,
    ...(own
      ? {}
      : {
          description:
            "Garantia comercial de 3 meses para motor e câmbio em todos os seminovos.",
        }),
    ...(duration
      ? { durationOfWarranty: { "@type": "QuantitativeValue", ...duration } }
      : {}),
  };
}
```

O padrão sem texto próprio usa 3 meses porque é o que a ficha escreve. “Garantia de fábrica” ou um texto sem número sai só com `name`, sem duração. O filtro que já tira placa, chassi, RENAVAM, CPF e telefone precisa passar no `name` antes de publicar. Testes mínimos: vazio no disponível vira 3 `MON` e o título oficial; “12 meses” vira 12; “Garantia de fábrica” não tem `durationOfWarranty`; vendido e aguardando entrega não têm `warranty`; o JSON não contém parcela nem documento.

### Prioridade 3 — `bodyType` só quando a regra do catálogo reconhece o modelo

**Ganho.** Pequeno para o Google Search. O rich result [Vehicle listing foi aposentado](https://developers.google.com/search/blog/2025/06/simplifying-search-results): anúncio em 12 de junho de 2025, retirada do Search Console, do Rich Results Test e do filtro de aparência em 9 de setembro de 2025, documentação removida na mesma data. `bodyType` era recomendado naquele recurso, que não existe mais. Continua sendo propriedade válida de `Car` e ajuda quem lê o grafo a distinguir HB20 hatch de um sedã. O classificador já existe e já é testado no catálogo da Meta; reutilizá-lo evita uma segunda lista de modelos.

**Risco.** Médio se a carroceria for chute. A [política](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) proíbe marcar o que o leitor não vê. O nome do modelo está na página; a palavra “hatchback” em geral não. Por isso só emitir quando `mapCatalogBodyStyle` não devolver `OTHER`, e omitir em moto (a função devolve `OTHER` para moto de propósito). Não cair no sedã genérico. Valores em inglês minúsculo, como os exemplos do Schema.org (`hatchback`, `sedan`, `SUV`, `pickup`, `station wagon`), porque o antigo guia de vehicle listing pedia inglês e o validador aceita texto. Mapa: `HATCHBACK` → `hatchback`, `SEDAN` → `sedan`, `SUV` → `SUV`, `PICKUP` → `pickup`, `WAGON` → `station wagon`.

Um modelo novo que não está nas regras fica sem `bodyType`. Isso é melhor do que um palpite. Se a regra errar um modelo conhecido, o erro já existe no catálogo da Meta; corrigir a regra é outro PR, na área `api/meta`, não neste.

**Fonte.** [Car.bodyType](https://schema.org/Car), [blog do Google de 12/06/2025](https://developers.google.com/search/blog/2025/06/simplifying-search-results) e a atualização de 8/09/2025 no mesmo post, `mapCatalogBodyStyle` em `src/lib/catalog-feed.ts`.

**Forma proposta.** Chamar `mapCatalogBodyStyle(category, model, version)` dentro de `vehicleJsonLd` e espalhar `bodyType` só no mapa acima. Teste: HB20 → `hatchback`, Civic → `sedan`, modelo desconhecido e moto → propriedade ausente. O validador aceitou `bodyType: "hatchback"` com 0 erros no payload proposto.

### Prioridade 4 — `SoldOut` no vendido e no aguardando entrega

**Ganho.** Pequeno. A página diz que o veículo já foi vendido; `SoldOut` é o valor da lista do Google para “the item has been sold out”. `OutOfStock` continua certo para `reservado` (não está vendido, o preço segue visível, e o Google não lista `https://schema.org/Reserved`). Merchant Center mapeia `SoldOut` e `OutOfStock` os dois para `out_of_stock` ([atributos suportados](https://support.google.com/merchants/answer/6386198)), então anúncio pago não muda. A ficha vendida é `noindex`. Vale fazer no mesmo PR das prioridades 1–3 para não revisitar `vehicleAvailabilityUrl` depois, não como PR separado.

**Risco.** Baixo, desde que os testes que hoje exigem `OutOfStock` para `vendido` e `aguardando_entrega` passem a exigir `SoldOut`, e o reservado continue `OutOfStock`. O e2e do vendido em `e2e/seo-fichas.spec.ts` precisa da mesma troca. Não colocar preço de volta para “acalmar” o Rich Results Test.

**Fonte.** Lista de `availability` no [product snippet](https://developers.google.com/search/docs/appearance/structured-data/product-snippet) e no [merchant listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing). Validador: oferta com `SoldOut` e sem preço, 0 erros.

```ts
export function vehicleAvailabilityUrl(status: string) {
  if (status === "disponivel") return "https://schema.org/InStock";
  if (status === "vendido" || status === "aguardando_entrega") {
    return "https://schema.org/SoldOut";
  }
  return "https://schema.org/OutOfStock";
}
```

## O que não vale a pena

- **Inventar preço, `price: 0` ou `priceCurrency` no vendido** para o Rich Results Test ficar verde. Preço zero, no exemplo do Google, é produto grátis, não carro vendido. A regra da loja é vendido sem preço em ficha, card, JSON-LD, WhatsApp e assistente. O Schema.org já aceita a oferta sem preço. O erro do Google nesse caso é esperado e, com `noindex`, não gera snippet.
- **Tirar a oferta do vendido** para sumir o erro de preço. Some também a disponibilidade. A oferta sem preço descreve melhor um anúncio que continua no ar e diz “já vendido”.
- **Voltar `priceValidUntil`** com prazo fixo. Não há validade comercial cadastrada. Data no passado faz o Google esconder o snippet.
- **`RefurbishedCondition`.** A loja vende seminovo, com vistoria e garantia de motor e câmbio. Isso não é recondicionado de fábrica nem o “refurbished” do Google (restaurado, com garantia ampla e embalagem). `UsedCondition` é o valor honesto.
- **`vehicleIdentificationNumber`, placa ou RENAVAM.** O vehicle listing que pedia VIN foi removido do Rich Results Test em 9 de setembro de 2025. Chassi e RENAVAM são dado interno, não aparecem na ficha e não podem ir para marcação pública.
- **Nota da loja ou depoimento dentro do carro.** A política de review exige avaliação daquele produto, visível na página. Os depoimentos são da loja e continuam no JSON-LD da home. Não se tiram depoimentos do site; também não se reaproveitam como nota do veículo.
- **Parcela, “em até 60x” ou `UnitPriceSpecification` de financiamento** dentro da oferta. O site não mostra valor de parcela. Um preço de parcela inventado contradiz a oferta à vista.
- **Frete (`shippingDetails`) ou política de devolução (`hasMerchantReturnPolicy`)** na oferta. A ficha diz que o frete depende da cidade e não publica valor. Um número ou uma janela de devolução que a página não mostra é marcação enganosa. O Google recomenda política global na `Organization` quando ela existir de verdade; hoje não existe esse texto.
- **`warrantyScope` GoodRelations** ou duração chutada para “garantia de fábrica”. O validador rejeita texto livre, e os enums oficiais prometem mais do que a loja promete.
- **Traduzir o câmbio para um URL em inglês** (`AutomaticTransmission` e semelhantes). O texto atual acompanha a ficha e o Schema.org aceita texto. Trocar só o JSON-LD cria duas línguas para o mesmo fato, sem rich result novo.
- **Enxugar o vendedor da oferta para só `{ "@id": "/#loja" }`** neste ciclo. A ficha não inclui o bloco completo da home. Sem o nó na mesma página, o `@id` fica pendurado. O `ContactPoint` do #588 permanece na home. Copiar o bloco inteiro da loja para dentro de cada oferta aumenta o HTML sem ganho de snippet.
- **Marcar `bodyType` em todo carro**, inclusive `OTHER` como `sedan`. O próprio catálogo recusa esse palpite.
- **Um PR separado por campo.** São quatro ajustes no mesmo `vehicleJsonLd`, nos mesmos testes. Separar multiplica conflito com o #588 e preview na Vercel.
- **Mudança visual, de texto da ficha ou de fluxo.** A garantia e a carroceria que importam aqui já estão (ou já são inferidas) nos dados. O pedido desta frente é o grafo, não o layout.

## Plano de implementação (próximo PR, não este)

1. Partir da branch `reserva/seo-local-contactpoint-cidade-og` do #588, não de `main`, se aquele PR ainda estiver aberto. O diff deste tema fica em `vehicleJsonLd` e nos testes; o `ContactPoint` do #588 fica no JSON-LD da loja.
2. Em `src/lib/seo.ts`: tipo `["Product", "Car"]` ou `["Product", "Motorcycle"]`; `vehicleAvailabilityUrl` com `SoldOut` para vendido e aguardando entrega; `bodyType` condicional; `offers.warranty` condicional. Vendido segue sem `price` e sem `priceCurrency`.
3. Não editar `src/app/(vehicle)/estoque/[id]/page.tsx` se a assinatura só ganhar `warranty` opcional: o objeto que a página já passa contém o campo. Confirmar no tipo de `getVehicleByParam` (`warranty: true` em `src/lib/vehicles.ts`).
4. Atualizar `src/lib/seo.test.ts`, `src/lib/awaiting-delivery-status.test.ts` e a asserção de `@type` e de `SoldOut` em `e2e/seo-fichas.spec.ts`.
5. Não acrescentar `revalidatePath`. Não há dado novo de estoque; o JSON-LD muda com o deploy. A tag pública de estoque continua como está.
6. Validar de novo no Schema.org Validator com três payloads sintéticos (disponível com garantia padrão e `bodyType`, disponível com “Garantia de fábrica”, vendido com `SoldOut` e sem preço). Não apontar o Rich Results Test para `suagaragem.net`. Depois do merge, o Search Console é quem diz se o product snippet das fichas indexáveis passou a ser reconhecido. Ficha vendida não entra nessa leitura: ela é `noindex`.

Testes que o próximo PR precisa cobrir, além dos que já existem:

- Disponível sem `warranty` no banco: `WarrantyPromise` com nome oficial e 3 `MON`, mais a descrição de motor e câmbio.
- `warranty: "12 meses"`: 12 `MON` e o nome “Garantia deste veículo: 12 meses”, sem a descrição padrão.
- `warranty: "Garantia de fábrica"`: sem `durationOfWarranty` e sem `warrantyScope`.
- Vendido e aguardando entrega: sem `price`, sem `warranty`, `availability` = `SoldOut`.
- Reservado: preço presente, `OutOfStock`, garantia presente (a faixa continua na tela).
- HB20 `bodyType` `hatchback`; modelo fora das regras e moto sem a propriedade.
- JSON serializado sem placa, chassi, RENAVAM, CPF, telefone, parcela ou FIPE.
- `@type` inclui `Product` e `Car`.

`npm test`, `npm run lint` e `tsc` nesse PR. O `build` pode falhar só por `DATABASE_URL` do ambiente; o CI decide. E2E de SEO da ficha se o banco local de e2e estiver disponível. Sem `prisma db push`, sem produção, sem label `preview` até o teste final.

## Validação desta pesquisa

- Código lido em `main` (`cbe0be89`): `src/lib/seo.ts`, `src/lib/seo.test.ts`, `src/lib/vehicle-conditions.ts`, `src/lib/vehicle-seo.ts`, `src/lib/catalog-feed.ts`, `src/lib/vehicle-display.ts` (`CATALOG_BODY_RULES`), `src/app/(vehicle)/estoque/[id]/page.tsx`, `e2e/seo-fichas.spec.ts`.
- Schema.org Validator, em 2 de dezembro de 2026, com HTML sintético (nenhuma URL de produção, nenhuma foto):
  - Forma atual do vendido (`Car`, `UsedCondition`, `KMT`, `Offer` `OutOfStock` sem preço): 0 erros, 0 avisos.
  - Forma proposta do disponível (`["Product","Car"]`, `bodyType: "hatchback"`, preço `BRL`, `InStock`, `WarrantyPromise` de 3 `MON`): 0 erros, 0 avisos.
  - Forma proposta do vendido (`SoldOut`, sem preço): 0 erros, 0 avisos.
  - `warrantyScope: "Motor e câmbio"`: 1 erro, `INVALID_SCHEMA_ENUM_VALUE`.
- Rich Results Test não foi executado contra o site publicado. A leitura do que ele acusaria vem da documentação do product snippet (2026-09-08) e do merchant listing: preço obrigatório na oferta; `Car` sozinho fora do atalho de `Product`; vehicle listing fora da ferramenta desde 9 de setembro de 2025.
- PRs abertos conferidos antes de escrever: #577, #582 a #595 e os mais novos até #604. Nenhum implementa `warranty` ou `bodyType` na ficha. O #586 é Article/HowTo de guias. O #588 é o único que altera `src/lib/seo.ts` (ContactPoint da loja e capa das landings de cidade). O #598 é pesquisa da galeria, outro arquivo.

## Fontes

- [Product snippet (Google Search Central)](https://developers.google.com/search/docs/appearance/structured-data/product-snippet), atualizado em 2026-09-08. Tipo `["Product","Car"]`, preço obrigatório na oferta, `availability` incluindo `InStock`, `OutOfStock` e `SoldOut`.
- [Merchant listing (Google Search Central)](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing). Preço maior que zero, `image`, `itemCondition` (`UsedCondition`, `NewCondition`, `RefurbishedCondition`), mesma lista de disponibilidade. `shippingDetails` e `hasMerchantReturnPolicy` são recomendados, não obrigatórios, e pedem política real.
- [Diretrizes gerais de dados estruturados](https://developers.google.com/search/docs/appearance/structured-data/sd-policies). Não marcar conteúdo invisível nem enganoso.
- [Review snippet](https://developers.google.com/search/docs/appearance/structured-data/review-snippet). A avaliação é do item da página.
- [Simplifying the search results page](https://developers.google.com/search/blog/2025/06/simplifying-search-results), 12 de junho de 2025, com a atualização de 8 de setembro de 2025: Vehicle listing sai do Search Console, do Rich Results Test e dos filtros em 9 de setembro de 2025. A marcação fora do Google Search não é afetada; o ranking não muda por causa da aposentadoria.
- [Car](https://schema.org/Car), [Vehicle](https://schema.org/Vehicle), [Offer](https://schema.org/Offer), [WarrantyPromise](https://schema.org/WarrantyPromise), [durationOfWarranty](https://schema.org/durationOfWarranty), [WarrantyScope](https://schema.org/WarrantyScope).
- [Product data specification](https://support.google.com/merchants/answer/7052112) e [atributos estruturados aceitos](https://support.google.com/merchants/answer/6386198). Condição `used` mapeia para `UsedCondition`; `SoldOut` e `OutOfStock` mapeiam para `out_of_stock`.
- [Validador Schema.org](https://validator.schema.org/), execução local desta pesquisa nos quatro payloads descritos acima.
- Código e pesquisa anterior: `docs/pesquisas/2026-10-19-seo-fichas.md`, `docs/areas/seo.md`, `docs/areas/ficha.md`.
