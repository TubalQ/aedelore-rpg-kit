import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/config";
import { T } from "@/components/ui/t";
import { ReadyCampaignList } from "@/components/ready-campaign/ready-campaign-list";

// Färdiga kampanjer: every signed-in user's list of the published ready campaigns.
export default async function ReadyCampaignsPage() {
  const session = await auth();
  if (!session) redirect("/login?callbackUrl=/ready-campaigns");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-text-base"><T k="readyCampaign.title" /></h1>
        <p className="mt-1 text-sm text-text-muted"><T k="readyCampaign.intro" /></p>
      </div>
      {/* The list reads its language filter from the URL. */}
      <Suspense fallback={<p className="text-text-muted"><T k="readyCampaign.loading" /></p>}>
        <ReadyCampaignList />
      </Suspense>
    </div>
  );
}
