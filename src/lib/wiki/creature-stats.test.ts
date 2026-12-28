import { describe, expect, it } from "vitest";
import { splitAfterAnchor, statsAnchor } from "./creature-stats";

// A bestiary page as the wiki holds it: the threat level closes the first
// paragraph after the byline.
const page =
  "<p><em>Bestiary entry</em></p><hr><p><strong>Classification:</strong> Fey Beast<br><strong>Threat Level:</strong> Low</p>" +
  "<h4>Description</h4><p>Intelligent canines.</p>";

describe("splitAfterAnchor", () => {
  it("cuts after the paragraph with the threat level, and the halves make the page", () => {
    const split = splitAfterAnchor(page, "Threat Level");
    expect(split?.before.endsWith("<strong>Threat Level:</strong> Low</p>")).toBe(true);
    expect(split?.after.startsWith("<h4>Description</h4>")).toBe(true);
    expect(`${split?.before}${split?.after}`).toBe(page);
  });

  it("gives null for a page without the anchor, or an empty anchor", () => {
    expect(splitAfterAnchor("<p>No level here.</p>", "Threat Level")).toBeNull();
    expect(splitAfterAnchor(page, " ")).toBeNull();
  });

  it("gives null when the anchor has no closing paragraph after it", () => {
    expect(splitAfterAnchor("<h3>Threat Level</h3><ul><li>Low</li></ul>", "Threat Level")).toBeNull();
  });

  it("does not cut through a container, so neither half is broken", () => {
    const nested = "<div class=\"spoiler\"><p>Threat Level: High</p></div><p>After.</p>";
    expect(splitAfterAnchor(nested, "Threat Level")).toBeNull();
    const table = "<table><tr><td><p>Threat Level: High</p></td></tr></table>";
    expect(splitAfterAnchor(table, "Threat Level")).toBeNull();
  });

  it("cuts after a container that is closed before the anchor", () => {
    const html = "<div><p>Intro</p></div><p>Threat Level: High</p><p>Rest</p>";
    expect(splitAfterAnchor(html, "Threat Level")?.after).toBe("<p>Rest</p>");
  });
});

describe("statsAnchor", () => {
  const wiki = { book: "bestiary", after: "Threat Level", afterSv: "Hotnivå" };
  const svPage =
    "<p><em>Bestiariet</em></p><hr><p><strong>Klassificering:</strong> Fébest<br><strong>Hotnivå:</strong> Låg</p>" +
    "<h4>Beskrivning</h4><p>Kloka hundar.</p>";

  it("is the Swedish anchor in a Swedish version, and the English one otherwise", () => {
    expect(statsAnchor({ wiki }, "sv")).toBe("Hotnivå");
    expect(statsAnchor({ wiki }, "en")).toBe("Threat Level");
    expect(statsAnchor({ wiki: { ...wiki, afterSv: " " } }, "sv")).toBe("Threat Level");
    expect(statsAnchor({ wiki: { book: "bestiary", after: "Threat Level" } }, "sv")).toBe("Threat Level");
  });

  it("is the translated anchor in a further language, and the English one without it", () => {
    const wiki = { book: "bestiary", after: "Threat Level", afterSv: "Hotnivå" };
    expect(statsAnchor({ wiki, texts: { es: { "Threat Level": "Nivel de amenaza" } } }, "es")).toBe("Nivel de amenaza");
    expect(statsAnchor({ wiki }, "es")).toBe("Threat Level");
  });

  it("splits a Swedish version after its own threat level", () => {
    const split = splitAfterAnchor(svPage, statsAnchor({ wiki }, "sv"));
    expect(split?.before.endsWith("<strong>Hotnivå:</strong> Låg</p>")).toBe(true);
    expect(split?.after.startsWith("<h4>Beskrivning</h4>")).toBe(true);
    expect(splitAfterAnchor(svPage, statsAnchor({ wiki }, "en"))).toBeNull();
  });
});
