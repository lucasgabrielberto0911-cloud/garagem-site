import Link from "next/link";
import type { VehicleCost, VehicleDocument } from "@prisma/client";
import { AdminPageHeader, Badge, Card, btn } from "@/components/admin/ui";
import { VehicleTabsLoader } from "@/components/admin/VehicleTabsLoader";
import type { ArchivePhotoItem } from "@/components/admin/VehiclePhotoArchive";
import { adminDate } from "@/lib/admin-date";
import { formatAdminMoney } from "@/lib/admin-money";
import { formatCpfBR, formatPhoneBR } from "@/lib/format";
import { whatsappUrl } from "@/lib/leads";
import {
  commercialDocumentKindLabel,
  daysInStockUntilSale,
  extractSalePaymentBreakdown,
  extractSaleSellerSummary,
  findContractForSale,
  soldVehicleHeaderFacts,
  type SoldCommercialDoc,
} from "@/lib/sold-vehicle-view";
import { vehicleCategoryLabel } from "@/lib/vehicle-accessories";
import { vehicleLocationLabel } from "@/lib/vehicle-location";
import { CONSIGNED_LABEL } from "@/lib/vehicle-ops";

export type SoldVehicleViewProps = {
  vehicle: {
    id: string;
    brand: string;
    model: string;
    version: string | null;
    year: number;
    yearModel: number;
    plate: string | null;
    km: number;
    color: string | null;
    category: string;
    locationCity: string;
    status: string;
    price: number;
    purchasePrice: number | null;
    consigned: boolean;
    historical?: boolean;
    inStoreName: boolean;
    hasSpareKey: boolean;
    hasManual: boolean;
    createdAt: Date;
  };
  sale: {
    id: string;
    salePrice: number;
    saleDate: Date;
    paymentMethod: string;
    notes: string | null;
    customerId?: string | null;
    customer: {
      id: string;
      name: string;
      phone: string;
      cpf: string | null;
    } | null;
  } | null;
  documents: SoldCommercialDoc[];
  documentsTotal?: number;
  pinnedOlderContract?: boolean;
  costs: VehicleCost[];
  vehicleDocuments: VehicleDocument[];
  photos: ArchivePhotoItem[];
};

