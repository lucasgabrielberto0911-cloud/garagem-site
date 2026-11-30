using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using Microsoft.Win32;
using PainelGaragem.Models;

namespace PainelGaragem.Services;

public sealed class AppLaunchResult
{
    public bool Launched { get; init; }
    public string Message { get; init; } = string.Empty;
}

/// <summary>
/// Lançador seguro de aplicativos já instalados no Windows.
/// Nunca mata, reinicia ou interfere em Edge, Grok Bot, Tailscale ou OpenClaw.
/// </summary>
public static class AppLauncherService
{
    public static AppLaunchResult Launch(LauncherShortcutConfig shortcut)
    {
        if (shortcut == null || string.IsNullOrWhiteSpace(shortcut.Comando))
        {
            return new AppLaunchResult
            {
                Launched = false,
                Message = "Atalho sem comando configurado."
            };
        }

        var candidates = new List<string> { shortcut.Comando };
        if (shortcut.CaminhosAlternativos != null)
        {
            candidates.AddRange(shortcut.CaminhosAlternativos);
        }

        foreach (var rawCandidate in candidates)
        {
            if (string.IsNullOrWhiteSpace(rawCandidate)) continue;

            var expanded = Environment.ExpandEnvironmentVariables(rawCandidate.Trim());

            if (IsUriScheme(expanded, out var scheme))
            {
                if (!IsUriSchemeRegistered(scheme)) continue;
                if (TryStart(expanded, null))
                {
                    return new AppLaunchResult
                    {
                        Launched = true,
                        Message = $"Abrindo {shortcut.Nome}..."
                    };
                }
                continue;
            }

            var resolvedExe = ResolveExecutablePath(expanded);
            if (resolvedExe == null) continue;

            if (TryStart(resolvedExe, shortcut.Argumentos))
            {
                return new AppLaunchResult
                {
                    Launched = true,
                    Message = $"Abrindo {shortcut.Nome}..."
                };
            }
        }

        return new AppLaunchResult
        {
            Launched = false,
            Message = $"{shortcut.Nome} não está instalado neste computador."
        };
    }

    private static bool TryStart(string target, string? arguments)
    {
        try
        {
            var startInfo = new ProcessStartInfo
            {
                FileName = target,
                Arguments = arguments ?? string.Empty,
                UseShellExecute = true
            };
            Process.Start(startInfo);
            return true;
        }
        catch
        {
            return false;
        }
    }

    private static bool IsUriScheme(string candidate, out string scheme)
    {
        scheme = string.Empty;
        // Ignora caminhos de drive como C:\...
        if (candidate.Length >= 2 && char.IsLetter(candidate[0]) && candidate[1] == ':')
        {
            if (candidate.Length == 2 || candidate[2] == '\\' || candidate[2] == '/')
            {
                return false;
            }
        }

        var colonIndex = candidate.IndexOf(':');
        if (colonIndex <= 1) return false;

        var prefix = candidate.Substring(0, colonIndex);
        foreach (var ch in prefix)
        {
            if (!char.IsLetterOrDigit(ch) && ch != '+' && ch != '-' && ch != '.')
            {
                return false;
            }
        }

        scheme = prefix;
        return true;
    }

    private static bool IsUriSchemeRegistered(string scheme)
    {
        try
        {
            using var key = Registry.ClassesRoot.OpenSubKey(scheme);
            return key != null && key.GetValue("URL Protocol") != null;
        }
        catch
        {
            return false;
        }
    }

    private static string? ResolveExecutablePath(string candidate)
    {
        // Caminho completo ou relativo explícito
        if (Path.IsPathRooted(candidate) || candidate.Contains(Path.DirectorySeparatorChar))
        {
            return File.Exists(candidate) ? candidate : null;
        }

        // 1) Diretório do Windows (ex.: explorer.exe)
        var windowsPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Windows),
            candidate);
        if (File.Exists(windowsPath)) return windowsPath;

        // 2) System32
        var systemPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.System),
            candidate);
        if (File.Exists(systemPath)) return systemPath;

        // 3) Variável PATH do sistema/usuário
        var pathEnv = Environment.GetEnvironmentVariable("PATH");
        if (!string.IsNullOrWhiteSpace(pathEnv))
        {
            foreach (var dir in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            {
                try
                {
                    var combined = Path.Combine(dir.Trim(), candidate);
                    if (File.Exists(combined)) return combined;
                }
                catch
                {
                    // Ignora entradas malformadas no PATH
                }
            }
        }

        // 4) Registro "App Paths" do Windows (ex.: msedge.exe)
        var appPath = FindInAppPathsRegistry(Registry.CurrentUser, candidate)
            ?? FindInAppPathsRegistry(Registry.LocalMachine, candidate);
        if (appPath != null && File.Exists(appPath)) return appPath;

        return null;
    }

    private static string? FindInAppPathsRegistry(RegistryKey root, string executableName)
    {
        try
        {
            using var key = root.OpenSubKey($@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{executableName}");
            var raw = key?.GetValue(null) as string;
            if (string.IsNullOrWhiteSpace(raw)) return null;
            return raw.Trim().Trim('"');
        }
        catch
        {
            return null;
        }
    }
}
