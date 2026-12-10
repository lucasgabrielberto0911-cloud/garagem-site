import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { AdminShell } from "@/components/admin/AdminShell";
import "./admin.css";
import { ReservationExpiry } from "@/components/admin/ReservationExpiry";

const promoStoryArchivo = Archivo({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["wdth"],
  variable: "--font-promo-story",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "Painel | Garagem",
  robots: { index: false, follow: false, nocache: true },
  alternates: { canonical: "/admin" },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div
      className={`contents ${promoStoryArchivo.variable}`}
      data-promo-story-font={promoStoryArchivo.style.fontFamily}
    >
      <AdminShell>
        <ReservationExpiry />
        {children}
      </AdminShell>
    </div>
  );
}
