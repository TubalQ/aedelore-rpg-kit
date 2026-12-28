import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MessagesSquare } from "lucide-react";
import { SidebarLink } from "./sidebar-link";

describe("SidebarLink", () => {
  it("is a plain link with its label for the forum, another program on the same site", () => {
    const html = renderToStaticMarkup(
      <SidebarLink href="/forum" label="Forum" icon={MessagesSquare} active={false} showLabel external />,
    );
    expect(html).toMatch(/^<a href="\/forum" class="[^"]*text-text-muted/);
    expect(html).toContain("<span>Forum</span>");
  });

  it("has the label as a tooltip when the sidebar is narrow", () => {
    const html = renderToStaticMarkup(
      <SidebarLink href="/forum" label="Forum" icon={MessagesSquare} active={false} showLabel={false} external />,
    );
    expect(html).toContain('title="Forum"');
    expect(html).not.toContain("<span>");
  });
});
