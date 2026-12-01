import { isLeadStatus, isLeadSource } from "@/lib/leads";
import { normalizeBrazilPhone } from "@/lib/phone-br";

export function leadSearchWhere(input: {
  status?: string | null;
  q?: string | null;
  origem?: string | null;
  includePhoneNormalized?: boolean;
}) {
  const q = (input.q || "").trim();
  const digits = q.replace(/\D/g, "");
  const plate = q.replace(/[^a-zA-Z0-9]/g, "");
  const includePhoneNormalized = input.includePhoneNormalized ?? true;
  const normalizedPhone = digits ? normalizeBrazilPhone(q) : null;
  const withoutCountry =
    digits.startsWith("55") && digits.length >= 4 && digits.length <= 13
      ? digits.slice(2)
      : "";
  const phoneVariants = [
    ...new Set(
      [digits, normalizedPhone, withoutCountry].filter((value): value is string =>
        Boolean(value),
      ),
    ),
  ];
  const normalizedVariants = normalizedPhone
    ? [normalizedPhone]
    : phoneVariants;

  return {
    ...(isLeadStatus(input.status || "") ? { status: input.status! } : {}),
    ...(isLeadSource(input.origem || "") ? { source: input.origem! } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { vehicleInfo: { contains: q, mode: "insensitive" as const } },
            { notes: { contains: q, mode: "insensitive" as const } },
            ...(plate
              ? [{ plate: { contains: plate, mode: "insensitive" as const } }]
              : []),
            ...(digits && q !== digits ? [{ phone: { contains: q } }] : []),
            ...phoneVariants.map((variant) => ({
              phone: { contains: variant },
            })),
            ...(includePhoneNormalized
              ? normalizedVariants.map((variant) => ({
                  phoneNormalized: { contains: variant },
                }))
              : []),
          ],
        }
      : {}),
  };
}
