<#
.SYNOPSIS
    Executa o Painel de controle Garagem em modo demo + janela (--demo --janela),
    aguarda a janela renderizar completamente e captura print-demo.png da janela do painel,
    além de evidência curta da animação de brilho/reflexo na logo (GIF e quadros PNG).
.DESCRIPTION
    Pensado para validação visual em Windows (inclusive GitHub Actions windows-latest).
    Usa EnumWindows + PrintWindow(PW_RENDERFULLCONTENT) com fallback para CopyFromScreen
    e valida o conteúdo do PNG e da animação para garantir captura real da interface.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ExePath,

    [Parameter(Mandatory = $true)]
    [string]$OutputPath,

    [string]$LogoGifPath = "",

    [string]$LogoFrame1Path = "",

    [string]$LogoFrame2Path = "",

    [int]$TimeoutSeconds = 35
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $ExePath)) {
    throw "Executável não encontrado: $ExePath"
}

$resolvedExe = (Resolve-Path -LiteralPath $ExePath).Path
$workingDir = Split-Path -Parent $resolvedExe

$OutputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
if (-not [string]::IsNullOrWhiteSpace($LogoGifPath)) {
    $LogoGifPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($LogoGifPath)
}
if (-not [string]::IsNullOrWhiteSpace($LogoFrame1Path)) {
    $LogoFrame1Path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($LogoFrame1Path)
}
if (-not [string]::IsNullOrWhiteSpace($LogoFrame2Path)) {
    $LogoFrame2Path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($LogoFrame2Path)
}

