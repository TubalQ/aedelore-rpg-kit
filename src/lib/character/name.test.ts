import { describe, expect, it } from "vitest";
import { UpdateCharacterSchema } from "@/lib/schemas/character";
import { CHARACTER_NAME_MAX, characterNameProblem } from "./name";

// The rename fields check a name the way the API does: with its schema.

describe("characterNameProblem", () => {
  it("agrees with the update schema on every kind of name", () => {
    for (const name of ["Mira", "  Mira ", "", "   ", "dm", " ALL ", "x".repeat(100), "x".repeat(101)]) {
      expect(characterNameProblem(name) === null).toBe(UpdateCharacterSchema.safeParse({ name }).success);
    }
  });

  it("names the problem", () => {
    expect(characterNameProblem(" ")).toEqual({ key: "character.enterName" });
    expect(characterNameProblem("Dm")).toEqual({ key: "character.reservedName" });
    expect(characterNameProblem("x".repeat(101))).toEqual({ key: "character.nameTooLong", vars: { max: 100 } });
  });

  it("takes the field's length limit from the schema", () => {
    expect(CHARACTER_NAME_MAX).toBe(100);
  });
});
