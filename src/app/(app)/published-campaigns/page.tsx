import { Suspense } from "react";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth/config";
import { T } from "@/components/ui/t";
import { PublishedCampaignList } from "@/components/ready-campaign/published-campaign-list";

// Publicerade kampanjer: the admin's own catalog of ready campaigns.
export default async function PublishedCampaignsPage() {
  const session = await auth();
  if (!session?.user?.isAdmin) notFound();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-text-base"><T k="publishedCampaign.title" /></h1>
        <p className="mt-1 text-sm text-text-muted"><T k="publishedCampaign.intro" /></p>
      </div>
      {/* The list reads its language filter from the URL. */}
      <Suspense fallback={<p className="text-text-muted"><T k="readyCampaign.loading" /></p>}>
        <PublishedCampaignList />
      </Suspense>
    </div>
  );
}
