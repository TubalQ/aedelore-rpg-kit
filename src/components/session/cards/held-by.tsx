/**
 * Who holds a session item or equipment, on the card's header row in play
 * mode, so it shows also while the card is collapsed. Nothing when no
 * one holds it. `className` is the card's accent colour. The card is a
 * container, and its header row wraps while the card is narrower than @md
 * (28rem; a phone, or the play view's middle column on a laptop): there the
 * names take a line of their own under it (cut with an ellipsis, the whole
 * list in the title), so the card's name keeps its room. In a wider card they
 * sit in the row and give way first.
 */
export function HeldBy({ names, className }: { names: readonly string[]; className: string }): React.ReactNode {
  if (names.length === 0) return null;
  const list = names.join(", ");
  return (
    <span title={list} className={`min-w-0 basis-full truncate pl-5 text-[10px] @md:basis-auto @md:pl-0 ${className}`}>
      → {list}
    </span>
  );
}
