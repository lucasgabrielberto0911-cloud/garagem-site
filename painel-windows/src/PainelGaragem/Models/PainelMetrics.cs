using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace PainelGaragem.Models;

/// <summary>
/// Contrato JSON somente leitura devolvido por GET /api/painel-loja ou pelo arquivo demo local.
/// Contém apenas totais agregados e dados públicos de vitrine — nunca placa, CPF, telefone, chassi, cliente ou conversa.
/// </summary>
public sealed class PainelMetricsPayload
{
    [JsonPropertyName("versao")]
    public int Versao { get; set; } = 1;

    [JsonPropertyName("modo")]
    public string Modo { get; set; } = "demo";

    [JsonPropertyName("fusoHorario")]
    public string FusoHorario { get; set; } = "America/Sao_Paulo";

    [JsonPropertyName("atualizadoEm")]
    public string? AtualizadoEm { get; set; }

    [JsonPropertyName("anunciadosNoSite")]
    public int AnunciadosNoSite { get; set; }

    [JsonPropertyName("estoque")]
    public EstoqueResumo Estoque { get; set; } = new();

    [JsonPropertyName("emPreparacao")]
    public PreparacaoResumo EmPreparacao { get; set; } = new();

    [JsonPropertyName("valorVendaEstoque")]
    public decimal ValorVendaEstoque { get; set; }

    [JsonPropertyName("vendasNoMes")]
    public VendasMesResumo VendasNoMes { get; set; } = new();

    [JsonPropertyName("vendasPorMes")]
    public List<VendaMensalResumo> VendasPorMes { get; set; } = new();

    [JsonPropertyName("ultimosAnunciados")]
    public List<UltimoAnunciadoResumo> UltimosAnunciados { get; set; } = new();

    [JsonPropertyName("reservados")]
    public int Reservados { get; set; }

    [JsonPropertyName("paradosMais30Dias")]
    public int ParadosMais30Dias { get; set; }

    [JsonPropertyName("whatsapp")]
    public WhatsappResumo Whatsapp { get; set; } = new();

    [JsonPropertyName("anuncios")]
    public AnunciosResumo Anuncios { get; set; } = new();
}

public sealed class EstoqueResumo
{
    [JsonPropertyName("total")]
    public int Total { get; set; }

    [JsonPropertyName("proprios")]
    public int Proprios { get; set; }

    [JsonPropertyName("consignados")]
    public int Consignados { get; set; }
}

public sealed class PreparacaoResumo
{
    [JsonPropertyName("total")]
    public int Total { get; set; }

    [JsonPropertyName("prontos")]
    public int Prontos { get; set; }

    [JsonPropertyName("emPreparo")]
    public int EmPreparo { get; set; }

    [JsonPropertyName("postados")]
    public int Postados { get; set; }
}

public sealed class VendasMesResumo
{
    [JsonPropertyName("mesReferencia")]
    public string? MesReferencia { get; set; }

    [JsonPropertyName("quantidade")]
    public int Quantidade { get; set; }

    [JsonPropertyName("valorTotal")]
    public decimal ValorTotal { get; set; }
}

public sealed class VendaMensalResumo
{
    [JsonPropertyName("mes")]
    public string? Mes { get; set; }

    [JsonPropertyName("quantidade")]
    public int Quantidade { get; set; }
}

public sealed class UltimoAnunciadoResumo
{
    [JsonPropertyName("id")]
    public string? Id { get; set; }

    [JsonPropertyName("marca")]
    public string? Marca { get; set; }

    [JsonPropertyName("modelo")]
    public string? Modelo { get; set; }

    [JsonPropertyName("versao")]
    public string? Versao { get; set; }

    [JsonPropertyName("anoModelo")]
    public int AnoModelo { get; set; }

    [JsonPropertyName("preco")]
    public decimal Preco { get; set; }

    [JsonPropertyName("fotoUrl")]
    public string? FotoUrl { get; set; }
}

public sealed class WhatsappResumo
{
    [JsonPropertyName("aguardandoResposta")]
    public int? AguardandoResposta { get; set; }

    [JsonPropertyName("status")]
    public string Status { get; set; } = "em_breve";
}

public sealed class CanalAnuncioResumo
{
    [JsonPropertyName("quantidade")]
    public int? Quantidade { get; set; }

    [JsonPropertyName("status")]
    public string Status { get; set; } = "em_breve";
}

public sealed class AnunciosResumo
{
    [JsonPropertyName("site")]
    public CanalAnuncioResumo Site { get; set; } = new() { Status = "ativo" };

    [JsonPropertyName("facebook")]
    public CanalAnuncioResumo Facebook { get; set; } = new() { Status = "em_breve" };

    [JsonPropertyName("olx")]
    public CanalAnuncioResumo Olx { get; set; } = new() { Status = "em_breve" };

    [JsonPropertyName("instagram")]
    public CanalAnuncioResumo Instagram { get; set; } = new() { Status = "em_breve" };
}
