"use client";

import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import { useT } from "@/lib/i18n";
import { editorHtml, editorKeepsPage } from "@/lib/wiki/round-trip";
import { dropForeignImages, ownImageSrc } from "@/lib/wiki/image-src";
import { wikiLinkHref } from "@/lib/wiki/legacy-links";
import { useToastStore } from "@/stores/toast-store";
import { describeGameTable } from "@/lib/wiki/game-table-name";
import { isInSpoiler, wikiExtensions } from "./wiki-extensions";
import { GameTablePicker } from "./GameTablePicker";
import { Separator, ToolbarButton } from "./WikiToolbarButton";

interface WikiEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
}

export default function WikiEditor({
  content,
  onChange,
  placeholder: placeholderProp,
}: WikiEditorProps) {
  const { t, locale } = useT();
  const placeholder = placeholderProp ?? t("wikiAdmin.contentPlaceholder");
  // A page the editor cannot keep as it is opens read-only: editing it would
  // rewrite it without the formatting the editor does not know. Checked
  // once, on the page as loaded; the editor exists only in the browser.
  const [keepsPage] = useState(() => typeof window === "undefined" || editorKeepsPage(content));
  const editor = useEditor({
    extensions: wikiExtensions(placeholder, (attrs) => describeGameTable(attrs, locale)),
    content,
    editable: keepsPage,
    immediatelyRender: false,
    onUpdate: ({ editor: ed }) => {
      if (keepsPage) onChange(editorHtml(ed));
    },
    editorProps: {
      attributes: {
        class: "wiki-content prose prose-invert prose-sm max-w-none outline-none min-h-[400px] p-4",
      },
      // Uploaded images only, also when pasted (see addImage).
      transformPastedHTML: (html) => {
        const pasted = dropForeignImages(html, window.location.origin);
        if (pasted.dropped) useToastStore.getState().addToast(t("wikiAdmin.imageNotUploaded"), "error");
        return pasted.html;
      },
    },
  });

  if (!editor) return null;

  function addLink() {
    if (!editor) return;
    const prev = editor.getAttributes("link").href ?? "";
    const url = window.prompt("URL", prev);
    if (url === null) return;
    if (url === "") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor
      .chain()
      .focus()
      .extendMarkRange("link")
      .setLink({ href: wikiLinkHref(url, window.location.origin) })
      .run();
  }

  function addImage() {
    if (!editor) return;
    const url = window.prompt(t("wikiAdmin.imageUrl"));
    if (!url?.trim()) return;
    // Uploaded images only: the CSP blocks images from other origins.
    const src = ownImageSrc(url, window.location.origin);
    if (!src) {
      useToastStore.getState().addToast(t("wikiAdmin.imageNotUploaded"), "error");
      return;
    }
    editor.chain().focus().setImage({ src }).run();
  }

  if (!keepsPage) {
    return (
      <div className="rounded-lg border border-border overflow-hidden">
        <p role="status" className="px-4 py-3 text-sm bg-bg-surface border-b border-border text-accent-red">
          {t("wikiAdmin.editorCannotKeep")}
        </p>
        <div className="bg-bg-base">
          <EditorContent editor={editor} />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border overflow-hidden">
      <div className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 bg-bg-surface border-b border-border">
        <ToolbarButton
          label="B"
          active={editor.isActive("bold")}
          onClick={() => editor.chain().focus().toggleBold().run()}
        />
        <ToolbarButton
          label="I"
          active={editor.isActive("italic")}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        />
        <ToolbarButton
          label="U"
          active={editor.isActive("underline")}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        />

        <Separator />

        <ToolbarButton
          label="H2"
          active={editor.isActive("heading", { level: 2 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 2 }).run()
          }
        />
        <ToolbarButton
          label="H3"
          active={editor.isActive("heading", { level: 3 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 3 }).run()
          }
        />
        <ToolbarButton
          label="H4"
          active={editor.isActive("heading", { level: 4 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 4 }).run()
          }
        />

        <Separator />

        <ToolbarButton
          label="&bull; List"
          active={editor.isActive("bulletList")}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        />
        <ToolbarButton
          label="1. List"
          active={editor.isActive("orderedList")}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        />
        <ToolbarButton
          label="&#8220; Quote"
          active={editor.isActive("blockquote")}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        />

        <Separator />

        <ToolbarButton
          label="Link"
          active={editor.isActive("link")}
          onClick={addLink}
        />
        <ToolbarButton label="Image" onClick={addImage} />
        <ToolbarButton
          label="&#8212;"
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
        />

        <Separator />

        <ToolbarButton
          label="Spoiler"
          active={isInSpoiler(editor.state.selection.$from)}
          onClick={() => editor.chain().focus().toggleSpoiler().run()}
        />

        <Separator />

        <GameTablePicker onPick={(ref) => editor.chain().focus().insertGameTable(ref).run()} />
      </div>

      <div className="bg-bg-base">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
