<#
.SYNOPSIS
    Cria atalho na Área de trabalho e, somente se explicitamente autorizado (-AtivarAutostart), na pasta Inicializar do usuário.
.DESCRIPTION
    NÃO altera o shell do Windows (explorer.exe / Winlogon) e NÃO interfere em Edge, Grok Bot, Tailscale ou OpenClaw.
    Execute somente após aprovação explícita do Lucas.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ExePath,

    [switch]$AtivarAutostart,

    [switch]$ModoDemo
)

$ErrorActionPreference = "Stop"

$ResolvedExe = (Resolve-Path -Path $ExePath).Path
if (-not (Test-Path -Path $ResolvedExe -PathType Leaf)) {
    throw "Executável não encontrado: $ExePath"
}

$WorkDir = Split-Path -Parent $ResolvedExe
$Arguments = if ($ModoDemo) { "--demo" } else { "" }

$WshShell = New-Object -ComObject WScript.Shell

function New-ShortcutFile {
    param(
        [string]$ShortcutPath,
        [string]$TargetPath,
        [string]$WorkingDirectory,
        [string]$Args,
        [string]$Description
    )

    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = $TargetPath
    $Shortcut.WorkingDirectory = $WorkingDirectory
    $Shortcut.Arguments = $Args
    $Shortcut.Description = $Description
    $Shortcut.IconLocation = "$TargetPath,0"
    $Shortcut.Save()
}

# 1) Atalho na Área de trabalho para voltar ao painel facilmente
$DesktopDir = [Environment]::GetFolderPath("Desktop")
$DesktopShortcut = Join-Path $DesktopDir "Painel Garagem.lnk"
New-ShortcutFile `
    -ShortcutPath $DesktopShortcut `
    -TargetPath $ResolvedExe `
    -WorkingDirectory $WorkDir `
    -Args $Arguments `
    -Description "Painel de controle Garagem"
Write-Host "Atalho criado na Área de trabalho: $DesktopShortcut" -ForegroundColor Green

# 2) Autostart na pasta Inicializar do usuário (somente com -AtivarAutostart)
if ($AtivarAutostart) {
    $StartupDir = [Environment]::GetFolderPath("Startup")
    $StartupShortcut = Join-Path $StartupDir "Painel Garagem.lnk"
    New-ShortcutFile `
        -ShortcutPath $StartupShortcut `
        -TargetPath $ResolvedExe `
        -WorkingDirectory $WorkDir `
        -Args $Arguments `
        -Description "Abrir Painel de controle Garagem no logon"
    Write-Host "Autostart configurado na pasta Inicializar do usuário: $StartupShortcut" -ForegroundColor Green
} else {
    Write-Host "Autostart NÃO ativado (passe -AtivarAutostart somente quando aprovado)." -ForegroundColor Yellow
}
