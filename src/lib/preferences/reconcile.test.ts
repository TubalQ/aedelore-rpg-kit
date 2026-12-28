import { describe, expect, it } from "vitest";
import { reconcilePreferences, type ReconcileInput } from "./reconcile";

const unset = { value: undefined, chosenHere: false, changedBeforeSync: false };
const local = (theme: string, locale: "sv" | "en", chosenHere = true, changedBeforeSync = false): ReconcileInput["local"] => ({
  theme: { value: theme, chosenHere, changedBeforeSync },
  themeLight: unset,
  themeDark: unset,
  locale: { value: locale, chosenHere, changedBeforeSync },
});
const MODES: Record<string, "light" | "dark"> = { "dark-glass": "dark", ember: "dark", daylight: "light", parchment: "light" };
const run = (input: Partial<ReconcileInput>) =>
  reconcilePreferences({
    account: {},
    local: local("dark-glass", "en"),
    localIsThisUsers: true,
    themeExists: (id, mode) => ["dark-glass", "ember", "daylight", "parchment"].includes(id) && (mode === undefined || MODES[id] === mode),
    ...input,
  });

describe("reconcilePreferences", () => {
  it("the account wins over this browser", () => {
    expect(run({ account: { theme: "ember", locale: "sv" } })).toEqual({ apply: { theme: "ember", locale: "sv" }, save: {} });
  });

  it("nothing to do when they agree", () => {
    expect(run({ account: { theme: "dark-glass", locale: "en" } })).toEqual({ apply: {}, save: {} });
  });

  it("an account without values takes this browser's choice", () => {
    expect(run({ local: local("daylight", "sv") })).toEqual({ apply: {}, save: { theme: "daylight", locale: "sv" } });
  });

  it("a default nobody chose is not saved", () => {
    expect(run({ local: local("dark-glass", "en", false) })).toEqual({ apply: {}, save: {} });
  });

  it("another account's palette in this browser is not saved on this one", () => {
    expect(run({ local: local("daylight", "en", false), localIsThisUsers: false })).toEqual({ apply: {}, save: {} });
    expect(run({ local: { ...local("daylight", "en", false), theme: { value: "daylight", chosenHere: true, changedBeforeSync: false } }, localIsThisUsers: false })).toEqual({ apply: {}, save: {} });
  });

  it("the language chosen in this browser goes to an account without one, whoever chose it", () => {
    expect(run({ local: local("daylight", "sv"), localIsThisUsers: false })).toEqual({ apply: {}, save: { locale: "sv" } });
  });

  it("the account's language still wins over the one chosen in this browser", () => {
    expect(run({ account: { locale: "en" }, local: local("dark-glass", "sv"), localIsThisUsers: false })).toEqual({ apply: { locale: "en" }, save: {} });
  });

  it("a palette the system no longer has is not applied; this browser's goes to the account", () => {
    expect(run({ account: { theme: "gone", locale: "en" }, local: local("ember", "en") })).toEqual({ apply: {}, save: { theme: "ember" } });
  });

  it("a change made on this page before the account was read is kept and saved", () => {
    expect(run({ account: { theme: "ember", locale: "sv" }, local: local("daylight", "en", true, true) })).toEqual({
      apply: {},
      save: { theme: "daylight", locale: "en" },
    });
  });

  it("decides per preference", () => {
    expect(run({ account: { locale: "sv" }, local: local("ember", "en") })).toEqual({ apply: { locale: "sv" }, save: { theme: "ember" } });
  });

  it("the palette per mode: the account's applies, an unset one here is not saved", () => {
    expect(run({ account: { themeLight: "parchment", themeDark: "ember" }, local: local("dark-glass", "en", false) })).toEqual({
      apply: { themeLight: "parchment", themeDark: "ember" },
      save: {},
    });
  });

  it("the palette per mode: this browser's goes to an account without one", () => {
    const here = { ...local("dark-glass", "en", false), themeLight: { value: "daylight", chosenHere: true, changedBeforeSync: false } };
    expect(run({ local: here })).toEqual({ apply: {}, save: { themeLight: "daylight" } });
  });

  it("an account memory not of its mode, or gone, is not applied; one changed here first is saved", () => {
    expect(run({ account: { themeLight: "ember", themeDark: "gone" }, local: local("dark-glass", "en", false) })).toEqual({ apply: {}, save: {} });
    const here = { ...local("dark-glass", "en", false), themeDark: { value: "dark-glass", chosenHere: true, changedBeforeSync: true } };
    expect(run({ account: { themeDark: "ember" }, local: here })).toEqual({ apply: {}, save: { themeDark: "dark-glass" } });
  });
});
