import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth/config";
import { T } from "@/components/ui/t";
import { CampaignDetail } from "@/components/campaign/campaign-detail";

type Params = { params: Promise<{ id: string }> };

// One of the admin's ready campaigns, edited with the campaign's own
// views: its sessions and stash, without players, chat or live updates.
export default async function PublishedCampaignPage({ params }: Params) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.isAdmin) notFound();
  return (
    <div className="space-y-4">
      <Link href="/published-campaigns" className="text-sm text-text-muted hover:text-accent-gold">
        ← <T k="publishedCampaign.back" />
      </Link>
      <CampaignDetail campaignId={Number(id)} mode="catalog" />
    </div>
  );
}
