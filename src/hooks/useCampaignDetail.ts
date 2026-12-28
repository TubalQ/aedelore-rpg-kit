"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCampaign,
  useUpdateCampaign,
  useDeleteCampaign,
  useCampaignPlayers,
} from "@/hooks/useCampaigns";
import { useCampaignSessions, useCreateSession, useDeleteSession } from "@/hooks/useSessions";
import { useT } from "@/lib/i18n";
import { campaignBasePath, campaignTabs, parseCampaignTab, type CampaignDetailMode, type CampaignTab } from "@/lib/campaign/tabs";

/**
 * The DM's campaign page: the campaign, its tab, editing it, deleting it and
 * its sessions. In "catalog" mode it is a ready campaign in the admin's
 * catalog, under /published-campaigns, without players.
 */
export function useCampaignDetail(campaignId: number, mode: CampaignDetailMode = "campaign") {
  const { t } = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const basePath = campaignBasePath(mode);
  const tabs = campaignTabs(mode);
  const { data: campaign, isLoading, error } = useCampaign(campaignId);
  const { data: players } = useCampaignPlayers(mode === "catalog" ? 0 : campaignId);
  const { data: sessions } = useCampaignSessions(campaignId);
  const updateMutation = useUpdateCampaign(campaignId);
  const deleteMutation = useDeleteCampaign();
  const createSessionMutation = useCreateSession(campaignId);
  const deleteSessionMutation = useDeleteSession(campaignId);

  // The tab lives in the URL (?tab=...), so reload and Back keep it.
  const [activeTab, setActiveTabState] = useState<CampaignTab>(() => parseCampaignTab(searchParams.get("tab"), tabs));
  function setActiveTab(tab: CampaignTab) {
    setActiveTabState(tab);
    router.replace(`${basePath}/${campaignId}?tab=${tab}`, { scroll: false });
  }
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");

  function startEditing() {
    if (!campaign) return;
    setEditName(campaign.name);
    setEditDesc(campaign.description ?? "");
    setIsEditing(true);
  }

  // Failures are shown by the global mutation error toast.
  function saveEdit() {
    if (!editName.trim()) return;
    updateMutation.mutate(
      { name: editName.trim(), description: editDesc.trim() },
      { onSuccess: () => setIsEditing(false) },
    );
  }

  function handleDelete() {
    if (!confirm(t("campaign.deleteCampaignConfirm"))) return;
    deleteMutation.mutate(campaignId, { onSuccess: () => router.push(basePath) });
  }

  function handleCreateSession() {
    createSessionMutation.mutate({}, { onSuccess: (result) => router.push(`/sessions/${result.id}`) });
  }

  function handleDeleteSession(sessionId: number) {
    if (!confirm(t("campaign.deleteSessionConfirm"))) return;
    deleteSessionMutation.mutate(sessionId);
  }

  return {
    campaign, isLoading, error, sessions,
    playerCount: players?.length ?? 0,
    /** Whether the player list has been read: before it, no count says the campaign has none. */
    playersLoaded: players !== undefined,
    sessionCount: sessions?.length ?? 0,
    tabs, activeTab, setActiveTab,
    isEditing, setIsEditing, editName, setEditName, editDesc, setEditDesc,
    startEditing, saveEdit, savePending: updateMutation.isPending,
    handleDelete, handleCreateSession, createPending: createSessionMutation.isPending, handleDeleteSession,
  };
}
