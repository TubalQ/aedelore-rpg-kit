"use client";

import { useState, useRef, useCallback } from "react";
import { FANTASY_LANGUAGES, translateToFantasy } from "@/lib/domain/fantasy-languages";
import { useT } from "@/lib/i18n";

/**
 * Rewrites the page's text in a fantasy script for fun. The scripts rewrite
 * English words, so the page renders this only for its English version.
 */
export function FantasyTranslator() {
  const { t, locale } = useT();
  const [language, setLanguage] = useState("common");
  const originals = useRef<Map<Text, string>>(new Map());

  const restore = useCallback(() => {
    originals.current.forEach((original, node) => {
      node.textContent = original;
    });
    originals.current.clear();
  }, []);

  function handleChange(langId: string) {
    restore();
    setLanguage(langId);
    if (langId === "common") return;

    // Every part of the text (a bestiary page has two, around the stat row).
    const nodes: Text[] = [];
    for (const container of Array.from(document.querySelectorAll(".wiki-content"))) {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) nodes.push(node as Text);
    }

    for (const textNode of nodes) {
      const original = textNode.textContent || "";
      if (!original.trim()) continue;
      originals.current.set(textNode, original);
      textNode.textContent = translateToFantasy(original, langId);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-text-faint" aria-hidden="true">📜</span>
      <select
        aria-label={t("wiki.fantasyScript")}
        value={language}
        onChange={(e) => handleChange(e.target.value)}
        className="rounded border border-border bg-bg-surface px-2 py-1 text-xs text-text-muted focus:border-accent-gold/40 focus:outline-none"
      >
        {FANTASY_LANGUAGES.map((lang) => (
          <option key={lang.id} value={lang.id}>{locale === "sv" ? lang.name : lang.nameEn}</option>
        ))}
      </select>
    </div>
  );
}
