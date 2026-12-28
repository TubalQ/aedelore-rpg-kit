import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LOCALES } from "@/lib/schemas/preferences";
import { EnglishOnlyBadge } from "./EnglishOnlyBadge";

describe("EnglishOnlyBadge", () => {
  it.each(LOCALES)("marks an English page for a reader in %s, unless that is English", (locale) => {
    const html = renderToStaticMarkup(<EnglishOnlyBadge lang="en" locale={locale} />);
    expect(html === "").toBe(locale === "en");
    expect(renderToStaticMarkup(<EnglishOnlyBadge lang={locale} locale={locale} />)).toBe("");
  });
});
