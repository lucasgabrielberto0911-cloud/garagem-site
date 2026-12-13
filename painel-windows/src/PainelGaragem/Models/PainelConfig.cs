using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace PainelGaragem.Models;

/// <summary>
/// Configuração local lida fora do repositório (%LOCALAPPDATA% ou %ProgramData%).
/// O modo padrão é sempre "demo"; o modo "ao_vivo" exige ativação explícita + token local.
/// </summary>
public sealed class PainelConfig
{
    [JsonPropertyName("modo")]
    public string Modo { get; set; } = "demo";

    [JsonPropertyName("apiUrl")]
    public string? ApiUrl { get; set; }

    [JsonPropertyName("apiToken")]
    public string? ApiToken { get; set; }

    [JsonPropertyName("arquivoDemo")]
    public string? ArquivoDemo { get; set; }

    [JsonPropertyName("intervaloAtualizacaoSegundos")]
    public int IntervaloAtualizacaoSegundos { get; set; } = 45;

    [JsonPropertyName("telaCheia")]
    public bool TelaCheia { get; set; } = true;

    [JsonPropertyName("minimizarAoAbrirApp")]
    public bool MinimizarAoAbrirApp { get; set; } = true;

    [JsonPropertyName("atalhos")]
    public List<LauncherShortcutConfig> Atalhos { get; set; } = CreateDefaultShortcuts();

    /// <summary>
    /// Ativado apenas via argumento CLI opcional (--offline-demo) para validar o visual offline
    /// sem tocar na API real. Nunca persistido no painel.json e nunca ativo no --demo padrão.
    /// </summary>
    [JsonIgnore]
    public bool SimularOfflineDemo { get; set; }

    public bool IsLiveMode =>
        !SimularOfflineDemo &&
        string.Equals(Modo?.Trim(), "ao_vivo", System.StringComparison.OrdinalIgnoreCase);

    public int GetClampedRefreshSeconds()
    {
        if (IntervaloAtualizacaoSegundos < 30) return 30;
        if (IntervaloAtualizacaoSegundos > 300) return 300;
        return IntervaloAtualizacaoSegundos;
    }

    public static List<LauncherShortcutConfig> CreateDefaultShortcuts() =>
        new()
        {
            new LauncherShortcutConfig
            {
                Nome = "Arquivos",
                Descricao = "Explorador de arquivos",
                Comando = "explorer.exe",
                Simbolo = "\uE8B7"
            },
            new LauncherShortcutConfig
            {
                Nome = "Edge",
                Descricao = "Microsoft Edge",
                Comando = "msedge.exe",
                Simbolo = "\uE774",
                CaminhosAlternativos = new List<string>
                {
                    @"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe",
                    @"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
                }
            },
            new LauncherShortcutConfig
            {
                Nome = "WhatsApp",
                Descricao = "WhatsApp Desktop",
                Comando = "whatsapp:",
                Simbolo = "\uE8BD",
                CaminhosAlternativos = new List<string>
                {
                    @"%LOCALAPPDATA%\WhatsApp\WhatsApp.exe"
                }
            },
            new LauncherShortcutConfig
            {
                Nome = "Telegram",
                Descricao = "Telegram Desktop",
                Comando = @"%APPDATA%\Telegram Desktop\Telegram.exe",
                Simbolo = "\uE724",
                CaminhosAlternativos = new List<string>
                {
                    @"%LOCALAPPDATA%\Telegram Desktop\Telegram.exe",
                    "tg:"
                }
            }
        };
}

public sealed class LauncherShortcutConfig
{
    [JsonPropertyName("nome")]
    public string Nome { get; set; } = string.Empty;

    [JsonPropertyName("descricao")]
    public string? Descricao { get; set; }

    [JsonPropertyName("comando")]
    public string Comando { get; set; } = string.Empty;

    [JsonPropertyName("argumentos")]
    public string? Argumentos { get; set; }

    [JsonPropertyName("simbolo")]
    public string? Simbolo { get; set; }

    [JsonPropertyName("caminhosAlternativos")]
    public List<string>? CaminhosAlternativos { get; set; }
}