foreach ($targetPath in @($OutputPath, $LogoGifPath, $LogoFrame1Path, $LogoFrame2Path)) {
    if ([string]::IsNullOrWhiteSpace($targetPath)) { continue }
    $targetDir = Split-Path -Parent $targetPath
    if (-not [string]::IsNullOrWhiteSpace($targetDir) -and -not (Test-Path -LiteralPath $targetDir)) {
        New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
    }
}

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class PanelCaptureHelper
{
    public const int SW_RESTORE = 9;
    public const uint PW_RENDERFULLCONTENT = 0x00000002;
    public const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    private const int ENUM_CURRENT_SETTINGS = -1;
    private const int CDS_UPDATEREGISTRY = 0x01;
    private const int DISP_CHANGE_SUCCESSFUL = 0;

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;

        public int Width
        {
            get { return Right - Left; }
        }

        public int Height
        {
            get { return Bottom - Top; }
        }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DEVMODE
    {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string dmDeviceName;
        public ushort dmSpecVersion;
        public ushort dmDriverVersion;
        public ushort dmSize;
        public ushort dmDriverExtra;
        public uint dmFields;
        public int dmPositionX;
        public int dmPositionY;
        public uint dmDisplayOrientation;
        public uint dmDisplayFixedOutput;
        public short dmColor;
        public short dmDuplex;
        public short dmYResolution;
        public short dmTTOption;
        public short dmCollate;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string dmFormName;
        public ushort dmLogPixels;
        public uint dmBitsPerPel;
        public uint dmPelsWidth;
        public uint dmPelsHeight;
        public uint dmDisplayFlags;
        public uint dmDisplayFrequency;
        public uint dmICMMethod;
        public uint dmICMIntent;
        public uint dmMediaType;
        public uint dmDitherType;
        public uint dmReserved1;
        public uint dmReserved2;
        public uint dmPanningWidth;
        public uint dmPanningHeight;
    }

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplaySettings(string deviceName, int modeNum, ref DEVMODE devMode);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int ChangeDisplaySettings(ref DEVMODE devMode, int flags);

    public static string TryEnsureWidescreenResolution()
    {
        try
        {
            var current = new DEVMODE { dmSize = (ushort)Marshal.SizeOf(typeof(DEVMODE)) };
            if (EnumDisplaySettings(null, ENUM_CURRENT_SETTINGS, ref current) &&
                current.dmPelsWidth >= 1360 && current.dmPelsHeight >= 768)
            {
                return string.Format("{0}x{1} (mantida)", current.dmPelsWidth, current.dmPelsHeight);
            }

            uint[][] preferred = new uint[][]
            {
                new uint[] { 1440u, 900u },
                new uint[] { 1366u, 768u },
                new uint[] { 1600u, 900u },
                new uint[] { 1920u, 1080u },
                new uint[] { 1280u, 800u }
            };

            foreach (uint[] target in preferred)
            {
                int modeIndex = 0;
                var candidate = new DEVMODE { dmSize = (ushort)Marshal.SizeOf(typeof(DEVMODE)) };
                while (EnumDisplaySettings(null, modeIndex++, ref candidate))
                {
                    if (candidate.dmPelsWidth == target[0] &&
                        candidate.dmPelsHeight == target[1] &&
                        candidate.dmBitsPerPel >= 24)
                    {
                        if (ChangeDisplaySettings(ref candidate, CDS_UPDATEREGISTRY) == DISP_CHANGE_SUCCESSFUL)
                        {
                            return string.Format("{0}x{1} (ajustada)", candidate.dmPelsWidth, candidate.dmPelsHeight);
                        }
                        break;
                    }
                }
            }

            return string.Format("{0}x{1} (padrão da VM)", current.dmPelsWidth, current.dmPelsHeight);
        }
        catch
        {
            return "indisponível";
        }
    }

    public static IntPtr FindPanelWindow(int processId)
    {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hWnd)) return true;

            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            if ((int)pid != processId) return true;

            var sb = new StringBuilder(256);
            GetWindowText(hWnd, sb, sb.Capacity);
            string title = sb.ToString();

            RECT rect;
            if (!GetWindowRect(hWnd, out rect)) return true;
            if (rect.Width < 800 || rect.Height < 500) return true;

            if (title.IndexOf("Painel", StringComparison.OrdinalIgnoreCase) >= 0 ||
                title.IndexOf("Garagem", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                found = hWnd;
                return false;
            }

            if (found == IntPtr.Zero)
            {
                found = hWnd;
            }
            return true;
        }, IntPtr.Zero);

        return found;
    }

    public static RECT GetBestWindowBounds(IntPtr hWnd)
    {
        RECT dwmRect;
        if (DwmGetWindowAttribute(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out dwmRect, Marshal.SizeOf(typeof(RECT))) == 0 &&
            dwmRect.Width > 0 && dwmRect.Height > 0)
        {
            return dwmRect;
        }
        RECT rect;
        GetWindowRect(hWnd, out rect);
        return rect;
    }

    public static Bitmap CaptureViaPrintWindow(IntPtr hWnd, uint flags)
    {
        RECT rect;
        if (!GetWindowRect(hWnd, out rect) || rect.Width <= 0 || rect.Height <= 0)
        {
            return null;
        }

        var bmp = new Bitmap(rect.Width, rect.Height, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bmp))
        {
            g.Clear(Color.FromArgb(13, 13, 15));
            IntPtr hdc = g.GetHdc();
            try
            {
                bool ok = PrintWindow(hWnd, hdc, flags);
                if (!ok)
                {
                    bmp.Dispose();
                    return null;
                }
            }
            finally
            {
                g.ReleaseHdc(hdc);
            }
        }
        return bmp;
    }

    public static Bitmap CaptureViaScreen(IntPtr hWnd)
    {
        RECT rect = GetBestWindowBounds(hWnd);
        if (rect.Width <= 0 || rect.Height <= 0)
        {
            return null;
        }

        var bmp = new Bitmap(rect.Width, rect.Height, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bmp))
        {
            g.CopyFromScreen(rect.Left, rect.Top, 0, 0, new Size(rect.Width, rect.Height), CopyPixelOperation.SourceCopy);
        }
        return bmp;
    }

    public static string ValidatePanelBitmap(Bitmap bmp, out bool isValid)
    {
        isValid = false;
        if (bmp == null || bmp.Width < 800 || bmp.Height < 500)
        {
            return "bitmap nulo ou menor que 800x500";
        }

        var distinctColors = new HashSet<int>();
        int darkAsphaltCount = 0;
        int brightTextCount = 0;
        int brandRedCount = 0;

        int stepX = Math.Max(1, bmp.Width / 80);
        int stepY = Math.Max(1, bmp.Height / 50);

        for (int y = 4; y < bmp.Height - 4; y += stepY)
        {
            for (int x = 4; x < bmp.Width - 4; x += stepX)
            {
                Color c = bmp.GetPixel(x, y);
                int quantized = ((c.R >> 3) << 10) | ((c.G >> 3) << 5) | (c.B >> 3);
                distinctColors.Add(quantized);

                if (c.R <= 42 && c.G <= 42 && c.B <= 50 && (c.R + c.G + c.B) >= 12)
                {
                    darkAsphaltCount++;
                }
                if (c.R >= 175 && c.G >= 170 && c.B >= 165)
                {
                    brightTextCount++;
                }
                if (c.R >= 150 && c.G <= 65 && c.B <= 65)
                {
                    brandRedCount++;
                }
            }
        }

        isValid = distinctColors.Count >= 12 &&
                  darkAsphaltCount >= 60 &&
                  (brightTextCount >= 4 || brandRedCount >= 2);

        return string.Format(
            "dim={0}x{1}, cores={2}, asfalto={3}, textoClaro={4}, vermelho={5}",
            bmp.Width, bmp.Height, distinctColors.Count, darkAsphaltCount, brightTextCount, brandRedCount);
    }

    public static Rectangle DetectLogoCropRect(Bitmap bmp)
    {
        if (bmp == null)
        {
            return new Rectangle(10, 42, 220, 64);
        }

        int scanMinX = 10;
        int scanMaxX = Math.Min(bmp.Width - 10, Math.Max(280, bmp.Width / 3));
        int scanMinY = Math.Min(bmp.Height - 10, 44);
        int scanMaxY = Math.Min(bmp.Height - 10, Math.Max(140, bmp.Height / 4));

        int minX = bmp.Width;
        int minY = bmp.Height;
        int maxX = -1;
        int maxY = -1;

        for (int y = scanMinY; y < scanMaxY; y++)
        {
            for (int x = scanMinX; x < scanMaxX; x++)
            {
                Color c = bmp.GetPixel(x, y);
                if (c.R >= 170 && c.G <= 70 && c.B <= 70)
                {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }

        if (maxX > minX + 40 && maxY > minY + 8)
        {
            int left = Math.Max(8, minX - 24);
            int top = Math.Max(38, minY - 22);
            int right = Math.Min(bmp.Width - 1, maxX + 24);
            int bottom = Math.Min(bmp.Height - 1, maxY + 22);
            return new Rectangle(left, top, right - left + 1, bottom - top + 1);
        }

        int fallbackW = Math.Min(230, Math.Max(60, bmp.Width - 20));
        int fallbackH = Math.Min(68, Math.Max(40, bmp.Height - 50));
        return new Rectangle(10, 42, fallbackW, fallbackH);
    }

    public static Bitmap CropBitmap(Bitmap source, Rectangle rect)
    {
        int x = Math.Max(0, Math.Min(rect.X, source.Width - 1));
        int y = Math.Max(0, Math.Min(rect.Y, source.Height - 1));
        int w = Math.Max(1, Math.Min(rect.Width, source.Width - x));
        int h = Math.Max(1, Math.Min(rect.Height, source.Height - y));

        var cropped = new Bitmap(w, h, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(cropped))
        {
            g.DrawImage(source, new Rectangle(0, 0, w, h), new Rectangle(x, y, w, h), GraphicsUnit.Pixel);
        }
        return cropped;
    }

    public static long MeasureLogoSheenScore(Bitmap crop)
    {
        if (crop == null || crop.Width <= 0 || crop.Height <= 0)
        {
            return 0;
        }

        Rectangle lockRect = new Rectangle(0, 0, crop.Width, crop.Height);
        BitmapData data = crop.LockBits(lockRect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            int byteCount = Math.Abs(data.Stride) * crop.Height;
            byte[] buffer = new byte[byteCount];
            Marshal.Copy(data.Scan0, buffer, 0, byteCount);

            long score = 0;
            int stride = Math.Abs(data.Stride);
            for (int y = 0; y < crop.Height; y++)
            {
                int rowOffset = y * stride;
                for (int x = 0; x < crop.Width; x++)
                {
                    int idx = rowOffset + (x * 4);
                    int b = buffer[idx];
                    int g = buffer[idx + 1];
                    int r = buffer[idx + 2];

                    // Mede o componente branco/rosado somente sobre os pixels vermelhos da logo.
                    if (r >= 160)
                    {
                        int whiteComponent = Math.Min(g, b) - 45;
                        if (whiteComponent > 0)
                        {
                            score += whiteComponent;
                        }
                    }
                }
            }
            return score;
        }
        finally
        {
            crop.UnlockBits(data);
        }
    }

    public static void SaveAnimatedGif(Bitmap[] frames, int[] delaysCs, string outputPath)
    {
        if (frames == null || frames.Length == 0)
        {
            throw new ArgumentException("Nenhum quadro informado para gerar o GIF.");
        }

        byte[] header89a = Encoding.ASCII.GetBytes("GIF89a");
        byte[] netscapeExt = new byte[]
        {
            0x21, 0xFF, 0x0B,
            (byte)'N', (byte)'E', (byte)'T', (byte)'S', (byte)'C', (byte)'A', (byte)'P', (byte)'E', (byte)'2', (byte)'.', (byte)'0',
            0x03, 0x01, 0x00, 0x00, 0x00
        };

        using (var fs = new FileStream(outputPath, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            for (int i = 0; i < frames.Length; i++)
            {
                byte[] raw;
                using (var ms = new MemoryStream())
                {
                    frames[i].Save(ms, ImageFormat.Gif);
                    raw = ms.ToArray();
                }

                if (raw.Length < 14)
                {
                    throw new InvalidOperationException("Quadro GIF inválido gerado pelo GDI+.");
                }

                byte lsdPacked = raw[10];
                bool hasGct = (lsdPacked & 0x80) != 0;
                int gctLen = hasGct ? (3 * (1 << ((lsdPacked & 0x07) + 1))) : 0;
                int pos = 13 + gctLen;

                if (i == 0)
                {
                    fs.Write(header89a, 0, header89a.Length);
                    fs.Write(raw, 6, 7);
                    if (gctLen > 0)
                    {
                        fs.Write(raw, 13, gctLen);
                    }
                    fs.Write(netscapeExt, 0, netscapeExt.Length);
                }

                // Avança extensões anteriores ao descritor de imagem (0x2C)
                while (pos < raw.Length && raw[pos] == 0x21)
                {
                    pos += 2;
                    while (pos < raw.Length && raw[pos] != 0)
                    {
                        pos += 1 + raw[pos];
                    }
                    pos++;
                }

                if (pos + 10 > raw.Length || raw[pos] != 0x2C)
                {
                    throw new InvalidOperationException("Descritor de imagem GIF (0x2C) não encontrado.");
                }

                int delay = (delaysCs != null && i < delaysCs.Length) ? Math.Max(2, delaysCs[i]) : 8;
                byte[] gce = new byte[]
                {
                    0x21, 0xF9, 0x04, 0x04,
                    (byte)(delay & 0xFF),
                    (byte)((delay >> 8) & 0xFF),
                    0x00, 0x00
                };
                fs.Write(gce, 0, gce.Length);

                byte[] imgDesc = new byte[10];
                Array.Copy(raw, pos, imgDesc, 0, 10);
                pos += 10;

                bool hasLct = (imgDesc[9] & 0x80) != 0;
                if (!hasLct && gctLen > 0)
                {
                    // Preserva a paleta exata de cada quadro como Local Color Table
                    imgDesc[9] = (byte)((imgDesc[9] & 0x78) | 0x80 | (lsdPacked & 0x07));
                    fs.Write(imgDesc, 0, 10);
                    fs.Write(raw, 13, gctLen);
                }
                else
                {
                    fs.Write(imgDesc, 0, 10);
                    if (hasLct)
                    {
                        int lctLen = 3 * (1 << ((imgDesc[9] & 0x07) + 1));
                        fs.Write(raw, pos, lctLen);
                        pos += lctLen;
                    }
                }

                if (pos >= raw.Length)
                {
                    throw new InvalidOperationException("Dados LZW ausentes no quadro GIF.");
                }

                // LZW minimum code size + sub-blocos até terminador 0x00
                fs.WriteByte(raw[pos]);
                pos++;
                while (pos < raw.Length)
                {
                    int blockLen = raw[pos];
                    fs.WriteByte((byte)blockLen);
                    pos++;
                    if (blockLen == 0)
                    {
                        break;
                    }
                    fs.Write(raw, pos, blockLen);
                    pos += blockLen;
                }
            }

            fs.WriteByte(0x3B);
        }
    }
}
"@

$resInfo = [PanelCaptureHelper]::TryEnsureWidescreenResolution()
Write-Host "Resolução de vídeo: $resInfo"

$proc = $null
try {
    Write-Host "Iniciando $resolvedExe --demo --janela ..."
    $proc = Start-Process -FilePath $resolvedExe `
        -ArgumentList "--demo", "--janela" `
        -WorkingDirectory $workingDir `
        -PassThru

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $hwnd = [IntPtr]::Zero

    while ((Get-Date) -lt $deadline) {
        if ($proc.HasExited) {
            throw "PainelGaragem encerrou inesperadamente (ExitCode=$($proc.ExitCode)) antes de abrir a janela."
        }

        $hwnd = [PanelCaptureHelper]::FindPanelWindow($proc.Id)
        if ($hwnd -ne [IntPtr]::Zero) {
            break
        }
        Start-Sleep -Milliseconds 250
    }

    if ($hwnd -eq [IntPtr]::Zero) {
        throw "Timeout ($TimeoutSeconds s) aguardando a janela do Painel de controle Garagem abrir."
    }

    Write-Host "Janela encontrada (HWND=$hwnd). Aguardando renderização e animações..."
    [void][PanelCaptureHelper]::ShowWindow($hwnd, [PanelCaptureHelper]::SW_RESTORE)
    [void][PanelCaptureHelper]::SetForegroundWindow($hwnd)

    # Aguarda carregamento do JSON demo e término suave da animação de entrada (< 0.8s)
    Start-Sleep -Milliseconds 3500
    [void][PanelCaptureHelper]::SetForegroundWindow($hwnd)
    Start-Sleep -Milliseconds 400

    $captured = $null
    $captureMethod = ""
    $captureAction = $null
    $summary = ""

    $attempts = @(
        @{ Name = "PrintWindow(PW_RENDERFULLCONTENT)"; Action = { [PanelCaptureHelper]::CaptureViaPrintWindow($hwnd, [PanelCaptureHelper]::PW_RENDERFULLCONTENT) } },
        @{ Name = "CopyFromScreen(WindowBounds)";      Action = { [PanelCaptureHelper]::CaptureViaScreen($hwnd) } },
        @{ Name = "PrintWindow(Default)";              Action = { [PanelCaptureHelper]::CaptureViaPrintWindow($hwnd, 0) } }
    )

    foreach ($attempt in $attempts) {
        $bmp = & $attempt.Action
        if ($null -eq $bmp) {
            Write-Host "Tentativa $($attempt.Name): retornou nulo."
            continue
        }

        $valid = $false
        $stats = [PanelCaptureHelper]::ValidatePanelBitmap($bmp, [ref]$valid)
        Write-Host "Tentativa $($attempt.Name): $stats (válido=$valid)"

        if ($valid) {
            $captured = $bmp
            $captureMethod = $attempt.Name
            $captureAction = $attempt.Action
            $summary = $stats
            break
        }
        $bmp.Dispose()
    }

    if ($null -eq $captured) {
        throw "Nenhuma captura gerou uma imagem válida da janela do painel (evitando salvar tela preta ou área de trabalho vazia)."
    }

    $logoRect = [PanelCaptureHelper]::DetectLogoCropRect($captured)
    $needAnimEvidence = (-not [string]::IsNullOrWhiteSpace($LogoGifPath)) -or
                        (-not [string]::IsNullOrWhiteSpace($LogoFrame1Path)) -or
                        (-not [string]::IsNullOrWhiteSpace($LogoFrame2Path))

    $samples = New-Object System.Collections.ArrayList
    try {
        $captured.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
        if ($needAnimEvidence) {
            $initialCrop = [PanelCaptureHelper]::CropBitmap($captured, $logoRect)
            $initialScore = [PanelCaptureHelper]::MeasureLogoSheenScore($initialCrop)
            [void]$samples.Add(@{ Bitmap = $initialCrop; Score = $initialScore; ElapsedMs = 0 })
        }
    }
    finally {
        $captured.Dispose()
    }

    if (-not (Test-Path -LiteralPath $OutputPath)) {
        throw "Arquivo de print não foi gravado em $OutputPath."
    }

    $fileInfo = Get-Item -LiteralPath $OutputPath
    if ($fileInfo.Length -lt 15000) {
        throw "Arquivo de print muito pequeno ($($fileInfo.Length) bytes); possível falha na captura."
    }

    Write-Host "Print salvo com sucesso via $captureMethod ($summary, $($fileInfo.Length) bytes): $OutputPath" -ForegroundColor Green

    if ($needAnimEvidence) {
        try {
            Write-Host "Capturando animação de brilho na logo (região $($logoRect.X),$($logoRect.Y) $($logoRect.Width)x$($logoRect.Height))..."
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            $maxAnimMs = 14500
            $sampleIntervalMs = 80
            $minScore = [long]$samples[0].Score
            $maxScore = [long]$samples[0].Score
            $sawRise = $false
            $quietAfterPeak = 0

            while ($sw.ElapsedMilliseconds -lt $maxAnimMs) {
                if ($proc.HasExited) {
                    throw "PainelGaragem encerrou inesperadamente durante a captura da animação da logo."
                }

                $tickStart = $sw.ElapsedMilliseconds
                $frameFull = & $captureAction
                if ($null -ne $frameFull) {
                    try {
                        $crop = [PanelCaptureHelper]::CropBitmap($frameFull, $logoRect)
                        $score = [long][PanelCaptureHelper]::MeasureLogoSheenScore($crop)
                        [void]$samples.Add(@{ Bitmap = $crop; Score = $score; ElapsedMs = $sw.ElapsedMilliseconds })

                        if ($score -lt $minScore) { $minScore = $score }
                        if ($score -gt $maxScore) { $maxScore = $score }

                        if ($score -ge ($minScore + 1200)) {
                            $sawRise = $true
                            $quietAfterPeak = 0
                        }
                        elseif ($sawRise -and $score -le ($minScore + 300)) {
                            $quietAfterPeak++
                            if ($quietAfterPeak -ge 6) {
                                break
                            }
                        }
                    }
                    finally {
                        $frameFull.Dispose()
                    }
                }

                $elapsedStep = $sw.ElapsedMilliseconds - $tickStart
                $sleepMs = $sampleIntervalMs - [int]$elapsedStep
                if ($sleepMs -gt 10) {
                    Start-Sleep -Milliseconds $sleepMs
                }
            }

            $peakIdx = 0
            $bestMinIdx = 0
            for ($i = 0; $i -lt $samples.Count; $i++) {
                if ($samples[$i].Score -gt $samples[$peakIdx].Score) { $peakIdx = $i }
                if ($samples[$i].Score -lt $samples[$bestMinIdx].Score) { $bestMinIdx = $i }
            }

            $deltaScore = $samples[$peakIdx].Score - $samples[$bestMinIdx].Score
            Write-Host "Amostras da logo: $($samples.Count), repouso=$($samples[$bestMinIdx].Score), pico=$($samples[$peakIdx].Score) (delta=$deltaScore)"

            if ($deltaScore -lt 500) {
                throw "Reflexo/brilho na logo não foi detectado durante a janela de captura (delta=$deltaScore)."
            }

            $activeThreshold = $samples[$bestMinIdx].Score + [Math]::Max([long]200, [long]($deltaScore * 0.08))
            $sweepStartIdx = $peakIdx
            while ($sweepStartIdx -gt 0 -and $samples[$sweepStartIdx - 1].Score -gt $activeThreshold) {
                $sweepStartIdx--
            }
            $sweepEndIdx = $peakIdx
            while ($sweepEndIdx -lt ($samples.Count - 1) -and $samples[$sweepEndIdx + 1].Score -gt $activeThreshold) {
                $sweepEndIdx++
            }

            $restIdx = $bestMinIdx
            if ($sweepStartIdx -ge 3 -and $samples[$sweepStartIdx - 3].Score -le ($samples[$bestMinIdx].Score + 200)) {
                $restIdx = $sweepStartIdx - 3
            }

            if (-not [string]::IsNullOrWhiteSpace($LogoFrame1Path)) {
                $samples[$restIdx].Bitmap.Save($LogoFrame1Path, [System.Drawing.Imaging.ImageFormat]::Png)
                Write-Host "Quadro 1 (repouso) salvo em $LogoFrame1Path"
            }

            if (-not [string]::IsNullOrWhiteSpace($LogoFrame2Path)) {
                $samples[$peakIdx].Bitmap.Save($LogoFrame2Path, [System.Drawing.Imaging.ImageFormat]::Png)
                Write-Host "Quadro 2 (pico do brilho) salvo em $LogoFrame2Path"
            }

            if (-not [string]::IsNullOrWhiteSpace($LogoGifPath)) {
                $clipStart = [Math]::Max(0, $sweepStartIdx - 4)
                $clipEnd = [Math]::Min($samples.Count - 1, $sweepEndIdx + 4)

                # Limita a quantidade de quadros para manter o GIF curto (2-4 s) e leve
                $maxClipFrames = 40
                if (($clipEnd - $clipStart + 1) -gt $maxClipFrames) {
                    $half = [int]($maxClipFrames / 2)
                    $clipStart = [Math]::Max(0, $peakIdx - $half)
                    $clipEnd = [Math]::Min($samples.Count - 1, $clipStart + $maxClipFrames - 1)
                }

                $gifBitmaps = New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
                $gifDelays = New-Object 'System.Collections.Generic.List[int]'

                for ($i = $clipStart; $i -le $clipEnd; $i++) {
                    $gifBitmaps.Add($samples[$i].Bitmap)
                    if ($i -eq $clipStart) {
                        $gifDelays.Add(45)
                    }
                    elseif ($i -eq $clipEnd) {
                        $gifDelays.Add(55)
                    }
                    else {
                        $gifDelays.Add(8)
                    }
                }

                [PanelCaptureHelper]::SaveAnimatedGif($gifBitmaps.ToArray(), $gifDelays.ToArray(), $LogoGifPath)
                $gifInfo = Get-Item -LiteralPath $LogoGifPath
                Write-Host "GIF da animação salvo com sucesso ($($gifBitmaps.Count) quadros, $($gifInfo.Length) bytes): $LogoGifPath" -ForegroundColor Green
            }
        }
        finally {
            foreach ($sample in $samples) {
                if ($null -ne $sample.Bitmap) {
                    $sample.Bitmap.Dispose()
                }
            }
        }
    }
}
finally {
    if ($null -ne $proc -and -not $proc.HasExited) {
        Write-Host "Encerrando instância de teste do PainelGaragem (PID=$($proc.Id))..."
        try {
            $proc.Kill()
            $proc.WaitForExit(5000) | Out-Null
        }
        catch {
            # Processo já encerrado
        }
    }
}
