import { cn } from "@/lib/utils/cn";

/** The wizard's numbered steps, the current one marked for screen readers. */
export function StepIndicator({ current, labels }: { current: number; labels: string[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {labels.map((label, i) => (
        <li key={label} className="flex items-center gap-2" aria-current={i === current ? "step" : undefined}>
          <div
            className={cn(
              "w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-xs font-medium transition-colors",
              i < current
                ? "bg-accent-gold/20 text-accent-gold"
                : i === current
                  ? "bg-accent-purple text-on-accent-purple"
                  : "bg-bg-elevated text-text-muted"
            )}
          >
            {i + 1}
          </div>
          <span className={cn("text-xs", i === current ? "text-text-base" : "text-text-faint")}>{label}</span>
          {i < labels.length - 1 && (
            <div
              className={cn(
                "w-6 h-0.5 rounded",
                i < current ? "bg-accent-gold/40" : "bg-border"
              )}
            />
          )}
        </li>
      ))}
    </ol>
  );
}
