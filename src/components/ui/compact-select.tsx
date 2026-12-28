import { ChevronDown } from "lucide-react";
import type { ReactNode, SelectHTMLAttributes } from "react";

interface CompactSelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "className"> {
  /** What the closed box shows: the chosen item's name, not its whole option text. */
  shown: string;
  /** The box's text colour (the placeholder look when nothing is chosen). */
  shownClassName?: string;
  children: ReactNode;
}

/**
 * A select whose options say more than fits in the closed box on a phone
 * ("Cloth Mantle (AC +0, HP 1, Ligera)" was clipped at 390 px). The box shows
 * only `shown`, cut with an ellipsis if need be; the select lies over it,
 * invisible, so a tap, the keyboard and a screen reader still use the real
 * select with its full options.
 */
export function CompactSelect({ shown, shownClassName = "text-text-base", children, ...select }: CompactSelectProps) {
  return (
    <div className="relative min-w-0 rounded-md border border-border bg-bg-surface focus-within:border-accent-gold/50 has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-offset-2 has-[select:focus-visible]:outline-accent-gold">
      <span aria-hidden="true" className={`block truncate py-2 pl-2.5 pr-8 text-sm ${shownClassName}`}>
        {shown}
      </span>
      <ChevronDown aria-hidden="true" size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-text-faint" />
      <select
        {...select}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-bg-surface text-sm text-text-base opacity-0"
      >
        {children}
      </select>
    </div>
  );
}
