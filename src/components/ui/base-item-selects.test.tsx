import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { AddressLocaleContext } from "@/lib/i18n/locale-context";
import { getSystem, setSystem } from "@/systems/runtime";
import { WEAPON_CATEGORIES } from "@/lib/domain/weapons";
import { BaseWeaponSelect } from "./base-item-selects";

const original = getSystem();
afterEach(() => setSystem(original));

describe("BaseWeaponSelect", () => {
  it("names the weapon categories in a further language, and keeps them as they are in Swedish", () => {
    const category = WEAPON_CATEGORIES[0];
    setSystem({ ...original, texts: { weapons: { es: { [category]: "Categoria" } } } });
    const html = (locale: "es" | "sv"): string =>
      renderToStaticMarkup(
        <AddressLocaleContext value={locale}>
          <BaseWeaponSelect value="" onChange={() => {}} onPick={() => {}} />
        </AddressLocaleContext>,
      );
    expect(html("es")).toContain('<optgroup label="Categoria">');
    expect(html("sv")).toContain(`<optgroup label="${category}">`);
  });
});
