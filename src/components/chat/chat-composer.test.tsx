// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ChatComposer } from "./chat-composer";
import { CHAT_MESSAGE_MAX } from "@/lib/schemas/chat";

// The chat's box to write in: what is written while an
// earlier message is still on its way is never lost, the sends go in the
// order written, a failed send gives its text back, and a text over the
// limit is never cut silently.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const box = (): HTMLTextAreaElement => container.querySelector("textarea") as HTMLTextAreaElement;
const sendButton = (): HTMLButtonElement => container.querySelector("button[type=submit]") as HTMLButtonElement;

/** Types into the box as React sees it. */
function type(text: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setter?.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function enter(): void {
  act(() => {
    box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

interface Pending {
  body: string;
  clientId: string;
  settle: (ok: boolean) => void;
}

function render(sent: Pending[]): void {
  const onSend = (body: string, clientId: string): Promise<void> =>
    new Promise((resolve, reject) => {
      sent.push({ body, clientId, settle: (ok) => (ok ? resolve() : reject(new Error("refused"))) });
    });
  act(() => root.render(<ChatComposer sending={false} onSend={onSend} />));
}

describe("the chat's box to write in", () => {
  it("empties at once, keeps what is written meanwhile, and sends in the order written", async () => {
    const sent: Pending[] = [];
    render(sent);
    type("first");
    enter();
    expect(box().value).toBe("");
    type("second");
    enter();
    expect(box().value).toBe("");
    type("third, still writing");
    // The first is on its way; the second waits its turn.
    await act(async () => {});
    expect(sent.map((s) => s.body)).toEqual(["first"]);
    await act(async () => sent[0].settle(true));
    expect(sent.map((s) => s.body)).toEqual(["first", "second"]);
    await act(async () => sent[1].settle(true));
    expect(box().value).toBe("third, still writing");
    expect(new Set(sent.map((s) => s.clientId)).size).toBe(2);
  });

  it("gives a failed send's text back with its clientId, unless something new is being written", async () => {
    const sent: Pending[] = [];
    render(sent);
    type("lost?");
    enter();
    await act(async () => {});
    await act(async () => sent[0].settle(false));
    expect(box().value).toBe("lost?");
    enter();
    await act(async () => {});
    expect(sent[1].clientId).toBe(sent[0].clientId);

    await act(async () => sent[1].settle(false));
    type("x");
    enter();
    type("new text");
    await act(async () => {});
    await act(async () => sent[2].settle(false));
    expect(box().value).toBe("new text");
  });

  it("never cuts a text over the limit: the count goes over and the button waits", () => {
    render([]);
    type("a".repeat(CHAT_MESSAGE_MAX + 5));
    expect(box().value).toHaveLength(CHAT_MESSAGE_MAX + 5);
    expect(sendButton().disabled).toBe(true);
    expect(container.textContent).toContain("5");
    expect(box().getAttribute("aria-invalid")).toBe("true");
  });
});
