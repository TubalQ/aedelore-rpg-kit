"use client";

import { useState, useCallback } from "react";

/** A d20 roll with the stat's modifier, shown above the button for three seconds. */
export function DiceRollInline({ modifier }: { modifier: number }) {
  const [result, setResult] = useState<{ roll: number; total: number } | null>(null);

  const roll = useCallback(() => {
    const r = Math.floor(Math.random() * 20) + 1;
    setResult({ roll: r, total: r + modifier });
    setTimeout(() => setResult(null), 3000);
  }, [modifier]);

  return (
    <button
      onClick={roll}
      className="w-6 h-6 pointer-coarse:w-9 pointer-coarse:h-9 rounded bg-bg-surface text-[10px] text-text-faint hover:text-accent-gold hover:bg-accent-gold/10 relative"
      title={`D20 + ${modifier}`}
    >
      D20
      {result && (
        <span className={`absolute -top-5 -right-1 rounded px-1 text-[10px] font-bold ${
          result.roll === 20 ? "text-accent-green" : result.roll === 1 ? "text-accent-red" : "text-accent-gold"
        }`}>
          {result.total}
        </span>
      )}
    </button>
  );
}
