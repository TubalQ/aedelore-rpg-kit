"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { KindSpec } from "./specs";
import type { OptionSources } from "./field-input";
import { useServerDraft } from "@/hooks/useServerDraft";
import { useKindSave } from "@/hooks/useKindSave";
import { NewerOnServer } from "@/components/ui/newer-on-server";
import { CREATURES_KIND } from "@/lib/schemas/system-data";
import { CreaturesEditor } from "./creatures-editor";
import { RecordEditor, type RecordVal } from "./record-editor";
import { GroupedEditor } from "./grouped-editor";
import { AttributesEditor } from "./attributes-editor";
import { PalettesEditor } from "./palettes-editor";
import { SingleEditor } from "./single-editor";
import { ListEditor } from "./list-editor";
import { KindHistory } from "./kind-history";
import { btn } from "./admin-styles";

/** A kind as GET /api/system-admin/[kind] answers: the value and the version it is (null without a row). */
type LoadedKind = { data: unknown; updatedAt?: string | null };

/** One kind's tab: loads it, keeps the editable copy, picks its editor and saves it. */
export function KindEditor({
  kind,
  spec,
  sources,
  onDirtyChange,
  onSaved,
  onRestored,
  onError,
}: {
  kind: string;
  spec: KindSpec;
  sources: OptionSources;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (warnings: string[]) => void;
  onRestored: (warnings: string[]) => void;
  onError: (msg: string) => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["sa", kind],
    queryFn: () => api<LoadedKind>(`/api/system-admin/${kind}`),
    // An editor: a return to the tab always asks the server, and so does a
    // check every 15 s, so a save from another tab or another admin shows up as
    // "newer on the server" also without a tab switch.
    staleTime: 0,
    refetchInterval: 15_000,
  });

  // Local editable copy of the raw kind value. A refetch replaces it only while
  // it has no unsaved changes; otherwise a newer server copy is offered.
  // The name-keyed editors keep their own rows; a new copy remounts them
  // (`editorKey`). A save sends the version the copy was loaded as, so that
  // it cannot overwrite a newer save without a word.
  const { draft, setDraft, dirty, newerOnServer, loadNewer, discard, markSaved, baseStamp, version: editorKey } = useServerDraft(
    data,
    (d: LoadedKind): unknown => structuredClone(d.data),
    (d: LoadedKind) => d.updatedAt,
  );
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  // Empty or duplicate names reported by the editor; they block saving.
  // They belong to one copy: a new one starts without.
  const [problems, setProblems] = useState<string[]>([]);
  const [problemsOf, setProblemsOf] = useState(editorKey);
  if (problemsOf !== editorKey) {
    setProblemsOf(editorKey);
    setProblems([]);
  }
  const { saving, save, restore } = useKindSave({ kind, expectedUpdatedAt: baseStamp, markSaved, discard, onSaved, onRestored, onError });

  if (isLoading || draft == null) return <p className="text-text-muted">Loading…</p>;

  return (
    <div className="space-y-4">
      {newerOnServer && <NewerOnServer onLoad={loadNewer} />}
      <KindHistory kind={kind} dirty={dirty} busy={saving} onRestore={(id) => void restore(id)} />
      {spec.shape === "record" ? (
        <RecordEditor key={editorKey} spec={spec} value={draft as RecordVal} onChange={setDraft} onProblems={setProblems} sources={sources} />
      ) : spec.shape === "grouped" ? (
        <GroupedEditor spec={spec} value={draft as Record<string, Record<string, unknown>[]>} onChange={setDraft} sources={sources} />
      ) : spec.shape === "single" ? (
        kind === "attributes" ? (
          <AttributesEditor key={editorKey} value={draft as Record<string, unknown>} onChange={setDraft} onProblems={setProblems} sources={sources} />
        ) : kind === "palettes" ? (
          <PalettesEditor key={editorKey} value={draft as Record<string, unknown>} onChange={setDraft} onProblems={setProblems} sources={sources} />
        ) : kind === CREATURES_KIND ? (
          <CreaturesEditor key={editorKey} value={draft} onChange={setDraft} onProblems={setProblems} sources={sources} />
        ) : (
          <SingleEditor spec={spec} value={draft as Record<string, unknown>} onChange={setDraft} sources={sources} />
        )
      ) : (
        <ListEditor spec={spec} value={draft as Record<string, unknown>} saved={data?.data} onChange={setDraft} sources={sources} />
      )}
      <div className="sticky bottom-0 flex items-center justify-end gap-3 bg-bg-base/80 py-3 backdrop-blur">
        {problems.length > 0 && (
          <ul className="mr-auto space-y-0.5 text-xs text-accent-red" role="alert">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <button className={btn} disabled={saving || problems.length > 0} onClick={() => save(draft)}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
