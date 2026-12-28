import { describe, expect, it } from "vitest";
import { readPreferences, UpdateUserPreferencesSchema } from "./preferences";
import { palettes } from "./system-data";

describe("account preferences", () => {
  it("reads the palette and the language", () => {
    expect(readPreferences({ theme: "ember", locale: "sv" })).toEqual({ theme: "ember", locale: "sv" });
  });

  it("reads a bad value as unset and keeps the good one", () => {
    expect(readPreferences({ theme: 7, locale: "sv" })).toEqual({ locale: "sv" });
    expect(readPreferences({ theme: "ember", locale: "fr" })).toEqual({ theme: "ember" });
    expect(readPreferences({ theme: "" })).toEqual({});
  });

  it("reads a value that is not an object as no preferences", () => {
    expect(readPreferences(null)).toEqual({});
    expect(readPreferences([1, 2])).toEqual({});
    expect(readPreferences("ember")).toEqual({});
  });

  it("leaves out keys it does not know", () => {
    expect(readPreferences({ theme: "ember", fontSize: 3 })).toEqual({ theme: "ember" });
  });

  it("a save takes the known keys, at least one, and nothing else", () => {
    expect(UpdateUserPreferencesSchema.safeParse({ theme: "ember" }).success).toBe(true);
    expect(UpdateUserPreferencesSchema.safeParse({ locale: "en" }).success).toBe(true);
    expect(UpdateUserPreferencesSchema.safeParse({}).success).toBe(false);
    expect(UpdateUserPreferencesSchema.safeParse({ locale: "fr" }).success).toBe(false);
    expect(UpdateUserPreferencesSchema.safeParse({ theme: "x".repeat(65) }).success).toBe(false);
    expect(UpdateUserPreferencesSchema.safeParse({ theme: "ember", isAdmin: true }).success).toBe(false);
  });

  it("keeps the palette per light/dark mode, read tolerantly and saved strictly", () => {
    expect(readPreferences({ themeLight: "daylight", themeDark: "ember" })).toEqual({ themeLight: "daylight", themeDark: "ember" });
    expect(readPreferences({ themeLight: 3, themeDark: "ember" })).toEqual({ themeDark: "ember" });
    expect(UpdateUserPreferencesSchema.safeParse({ themeLight: "daylight" }).success).toBe(true);
    expect(UpdateUserPreferencesSchema.safeParse({ themeDark: "" }).success).toBe(false);
    expect(UpdateUserPreferencesSchema.safeParse({ themeLight: undefined }).success).toBe(false);
  });

  it("a palette id is the same on the account as in the system's palettes", () => {
    const palette = { label: "X", description: "x", colors: {} };
    for (const id of ["ember", "x".repeat(64), "x".repeat(65), ""]) {
      const asKey = palettes.safeParse({ [id]: palette }).success;
      expect(UpdateUserPreferencesSchema.safeParse({ theme: id }).success, id).toBe(asKey);
    }
    expect(palettes.safeParse({ ["x".repeat(65)]: palette }).success).toBe(false);
  });
});
