<#
.SYNOPSIS
    Remove os atalhos do Painel de controle Garagem da Área de trabalho e da pasta Inicializar do usuário.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$Paths = @(
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Painel Garagem.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Startup")) "Painel Garagem.lnk")
)

foreach ($Path in $Paths) {
    if (Test-Path -Path $Path) {
        Remove-Item -Path $Path -Force
        Write-Host "Removido: $Path" -ForegroundColor Green
    } else {
        Write-Host "Não encontrado (já limpo): $Path" -ForegroundColor DarkGray
    }
}
