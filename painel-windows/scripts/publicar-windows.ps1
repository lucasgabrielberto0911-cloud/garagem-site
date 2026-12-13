<#
.SYNOPSIS
    Compila e publica o executável nativo Windows (WPF .NET 8, self-contained x64) do Painel de controle Garagem.
.DESCRIPTION
    Gera um executável único em .\publish\win-x64\PainelGaragem.exe que não exige instalação prévia do .NET Desktop Runtime.
    Não instala nada no sistema nem altera autostart.
#>
[CmdletBinding()]
param(
    [string]$Configuration = "Release",
    [string]$OutputDir = ""
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$ProjectPath = Join-Path $RootDir "src\PainelGaragem\PainelGaragem.csproj"
if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $OutputDir = Join-Path $RootDir "publish\win-x64"
}

Write-Host "Publicando PainelGaragem (.NET 8 WPF, self-contained win-x64)..." -ForegroundColor Cyan

dotnet publish $ProjectPath `
    -c $Configuration `
    -r win-x64 `
    --self-contained true `
    -p:PublishSingleFile=true `
    -p:IncludeNativeLibrariesForSelfExtract=true `
    -p:EnableCompressionInSingleFile=true `
    -p:DebugType=None `
    -p:DebugSymbols=false `
    -o $OutputDir

Write-Host ""
Write-Host "Build concluído em: $OutputDir" -ForegroundColor Green
Write-Host "Para testar o modo demo em tela cheia:"
Write-Host "  `"$OutputDir\PainelGaragem.exe`" --demo"
Write-Host "Para testar o modo demo em janela:"
Write-Host "  `"$OutputDir\PainelGaragem.exe`" --demo --janela"
