// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { useLocaleStore } from "./locale-store";

// The language store writes the cookie the server reads (locale-cookie.ts)
// whenever the language changes, and on hydration for a choice stored before
// the cookie existed. Without a stored choice it takes the server's language.

const cookieValue = (): string | undefined =>
  document.cookie.split("; ").find((c) => c.startsWith("aedelore-locale="))?.split("=")[1];

beforeEach(() => {
  localStorage.clear();
  document.cookie = "aedelore-locale=; Path=/; Max-Age=0";
  useLocaleStore.setState({ locale: "en", hydrated: false, chosenHere: false });
});

describe("useLocaleStore", () => {
  it("writes the cookie when the language is set, and clears it when the choice is forgotten", () => {
    useLocaleStore.getState().setLocale("sv");
    expect(cookieValue()).toBe("sv");
    expect(document.documentElement.lang).toBe("sv");
    useLocaleStore.getState().forgetChoice();
    expect(cookieValue()).toBeUndefined();
    expect(useLocaleStore.getState()).toMatchObject({ locale: "en", chosenHere: false });
  });

  it("hydrates from a stored choice, chosen here, and writes the cookie for it", () => {
    localStorage.setItem("aedelore-locale", "sv");
    useLocaleStore.getState().hydrate("en");
    expect(useLocaleStore.getState()).toMatchObject({ locale: "sv", hydrated: true, chosenHere: true });
    expect(cookieValue()).toBe("sv");
  });

  it("hydrates without a stored choice to the server's language, not chosen here, and writes no cookie", () => {
    useLocaleStore.getState().hydrate("sv");
    expect(useLocaleStore.getState()).toMatchObject({ locale: "sv", hydrated: true, chosenHere: false });
    expect(cookieValue()).toBeUndefined();
    useLocaleStore.setState({ hydrated: false });
    useLocaleStore.getState().hydrate();
    expect(useLocaleStore.getState().locale).toBe("en");
  });

  it("hydrates from the cookie when nothing is stored: a choice, kept for the next load", () => {
    document.cookie = "aedelore-locale=es; Path=/";
    useLocaleStore.getState().hydrate("en");
    expect(useLocaleStore.getState()).toMatchObject({ locale: "es", hydrated: true, chosenHere: true });
    expect(localStorage.getItem("aedelore-locale")).toBe("es");
    expect(document.documentElement.lang).toBe("es");
  });

  it("an unknown language in the cookie is no choice", () => {
    document.cookie = "aedelore-locale=xx; Path=/";
    useLocaleStore.getState().hydrate("sv");
    expect(useLocaleStore.getState()).toMatchObject({ locale: "sv", chosenHere: false });
  });
});