export function SoldVehicleView({
  vehicle,
  sale,
  documents,
  documentsTotal,
  pinnedOlderContract = false,
  costs,
  vehicleDocuments,
  photos,
}: SoldVehicleViewProps) {
  const isHistorical = Boolean(vehicle.historical);
  const facts = soldVehicleHeaderFacts(vehicle);
  const stockDays = sale
    ? daysInStockUntilSale(vehicle.createdAt, sale.saleDate)
    : null;
  const paymentBreakdown = sale
    ? extractSalePaymentBreakdown(sale, documents)
    : null;
  const sellerSummary = sale ? extractSaleSellerSummary(sale) : null;
  const hasContract = Boolean(sale && findContractForSale(sale, documents));
  const totalDocs = documentsTotal ?? documents.length;
  const hasMoreDocs = totalDocs > documents.length;

  return (
    <div className="space-y-6" data-testid="sold-vehicle-view">
      <AdminPageHeader
        title={`${vehicle.brand} ${vehicle.model}`}
        subtitle={
          <>
            {facts.length > 0 ? (
              <span className="block">{facts.join(" · ")}</span>
            ) : null}
            <span className="mt-1 block text-cream">
              {sale ? (
                <>
                  Vendido em {adminDate(sale.saleDate)}
                  {stockDays != null
                    ? ` · Ficou ${stockDays} dia(s) no estoque`
                    : ""}
                </>
              ) : (
                "Vendido · venda ainda não registrada"
              )}
            </span>
          </>
        }
        actions={
          <>
            <Badge tone="brand">VENDIDO</Badge>
            <Badge tone="neutral">
              {vehicleCategoryLabel(vehicle.category)}
            </Badge>
            <Badge tone={vehicle.locationCity === "serra" ? "info" : "success"}>
              {vehicleLocationLabel(vehicle.locationCity) || "Linhares"}
            </Badge>
            {vehicle.consigned ? (
              <Badge tone="info">{CONSIGNED_LABEL}</Badge>
            ) : null}
            <Link href="/admin/vendas" className={btn.ghost}>
              Voltar para Vendas
            </Link>
          </>
        }
      />

      {sale ? (
        <Card
          title="Venda"
          action={
            !isHistorical ? (
              <Link href={`/admin/vendas?venda=${sale.id}`} className={btn.outline}>
                Editar venda
              </Link>
            ) : undefined
          }
        >
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs uppercase tracking-wider text-cream/70">
                Data da venda
              </dt>
              <dd className="mt-1 font-medium text-cream">
                {adminDate(sale.saleDate)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-cream/70">
                Comprador
              </dt>
              <dd className="mt-1 space-y-0.5 text-cream">
                <p className="font-medium">
                  {sale.customer?.name ?? "Não informado"}
                </p>
                {sale.customer?.phone ? (
                  <p className="text-xs text-cream/80">
                    <a
                      href={whatsappUrl(
                        sale.customer.phone,
                        `Olá, ${sale.customer.name.split(" ")[0]}! Aqui é da Garagem.`,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-4 hover:text-white"
                    >
                      {formatPhoneBR(sale.customer.phone)}
                    </a>
                  </p>
                ) : null}
                {sale.customer?.cpf ? (
                  <p className="text-xs text-cream/80">
                    CPF {formatCpfBR(sale.customer.cpf)}
                  </p>
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-cream/70">
                Valor da venda
              </dt>
              <dd className="mt-1 font-display text-lg font-bold tabular-nums text-cream">
                {formatAdminMoney(sale.salePrice)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs uppercase tracking-wider text-cream/70">
                Pagamento
              </dt>
              <dd className="mt-1 text-cream">
                {paymentBreakdown?.fromContract &&
                paymentBreakdown.lines.length > 0 ? (
                  <ul className="space-y-1">
                    {paymentBreakdown.lines.map((line, index) => (
                      <li key={index} className="text-sm text-cream">
                        {line}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{paymentBreakdown?.summary ?? sale.paymentMethod}</p>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-cream/70">
                Vendedor e comissão
              </dt>
              <dd className="mt-1 space-y-0.5 text-cream">
                <p className="font-medium">
                  {sellerSummary?.hasExplicitSeller
                    ? sellerSummary.seller
                    : "Não informado"}
                </p>
                <p className="text-xs text-cream/80">
                  Comissão:{" "}
                  {sellerSummary?.commission != null
                    ? formatAdminMoney(sellerSummary.commission)
                    : "—"}
                </p>
              </dd>
            </div>
          </dl>
          {sellerSummary?.cleanNotes ? (
            <div className="mt-4 border-t border-white/10 pt-3 text-xs text-cream/80">
              <span className="uppercase tracking-wider text-cream/65">
                Observações:{" "}
              </span>
              <span className="whitespace-pre-line text-cream">
                {sellerSummary.cleanNotes}
              </span>
            </div>
          ) : null}
        </Card>
      ) : (
        <Card title="Venda">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="font-display text-base font-semibold text-cream">
                Venda não registrada
              </p>
              <p className="text-sm text-cream/80">
                Este carro foi marcado como vendido sem dados de comprador,
                valor ou contrato. Registre a venda para emitir o contrato e
                acompanhar o faturamento.
              </p>
            </div>
            {!isHistorical ? (
              <Link
                href={`/admin/vendas/nova?veiculo=${vehicle.id}`}
                className={`${btn.primary} shrink-0`}
              >
                Registrar dados da venda
              </Link>
            ) : null}
          </div>
        </Card>
      )}

      <Card
        title={
          totalDocs > 0
            ? `Documentos da venda · ${totalDocs}`
            : "Documentos da venda"
        }
        action={
          sale && !isHistorical ? (
            <Link
              href={`/admin/vendas?venda=${sale.id}#contrato`}
              className={btn.ghost}
            >
              {hasContract
                ? "Gerar nova versão do contrato"
                : "Emitir contrato desta venda"}
            </Link>
          ) : undefined
        }
      >
        {hasMoreDocs ? (
          <p className="mb-3 text-xs text-cream/80">
            {pinnedOlderContract
              ? `Exibindo os ${documents.length - 1} documentos mais recentes e o último contrato desta venda (${documents.length} de ${totalDocs}).`
              : `Exibindo os ${documents.length} documentos mais recentes de ${totalDocs}.`}
          </p>
        ) : null}
        {documents.length === 0 ? (
          <p className="text-sm text-cream/80">
            Nenhum contrato, recibo ou proposta emitido para este veículo.
          </p>
        ) : (
          <ul className="divide-y divide-white/15">
            {documents.map((doc) => {
              const label = commercialDocumentKindLabel(doc.kind);
              return (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-cream">
                      {label}
                      {doc.number ? ` nº ${doc.number}` : ""}
                    </p>
                    <p className="text-xs text-cream/80">{doc.date}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`/api/admin/documentos/${doc.id}?inline`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={btn.outline}
                    >
                      Abrir/Imprimir
                    </a>
                    <a
                      href={`/api/admin/documentos/${doc.id}`}
                      download
                      className={btn.ghost}
                    >
                      Baixar
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {!isHistorical ? (
        <VehicleTabsLoader
          view="operacao"
          panelProps={{
            mode: "sold",
            vehicle: {
              id: vehicle.id,
              price: vehicle.price,
              salePrice: sale?.salePrice ?? null,
              purchasePrice: vehicle.purchasePrice,
              consigned: vehicle.consigned,
              inStoreName: vehicle.inStoreName,
              hasSpareKey: vehicle.hasSpareKey,
              hasManual: vehicle.hasManual,
            },
            photos,
            costs,
            documents: vehicleDocuments,
          }}
        />
      ) : null}
    </div>
  );
}
