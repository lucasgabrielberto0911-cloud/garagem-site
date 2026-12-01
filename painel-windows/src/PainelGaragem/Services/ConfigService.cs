using System;
using System.IO;
using System.Text.Json;
using PainelGaragem.Models;

namespace PainelGaragem.Services;

/// <summary>
/// Carrega configuração local fora do repositório.
/// Nunca grava, imprime ou expõe tokens em logs ou na interface.
/// </summary>
public static class ConfigService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    public static string UserDataDirectory =>
        Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Garagem",
            "PainelControle");

    public static string UserConfigPath => Path.Combine(UserDataDirectory, "painel.json");

    public static string MachineConfigPath =>
        Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "Garagem",
            "PainelControle",
            "painel.json");

    public static string LastSnapshotPath => Path.Combine(UserDataDirectory, "ultimo-snapshot.json");

    public static string BundledDemoPath =>
        Path.Combine(AppContext.BaseDirectory, "demo", "metricas-demo.json");

    public static PainelConfig Load(string[] args)
    {
        var forceDemo = false;
        var forceOfflineDemo = false;
        var forceWindowed = false;
        string? explicitConfigPath = null;

        for (var i = 0; i < args.Length; i++)
        {
            var arg = args[i];
            if (string.Equals(arg, "--demo", StringComparison.OrdinalIgnoreCase))
            {
                forceDemo = true;
            }
            else if (string.Equals(arg, "--offline-demo", StringComparison.OrdinalIgnoreCase))
            {
                forceOfflineDemo = true;
            }
            else if (string.Equals(arg, "--janela", StringComparison.OrdinalIgnoreCase))
            {
                forceWindowed = true;
            }
            else if (string.Equals(arg, "--config", StringComparison.OrdinalIgnoreCase) &&
                     i + 1 < args.Length)
            {
                explicitConfigPath = args[++i];
            }
        }

        PainelConfig config = LoadFromCandidatePaths(explicitConfigPath) ?? new PainelConfig();

        if (config.Atalhos == null || config.Atalhos.Count == 0)
        {
            config.Atalhos = PainelConfig.CreateDefaultShortcuts();
        }

        // Se o token não estiver no arquivo local, aceita variável de ambiente do Windows
        if (string.IsNullOrWhiteSpace(config.ApiToken))
        {
            var envToken = Environment.GetEnvironmentVariable("PAINEL_LOJA_TOKEN");
            if (!string.IsNullOrWhiteSpace(envToken))
            {
                config.ApiToken = envToken.Trim();
            }
        }

        if (forceDemo)
        {
            config.Modo = "demo";
            config.SimularOfflineDemo = false;
        }

        if (forceOfflineDemo)
        {
            config.Modo = "demo";
            config.SimularOfflineDemo = true;
        }

        if (forceWindowed)
        {
            config.TelaCheia = false;
        }

        return config;
    }

    private static PainelConfig? LoadFromCandidatePaths(string? explicitPath)
    {
        var candidates = new[]
        {
            explicitPath,
            UserConfigPath,
            MachineConfigPath
        };

        foreach (var path in candidates)
        {
            if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
            {
                continue;
            }

            try
            {
                var json = File.ReadAllText(path);
                var parsed = JsonSerializer.Deserialize<PainelConfig>(json, JsonOptions);
                if (parsed != null)
                {
                    return parsed;
                }
            }
            catch
            {
                // Configuração local inválida cai de forma segura no modo demo.
            }
        }

        return null;
    }
}
