import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/config";
import { ReadyCampaignReader } from "@/components/ready-campaign/ready-campaign-reader";

type Params = { params: Promise<{ id: string }> };

// One ready campaign to read before an import. Signed out, the way back
// here goes through sign-in (also with a stale cookie the proxy let through).
export default async function ReadyCampaignPage({ params }: Params) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect(`/login?callbackUrl=${encodeURIComponent(`/ready-campaigns/${id}`)}`);
  return <ReadyCampaignReader id={Number(id)} />;
}
