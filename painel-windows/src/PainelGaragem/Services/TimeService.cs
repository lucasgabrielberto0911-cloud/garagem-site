using System;
using System.Globalization;

namespace PainelGaragem.Services;

/// <summary>
/// Formatação de datas, meses e moeda em pt-BR no fuso horário America/Sao_Paulo.
/// </summary>
public static class TimeService
{
    public static readonly CultureInfo PtBr = CultureInfo.GetCultureInfo("pt-BR");

    public static readonly TimeZoneInfo SaoPauloZone = ResolveSaoPauloZone();

    private static TimeZoneInfo ResolveSaoPauloZone()
    {
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById("E. South America Standard Time");
        }
        catch (TimeZoneNotFoundException)
        {
            try
            {
                return TimeZoneInfo.FindSystemTimeZoneById("America/Sao_Paulo");
            }
            catch (TimeZoneNotFoundException)
            {
                return TimeZoneInfo.CreateCustomTimeZone(
                    "America/Sao_Paulo",
                    TimeSpan.FromHours(-3),
                    "Horário de Brasília",
                    "Horário Padrão de Brasília");
            }
        }
    }

    public static DateTimeOffset NowSaoPaulo() =>
        TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, SaoPauloZone);

    public static DateTimeOffset? ParseToSaoPaulo(string? isoTimestamp)
    {
        if (string.IsNullOrWhiteSpace(isoTimestamp)) return null;
        if (!DateTimeOffset.TryParse(
                isoTimestamp,
                CultureInfo.InvariantCulture,
                DateTimeStyles.RoundtripKind,
                out var parsed))
        {
            return null;
        }
        return TimeZoneInfo.ConvertTime(parsed, SaoPauloZone);
    }

    public static string FormatHeaderClock(DateTimeOffset now)
    {
        var dayOfWeek = now.ToString("dddd", PtBr);
        if (dayOfWeek.Length > 0)
        {
            dayOfWeek = char.ToUpper(dayOfWeek[0], PtBr) + dayOfWeek.Substring(1);
        }
        return $"{dayOfWeek}, {now.ToString("dd/MM", PtBr)} · {now.ToString("HH:mm", PtBr)}";
    }

    public static string FormatUpdatedAt(DateTimeOffset? timestamp)
    {
        if (timestamp is null) return "Aguardando primeira leitura";
        var local = TimeZoneInfo.ConvertTime(timestamp.Value, SaoPauloZone);
        return $"{local.ToString("dd/MM/yyyy", PtBr)} às {local.ToString("HH:mm", PtBr)}";
    }

    public static string FormatMonthReference(string? yyyyMm, DateTimeOffset fallbackNow)
    {
        if (!string.IsNullOrWhiteSpace(yyyyMm) &&
            DateTime.TryParseExact(
                yyyyMm.Trim() + "-01",
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var parsed))
        {
            var label = parsed.ToString("MMMM/yyyy", PtBr);
            return label.Length > 0 ? char.ToUpper(label[0], PtBr) + label.Substring(1) : label;
        }

        var fallback = fallbackNow.ToString("MMMM/yyyy", PtBr);
        return fallback.Length > 0 ? char.ToUpper(fallback[0], PtBr) + fallback.Substring(1) : fallback;
    }

    public static string FormatCurrencyBrl(decimal value)
    {
        return value.ToString("C2", PtBr);
    }
}
