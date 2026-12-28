import { T } from "@/components/ui/t";

/** Above a page a reader in another language sees in English, because it has no version in theirs. */
export function EnglishOnlyNotice() {
  return (
    <p className="mb-6 rounded-md border border-border bg-bg-surface px-4 py-3 text-sm text-text-muted">
      <T k="wiki.englishOnlyNotice" />
    </p>
  );
}
