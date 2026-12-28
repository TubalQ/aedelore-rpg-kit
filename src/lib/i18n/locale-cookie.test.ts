import { describe, expect, it } from "vitest";
import { LOCALE_COOKIE_MAX_AGE, clearedLocaleCookie, localeCookie, parseLocale } from "./locale-cookie";

// The cookie that tells the server the reader's language.

describe("the locale cookie", () => {
  it("is written for the whole site for a year, Secure over https", () => {
    expect(localeCookie("sv", false)).toBe(`aedelore-locale=sv; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`);
    expect(localeCookie("en", true)).toBe(`aedelore-locale=en; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax; Secure`);
  });

  it("is cleared with Max-Age=0", () => {
    expect(clearedLocaleCookie(true)).toBe("aedelore-locale=; Path=/; Max-Age=0; SameSite=Lax; Secure");
  });

  it("reads a known language and nothing else", () => {
    expect(parseLocale("sv")).toBe("sv");
    expect(parseLocale("en")).toBe("en");
    expect(parseLocale("es")).toBe("es");
    expect(parseLocale("de")).toBeNull();
    expect(parseLocale("")).toBeNull();
    expect(parseLocale(undefined)).toBeNull();
  });
});
