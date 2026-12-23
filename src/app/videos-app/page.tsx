import { redirect } from "next/navigation";
import { getVideosSession } from "@/lib/videos-auth";
import { isVideosDriveConfigured } from "@/lib/videos-drive";
import { VideosUploadClient } from "@/components/videos/VideosUploadClient";

export default async function VideosHomePage() {
  const session = await getVideosSession();
  if (!session) {
    redirect("/login");
  }

  return (
    <VideosUploadClient
      configured={isVideosDriveConfigured()}
      adminEmail={session.email}
    />
  );
}
