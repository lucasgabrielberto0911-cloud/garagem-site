import { redirect } from "next/navigation";
import { getVideosSession } from "@/lib/videos-auth";
import { VideosLoginForm } from "@/components/videos/VideosLoginForm";

export const metadata = {
  title: "Entrar",
};

export default async function VideosLoginPage() {
  const session = await getVideosSession();
  if (session) {
    redirect("/");
  }

  return <VideosLoginForm />;
}
