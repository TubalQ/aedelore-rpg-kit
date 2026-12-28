"use client";

import { useState } from "react";
import { useToastStore } from "@/stores/toast-store";
import { SPECS, EDITABLE_KINDS } from "./specs";
import type { OptionSources } from "./field-input";
import { useT } from "@/lib/i18n";
import { useOptionSources } from "@/hooks/useOptionSources";
import { KindEditor } from "./kind-editor";
import { SeedSourcesNotice } from "./seed-sources-notice";
import { btn, ghost } from "./admin-styles";

export default function SystemAdminPage() {
  const [kind, setKind] = useState<string>(EDITABLE_KINDS[0]);
  // The open kind has unsaved changes: switching to another kind drops them,
  // so it asks first.
  const [dirty, setDirty] = useState(false);
  const addToast = useToastStore((s) => s.addToast);
  const { t } = useT();

  function switchKind(next: string) {
    if (next === kind) return;
    if (dirty && !window.confirm(t("admin.discardOnSwitch"))) return;
    setKind(next);
  }

  // Cross-reference option sources (loaded once).
  const sources: OptionSources = useOptionSources();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-3xl text-accent-gold">Game system editor</h1>
        <p className="mt-1 text-sm text-text-muted">
          Edit your world&apos;s races, classes, weapons and more. Changes are saved to the database and
          take effect immediately - no rebuild.
        </p>
      </div>

      <SeedSourcesNotice />

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {EDITABLE_KINDS.map((k) => (
          <button
            key={k}
            onClick={() => switchKind(k)}
            className={k === kind ? `${btn} !py-1.5` : ghost}
          >
            {SPECS[k].label}
          </button>
        ))}
      </div>

      <KindEditor
        key={kind}
        kind={kind}
        spec={SPECS[kind]}
        sources={sources}
        onDirtyChange={setDirty}
        onSaved={(warnings) => {
          addToast(`${SPECS[kind].label} saved`, "success");
          if (warnings.length) addToast(`Saved with notes: ${warnings.join(" · ")}`, "info");
        }}
        onRestored={(warnings) => {
          addToast(t("admin.history.restored", { kind: SPECS[kind].label }), "success");
          if (warnings.length) addToast(`Saved with notes: ${warnings.join(" · ")}`, "info");
        }}
        onError={(msg) => addToast(msg, "error")}
      />
    </div>
  );
}
