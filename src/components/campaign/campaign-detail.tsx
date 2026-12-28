"use client";

import { DmCharacterPanel } from "@/components/campaign/dm-character-panel";
import { DmTheftLog } from "@/components/campaign/dm-theft-log";
import { DmShopControl } from "@/components/campaign/dm-shop";
import { DmShopLog } from "@/components/campaign/dm-shop-log";
import { StashView } from "@/components/stash/stash-view";
import { PartyOverview } from "@/components/campaign/party-overview";
import { CampaignOverviewTab } from "@/components/campaign/campaign-overview-tab";
import { useT } from "@/lib/i18n";
import { loadErrorMessage } from "@/lib/api/error-message";
import { RefreshFailed } from "@/components/ui/refresh-failed";
import { useCampaignDetail } from "@/hooks/useCampaignDetail";
import { CampaignEditForm } from "./campaign-edit-form";
import { CampaignHeader } from "./campaign-header";
import { CampaignTabBar } from "./campaign-tab-bar";
import { CampaignSessionsTab } from "./campaign-sessions-tab";
import type { CampaignDetailMode } from "@/lib/campaign/tabs";

interface CampaignDetailProps {
  campaignId: number;
  /** "catalog": a ready campaign in the admin's catalog, under /published-campaigns. */
  mode?: CampaignDetailMode;
}

export function CampaignDetail({ campaignId, mode = "campaign" }: CampaignDetailProps) {
  const { t } = useT();
  const {
    campaign, isLoading, error, sessions, playerCount, playersLoaded, sessionCount, tabs, activeTab, setActiveTab,
    isEditing, setIsEditing, editName, setEditName, editDesc, setEditDesc, startEditing, saveEdit, savePending,
    handleDelete, handleCreateSession, createPending, handleDeleteSession,
  } = useCampaignDetail(campaignId, mode);
  const catalog = campaign?.catalogStatus && campaign.catalogLang ? { status: campaign.catalogStatus, lang: campaign.catalogLang } : null;

  if (isLoading) return <p className="text-text-muted">{t("campaign.loading")}</p>;
  if (error && !campaign) return <p className="text-accent-red">{loadErrorMessage(error, "campaign.loadError", "campaign.notFound")}</p>;
  if (!campaign) return <p className="text-accent-red">{t("campaign.notFound")}</p>;

  return (
    <div className="space-y-4">
      <RefreshFailed error={error} />
      {isEditing ? (
        <CampaignEditForm
          name={editName}
          description={editDesc}
          onName={setEditName}
          onDescription={setEditDesc}
          pending={savePending}
          onSave={saveEdit}
          onCancel={() => setIsEditing(false)}
        />
      ) : (
        <CampaignHeader
          name={campaign.name}
          playerCount={playerCount}
          catalog={catalog}
          sessionCount={sessionCount}
          onEdit={startEditing}
          onDelete={handleDelete}
        />
      )}

      <CampaignTabBar tabs={tabs} activeTab={activeTab} sessionCount={sessionCount} onTab={setActiveTab} />

      {/* Tab Content */}
      {activeTab === "overview" && (
        <CampaignOverviewTab campaign={campaign} withoutPlayers={playersLoaded && playerCount === 0} onStartEditing={startEditing} />
      )}

      {activeTab === "party" && (
        <div className="space-y-6">
          <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
            <h2 className="text-lg font-semibold text-text-base">{t("campaign.party")}</h2>
            <PartyOverview campaignId={campaignId} />
          </section>
          <DmShopControl campaignId={campaignId} />
          <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
            <h2 className="text-lg font-semibold text-text-base">{t("campaign.characters")}</h2>
            <DmCharacterPanel campaignId={campaignId} />
          </section>
          <DmTheftLog campaignId={campaignId} />
          <DmShopLog campaignId={campaignId} />
        </div>
      )}

      {activeTab === "box" && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-text-base">{t("box.title")}</h2>
          <StashView campaignId={campaignId} />
        </div>
      )}

      {activeTab === "sessions" && (
        <CampaignSessionsTab
          sessions={sessions}
          sessionCount={sessionCount}
          createPending={createPending}
          onCreate={handleCreateSession}
          onDelete={handleDeleteSession}
        />
      )}
    </div>
  );
}
