// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useSyncedFields } from "@/hooks/useSyncedFields";
import { WIKI_PAGE_EDITED, type AdminWikiPage } from "@/lib/schemas/wiki";
import { svPatch } from "@/lib/wiki/sv-patch";
import type { PageFields } from "./page-fields-form";
import { svOf, usePageSv } from "./use-page-sv";

// The page editor's Swedish version: "Delete the Swedish version" sends the
// cleared fields (not the ones its click handler closed over), and a save of
// Swedish fields cleared by hand asks once before it removes the version.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loaded: AdminWikiPage = {
  id: 7,
  bookId: 1,
  chapterId: null,
  slug: "wolf",
  title: "Wolf",
  summary: "A wolf.",
  tags: null,
  sortOrder: 0,
  content: "<p>Wolves.</p>",
  authorNote: null,
  viewCount: 0,
  titleSv: "Varg",
  summarySv: "En varg.",
  contentSv: "<p>Vargar.</p>",
};
const form: PageFields = {
  title: loaded.title,
  slug: loaded.slug,
  authorNote: "",
  tagsStr: "",
  sortOrder: 0,
  chapterId: null,
  content: loaded.content ?? "",
  titleSv: loaded.titleSv ?? "",
  contentSv: loaded.contentSv ?? "",
};
const blank = { titleSv: "", contentSv: "" };
/** The Swedish part of the PATCH body the page sends for `sent`. */
const body = (sent: PageFields) => svPatch(WIKI_PAGE_EDITED, svOf(sent), loaded, "content");

type Hook = { fields: PageFields | null; sv: ReturnType<typeof usePageSv> };
let hook: Hook;
let root: Root;
let host: HTMLDivElement;

/** The page's two hooks, handed to the test after every render. */
function Harness({ onRender }: { onRender: (h: Hook) => void }) {
  const { fields, setField } = useSyncedFields(form, loaded);
  const sv = usePageSv(fields, setField, loaded);
  useEffect(() => {
    onRender({ fields, sv });
  });
  return null;
}

beforeEach(async () => {
  host = document.createElement("div");
  root = createRoot(host);
  const onRender = (h: Hook): void => {
    hook = h;
  };
  await act(async () => root.render(<Harness onRender={onRender} />));
});
afterEach(async () => {
  await act(async () => root.unmount());
});

describe("usePageSv", () => {
  it("deletes the Swedish version with the cleared fields, without a second question", async () => {
    // As the page's onDelete does it: replaceSv's result is what is saved,
    // in the same click, before the form has rendered again.
    const click: { sent: PageFields | null; may: boolean } = { sent: null, may: false };
    await act(async () => {
      click.sent = hook.sv.replaceSv(blank);
      click.may = click.sent !== null && hook.sv.maySave(click.sent, true);
    });
    expect(click.may).toBe(true);
    if (!click.sent) throw new Error("replaceSv gave no form");
    expect(body(click.sent)).toEqual({ titleSv: null, contentSv: null });
    // The form holds the cleared fields too, and the Swedish editor is remounted.
    expect(svOf(hook.fields!)).toEqual(blank);
    expect(hook.sv.editorKey).toBe(1);
  });

  it("asks once before a save removes Swedish fields cleared by hand", async () => {
    await act(async () => {
      for (const key of ["titleSv", "contentSv"] as const) hook.sv.setSv(key, "");
    });
    const cleared = hook.fields!;
    expect(body(cleared)).toEqual({ titleSv: null, contentSv: null });
    let first = true;
    await act(async () => {
      first = hook.sv.maySave(cleared);
    });
    expect(first).toBe(false);
    let second = false;
    await act(async () => {
      second = hook.sv.maySave(cleared);
    });
    expect(second).toBe(true);
  });

  it("asks again after the Swedish fields are edited, and never for a save that keeps the version", async () => {
    await act(async () => {
      hook.sv.setSv("titleSv", "");
      hook.sv.setSv("contentSv", "");
    });
    await act(async () => void hook.sv.maySave(hook.fields!));
    await act(async () => hook.sv.setSv("contentSv", ""));
    let again = true;
    await act(async () => {
      again = hook.sv.maySave(hook.fields!);
    });
    expect(again).toBe(false);

    await act(async () => hook.sv.setSv("titleSv", "Ulv"));
    let keeps = false;
    await act(async () => {
      keeps = hook.sv.maySave(hook.fields!);
    });
    expect(keeps).toBe(true);
  });
});
