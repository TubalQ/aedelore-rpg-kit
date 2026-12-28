"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n";
import { useToastStore } from "@/stores/toast-store";
import { api } from "@/lib/api/client";
import { CAMPAIGNS_KEY } from "@/hooks/useCampaigns";
import type {
  CatalogCampaignAdminRow,
  CatalogStatus,
  CreateCatalogCampaignInput,
  ReadyCampaignImport,
  ReadyCampaignSummary,
  ReadyCampaignView,
  UpdateCatalogCampaignInput,
} from "@/lib/schemas/ready-campaign";
import type { Locale } from "@/lib/schemas/preferences";

// Ready campaigns: Färdiga kampanjer for every signed-in user, and the
// admin's Publicerade kampanjer.

const READY_CAMPAIGNS_KEY = ["ready-campaigns"] as const;
const readyCampaignKey = (id: number) => ["ready-campaigns", id] as const;
const PUBLISHED_CAMPAIGNS_KEY = ["published-campaigns"] as const;

/** The published ready campaigns. */
export function useReadyCampaigns() {
  return useQuery({
    queryKey: READY_CAMPAIGNS_KEY,
    queryFn: () => api<ReadyCampaignSummary[]>("/api/ready-campaigns"),
  });
}

/** One published ready campaign, to read before an import. */
export function useReadyCampaign(id: number) {
  return useQuery({
    queryKey: readyCampaignKey(id),
    queryFn: () => api<ReadyCampaignView>(`/api/ready-campaigns/${id}`),
    enabled: id > 0,
  });
}

/** Imports a ready campaign as a new campaign of the user's; the answer names it. */
export function useImportReadyCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<ReadyCampaignImport>(`/api/ready-campaigns/${id}/import`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
    },
  });
}

/** The admin's catalog, drafts included. */
export function usePublishedCampaigns() {
  return useQuery({
    queryKey: PUBLISHED_CAMPAIGNS_KEY,
    queryFn: () => api<CatalogCampaignAdminRow[]>("/api/published-campaigns"),
  });
}

/** The admin moves one of their campaigns into the catalog as a draft. */
export function useMoveToCatalog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCatalogCampaignInput) => api<{ id: number }>("/api/published-campaigns", { method: "POST", body: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
      qc.invalidateQueries({ queryKey: PUBLISHED_CAMPAIGNS_KEY });
    },
  });
}

/** The admin sets a catalog campaign's status or language. */
export function useUpdateCatalogCampaign(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateCatalogCampaignInput) =>
      api<{ id: number; status: CatalogStatus; lang: Locale }>(`/api/published-campaigns/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => {
      // The campaign row carries both (CampaignRow), and the lists show them.
      qc.invalidateQueries({ queryKey: [...CAMPAIGNS_KEY, id] });
      qc.invalidateQueries({ queryKey: PUBLISHED_CAMPAIGNS_KEY });
      qc.invalidateQueries({ queryKey: READY_CAMPAIGNS_KEY });
    },
  });
}

/**
 * "Move to Published campaigns" on an admin's campaign without players: asks
 * first, then opens the new draft in the admin's catalog.
 */
export function useMoveToCatalogAction(campaignId: number) {
  const { t, locale } = useT();
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);
  const move = useMoveToCatalog();
  function run(): void {
    if (!confirm(t("publishedCampaign.moveToCatalogConfirm"))) return;
    move.mutate(
      { campaignId, lang: locale },
      {
        onSuccess: ({ id }) => {
          addToast(t("publishedCampaign.moved"), "success");
          router.push(`/published-campaigns/${id}`);
        },
      },
    );
  }
  return { run, pending: move.isPending };
}

/** Imports a ready campaign and opens the user's new campaign. */
export function useImportReadyCampaignAction(id: number) {
  const { t } = useT();
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);
  const importMutation = useImportReadyCampaign();
  function run(): void {
    importMutation.mutate(id, {
      onSuccess: ({ campaignId }) => {
        addToast(t("readyCampaign.imported"), "success");
        router.push(`/campaigns/${campaignId}`);
      },
    });
  }
  return { run, pending: importMutation.isPending };
}
