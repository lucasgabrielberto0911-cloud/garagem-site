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
        return $"{FormatClockDate(now)} · {FormatClockTime(now)}";
    }

    public static string FormatClockTime(DateTimeOffset now)
    {
        return now.ToString("HH:mm", PtBr);
    }

    public static string FormatClockSeconds(DateTimeOffset now)
    {
        return now.ToString(":ss", PtBr);
    }

    public static string FormatClockDate(DateTimeOffset now)
    {
        var dayOfWeek = CapitalizeFirst(now.ToString("dddd", PtBr));
        var monthShort = now.ToString("MMM", PtBr).TrimEnd('.');
        return $"{dayOfWeek}, {now.ToString("dd", PtBr)} de {monthShort}";
    }

    public static string FormatUpdatedAt(DateTimeOffset? timestamp)
    {
        if (timestamp is null) return "aguardando primeira leitura";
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
            return CapitalizeFirst(parsed.ToString("MMMM/yyyy", PtBr));
        }

        return CapitalizeFirst(fallbackNow.ToString("MMMM/yyyy", PtBr));
    }

    public static string FormatMonthShort(string? yyyyMm)
    {
        if (!string.IsNullOrWhiteSpace(yyyyMm) &&
            DateTime.TryParseExact(
                yyyyMm.Trim() + "-01",
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var parsed))
        {
            return CapitalizeFirst(parsed.ToString("MMM", PtBr).TrimEnd('.'));
        }

        return "—";
    }

    public static string FormatCurrencyBrl(decimal value)
    {
        return value.ToString("C2", PtBr);
    }

    public static string FormatCurrencyWholeBrl(decimal value)
    {
        return value.ToString("C0", PtBr);
    }

    public static string FormatCurrencyNumber(decimal value)
    {
        return value.ToString("N2", PtBr);
    }

    private static string CapitalizeFirst(string text)
    {
        if (string.IsNullOrEmpty(text)) return text;
        return char.ToUpper(text[0], PtBr) + text.Substring(1);
    }
}
