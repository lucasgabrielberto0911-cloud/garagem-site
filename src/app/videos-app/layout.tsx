import type { Metadata } from "next";
import { VideosPwaRegister } from "@/components/videos/VideosPwaRegister";

export const metadata: Metadata = {
  title: {
    default: "Garagem Vídeos",
    template: "%s | Garagem Vídeos",
  },
  description: "Envio direto de vídeos brutos da Garagem para o Google Drive.",
  applicationName: "Garagem Vídeos",
  manifest: "/manifest.webmanifest",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
  openGraph: null,
  twitter: null,
  keywords: null,
  icons: {
    icon: "/videos-icons/icon-192.png",
    shortcut: "/videos-icons/icon-192.png",
    apple: "/videos-icons/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "Garagem Vídeos",
    statusBarStyle: "black-translucent",
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
  formatDetection: { telephone: false },
};

export default function VideosAppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div
      data-videos-app="1"
      className="min-h-dvh bg-asphalt text-cream selection:bg-brand selection:text-cream"
    >
      <VideosPwaRegister />
      {children}
    </div>
  );
}
