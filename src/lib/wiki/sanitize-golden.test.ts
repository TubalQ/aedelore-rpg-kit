import { describe, expect, it } from "vitest";
import { sanitizeWikiHtml } from "./sanitize";
import { stripSpoilerContent } from "./spoilers";

// The exact output of the wiki's two DOMPurify passes, recorded with
// isomorphic-dompurify 3.19 (dompurify 3.4.17) before the bump to 4. An
// upgrade must give the same HTML byte for byte: a change here is a change in
// what the public wiki shows or lets through, and has to be looked at.
//   sanitized: sanitizeWikiHtml (WikiContent, every page)
//   stripped:  stripSpoilerContent (the public view and /api/wiki)
//   page:      both, in the order the public wiki page runs them

interface Case {
  name: string;
  input: string;
  sanitized: string;
  stripped: string;
  page: string;
}

// The constructs the wiki's pages use.
const WIKI: Case[] = [
  {
    name: "table with head, styles, colgroup and rowspan",
    input: "<table style=\"width: 100%; border-collapse: collapse\"><colgroup><col style=\"width: 40%\"><col></colgroup><thead><tr style=\"border-bottom: 2px solid #444\"><th style=\"text-align: left; padding: 8px\">Gate</th><th colspan=\"1\">Key</th></tr></thead><tbody><tr><td rowspan=\"2\" style=\"padding: 8px\">Oak</td><td>Iron</td></tr><tr><td>Stone</td></tr></tbody></table>",
    sanitized: "<table style=\"width: 100%; border-collapse: collapse\"><colgroup><col style=\"width: 40%\"><col></colgroup><thead><tr style=\"border-bottom: 2px solid #444\"><th style=\"text-align: left; padding: 8px\">Gate</th><th colspan=\"1\">Key</th></tr></thead><tbody><tr><td rowspan=\"2\" style=\"padding: 8px\">Oak</td><td>Iron</td></tr><tr><td>Stone</td></tr></tbody></table>",
    stripped: "<table style=\"width: 100%; border-collapse: collapse\"><colgroup><col style=\"width: 40%\"><col></colgroup><thead><tr style=\"border-bottom: 2px solid #444\"><th style=\"text-align: left; padding: 8px\">Gate</th><th colspan=\"1\">Key</th></tr></thead><tbody><tr><td rowspan=\"2\" style=\"padding: 8px\">Oak</td><td>Iron</td></tr><tr><td>Stone</td></tr></tbody></table>",
    page: "<table style=\"width: 100%; border-collapse: collapse\"><colgroup><col style=\"width: 40%\"><col></colgroup><thead><tr style=\"border-bottom: 2px solid #444\"><th style=\"text-align: left; padding: 8px\">Gate</th><th colspan=\"1\">Key</th></tr></thead><tbody><tr><td rowspan=\"2\" style=\"padding: 8px\">Oak</td><td>Iron</td></tr><tr><td>Stone</td></tr></tbody></table>",
  },
  {
    name: "styled box holding text",
    input: "<div style=\"background: rgba(139, 92, 246, 0.1); border-left: 3px solid #8b5cf6; padding: 12px 16px; margin: 16px 0; border-radius: 4px\"><strong>DM Note:</strong> In combat <em>only</em>.</div>",
    sanitized: "<div style=\"background: rgba(139, 92, 246, 0.1); border-left: 3px solid #8b5cf6; padding: 12px 16px; margin: 16px 0; border-radius: 4px\"><strong>DM Note:</strong> In combat <em>only</em>.</div>",
    stripped: "<div style=\"background: rgba(139, 92, 246, 0.1); border-left: 3px solid #8b5cf6; padding: 12px 16px; margin: 16px 0; border-radius: 4px\"><strong>DM Note:</strong> In combat <em>only</em>.</div>",
    page: "<div style=\"background: rgba(139, 92, 246, 0.1); border-left: 3px solid #8b5cf6; padding: 12px 16px; margin: 16px 0; border-radius: 4px\"><strong>DM Note:</strong> In combat <em>only</em>.</div>",
  },
  {
    name: "translator block with data attributes",
    input: "<div class=\"wiki-translator\" data-script=\"runic\" data-label=\"Runes\"><p>One</p><p>Two</p></div>",
    sanitized: "<div class=\"wiki-translator\" data-script=\"runic\" data-label=\"Runes\"><p>One</p><p>Two</p></div>",
    stripped: "<div class=\"wiki-translator\" data-script=\"runic\" data-label=\"Runes\"><p>One</p><p>Two</p></div>",
    page: "<div class=\"wiki-translator\" data-script=\"runic\" data-label=\"Runes\"><p>One</p><p>Two</p></div>",
  },
  {
    name: "GM spoiler block",
    input: "<div class=\"spoiler\" data-label=\"GM Only\"><p>The duke is the <strong>traitor</strong>.</p><ul><li>Clue</li></ul></div><p>Public text</p>",
    sanitized: "<div class=\"spoiler\" data-label=\"GM Only\"><p>The duke is the <strong>traitor</strong>.</p><ul><li>Clue</li></ul></div><p>Public text</p>",
    stripped: "<div class=\"spoiler\" data-label=\"GM Only\" data-locked=\"1\"></div><p>Public text</p>",
    page: "<div class=\"spoiler\" data-label=\"GM Only\" data-locked=\"1\"></div><p>Public text</p>",
  },
  {
    name: "nested spoiler blocks",
    input: "<div class=\"spoiler\" data-label=\"GM Only\"><p>Outer</p><div class=\"spoiler\"><p>Inner</p></div></div>",
    sanitized: "<div class=\"spoiler\" data-label=\"GM Only\"><p>Outer</p><div class=\"spoiler\"><p>Inner</p></div></div>",
    stripped: "<div class=\"spoiler\" data-label=\"GM Only\" data-locked=\"1\"></div>",
    page: "<div class=\"spoiler\" data-label=\"GM Only\" data-locked=\"1\"></div>",
  },
  {
    name: "spoiler class among others",
    input: "<div class=\"note spoiler\" id=\"s1\"><p>Hidden</p></div>",
    sanitized: "<div class=\"note spoiler\" id=\"s1\"><p>Hidden</p></div>",
    stripped: "<div class=\"note spoiler\" id=\"s1\" data-locked=\"1\"></div>",
    page: "<div class=\"note spoiler\" id=\"s1\" data-locked=\"1\"></div>",
  },
  {
    name: "linked image with target and rel",
    input: "<p><a href=\"/uploads/a.webp\" rel=\"noopener\" target=\"_blank\"><img alt=\"A\" src=\"/uploads/a.webp\" title=\"Map\" width=\"320\" height=\"200\"></a></p>",
    sanitized: "<p><a href=\"/uploads/a.webp\" rel=\"noopener\"><img alt=\"A\" src=\"/uploads/a.webp\" title=\"Map\" width=\"320\" height=\"200\"></a></p>",
    stripped: "<p><a href=\"/uploads/a.webp\" rel=\"noopener\"><img alt=\"A\" src=\"/uploads/a.webp\" title=\"Map\" width=\"320\" height=\"200\"></a></p>",
    page: "<p><a href=\"/uploads/a.webp\" rel=\"noopener\"><img alt=\"A\" src=\"/uploads/a.webp\" title=\"Map\" width=\"320\" height=\"200\"></a></p>",
  },
  {
    name: "external link",
    input: "<p><a href=\"https://example.com/x?a=1&amp;b=2\" target=\"_blank\" rel=\"noopener noreferrer\">Out</a> and <a href=\"mailto:dm@example.com\">mail</a></p>",
    sanitized: "<p><a href=\"https://example.com/x?a=1&amp;b=2\" rel=\"noopener noreferrer\">Out</a> and <a href=\"mailto:dm@example.com\">mail</a></p>",
    stripped: "<p><a href=\"https://example.com/x?a=1&amp;b=2\" rel=\"noopener noreferrer\">Out</a> and <a href=\"mailto:dm@example.com\">mail</a></p>",
    page: "<p><a href=\"https://example.com/x?a=1&amp;b=2\" rel=\"noopener noreferrer\">Out</a> and <a href=\"mailto:dm@example.com\">mail</a></p>",
  },
  {
    name: "headings, quote, rule and breaks",
    input: "<h1 id=\"top\">One</h1><h3 style=\"margin-top: 0\">Three</h3><blockquote style=\"font-style: italic\">The dreams come.<br>A city of white stone.</blockquote><hr><p>After</p>",
    sanitized: "<h1 id=\"top\">One</h1><h3 style=\"margin-top: 0\">Three</h3><blockquote style=\"font-style: italic\">The dreams come.<br>A city of white stone.</blockquote><hr><p>After</p>",
    stripped: "<h1 id=\"top\">One</h1><h3 style=\"margin-top: 0\">Three</h3><blockquote style=\"font-style: italic\">The dreams come.<br>A city of white stone.</blockquote><hr><p>After</p>",
    page: "<h1 id=\"top\">One</h1><h3 style=\"margin-top: 0\">Three</h3><blockquote style=\"font-style: italic\">The dreams come.<br>A city of white stone.</blockquote><hr><p>After</p>",
  },
  {
    name: "nested lists and inline marks",
    input: "<ul><li><strong>The south</strong> is <em>shared</em>: <ol start=\"3\"><li><s>Old</s> <u>Westmarch</u> <code>x</code></li></ol></li></ul><pre><code>a &lt; b</code></pre>",
    sanitized: "<ul><li><strong>The south</strong> is <em>shared</em>: <ol start=\"3\"><li><s>Old</s> <u>Westmarch</u> <code>x</code></li></ol></li></ul><pre><code>a &lt; b</code></pre>",
    stripped: "<ul><li><strong>The south</strong> is <em>shared</em>: <ol start=\"3\"><li><s>Old</s> <u>Westmarch</u> <code>x</code></li></ol></li></ul><pre><code>a &lt; b</code></pre>",
    page: "<ul><li><strong>The south</strong> is <em>shared</em>: <ol start=\"3\"><li><s>Old</s> <u>Westmarch</u> <code>x</code></li></ol></li></ul><pre><code>a &lt; b</code></pre>",
  },
  {
    name: "timeline with relative and absolute positioning",
    input: "<div style=\"position: relative; padding-left: 60px\"><div style=\"position:absolute; left: 0; top: 4px\">1200</div><p>Founding</p></div>",
    sanitized: "<div style=\"position: relative; padding-left: 60px\"><div style=\"position:absolute; left: 0; top: 4px\">1200</div><p>Founding</p></div>",
    stripped: "<div style=\"position: relative; padding-left: 60px\"><div style=\"position:absolute; left: 0; top: 4px\">1200</div><p>Founding</p></div>",
    page: "<div style=\"position: relative; padding-left: 60px\"><div style=\"position:absolute; left: 0; top: 4px\">1200</div><p>Founding</p></div>",
  },
  {
    name: "page-level positioning",
    input: "<div style=\"position: fixed !important; inset: 0; background: #000\">x</div><div style=\"top: 0; position:sticky; color: red\">y</div><p style=\"POSITION : Fixed;\">z</p>",
    sanitized: "<div style=\" inset: 0; background: #000\">x</div><div style=\"top: 0;  color: red\">y</div><p style=\"\">z</p>",
    stripped: "<div style=\"position: fixed !important; inset: 0; background: #000\">x</div><div style=\"top: 0; position:sticky; color: red\">y</div><p style=\"POSITION : Fixed;\">z</p>",
    page: "<div style=\" inset: 0; background: #000\">x</div><div style=\"top: 0;  color: red\">y</div><p style=\"\">z</p>",
  },
  {
    name: "global attributes",
    input: "<p title=\"T\" lang=\"sv\" dir=\"rtl\" class=\"lead\" data-x=\"1\">Text</p><span style=\"color: #c9a227\">gold</span>",
    sanitized: "<p title=\"T\" lang=\"sv\" dir=\"rtl\" class=\"lead\" data-x=\"1\">Text</p><span style=\"color: #c9a227\">gold</span>",
    stripped: "<p title=\"T\" lang=\"sv\" dir=\"rtl\" class=\"lead\" data-x=\"1\">Text</p><span style=\"color: #c9a227\">gold</span>",
    page: "<p title=\"T\" lang=\"sv\" dir=\"rtl\" class=\"lead\" data-x=\"1\">Text</p><span style=\"color: #c9a227\">gold</span>",
  },
  {
    name: "entities and plain text",
    input: "<p>Fish &amp; chips &lt;3 &quot;quoted&quot; &#169; naïve</p>Loose text",
    sanitized: "<p>Fish &amp; chips &lt;3 \"quoted\" © naïve</p>Loose text",
    stripped: "<p>Fish &amp; chips &lt;3 \"quoted\" © naïve</p>Loose text",
    page: "<p>Fish &amp; chips &lt;3 \"quoted\" © naïve</p>Loose text",
  },
  {
    name: "empty input",
    input: "",
    sanitized: "",
    stripped: "",
    page: "",
  },
];

// Hostile HTML: scripts, handlers, dangerous URLs, embedding and mutation tricks.
const HOSTILE: Case[] = [
  {
    name: "script tag",
    input: "<p>a</p><script>alert(1)</script><p>b</p>",
    sanitized: "<p>a</p><p>b</p>",
    stripped: "<p>a</p><p>b</p>",
    page: "<p>a</p><p>b</p>",
  },
  {
    name: "event handler attributes",
    input: "<img src=\"x\" onerror=\"alert(1)\"><p onclick=\"alert(2)\" onmouseover=\"alert(3)\">p</p><body onload=\"alert(4)\">",
    sanitized: "<img src=\"x\"><p>p</p>",
    stripped: "<img src=\"x\"><p>p</p>",
    page: "<img src=\"x\"><p>p</p>",
  },
  {
    name: "javascript and vbscript urls",
    input: "<a href=\"javascript:alert(1)\">a</a><a href=\"JaVaScRiPt:alert(2)\">b</a><a href=\"jav&#x09;ascript:alert(3)\">c</a><a href=\"vbscript:msgbox(1)\">d</a>",
    sanitized: "<a>a</a><a>b</a><a>c</a><a>d</a>",
    stripped: "<a>a</a><a>b</a><a>c</a><a>d</a>",
    page: "<a>a</a><a>b</a><a>c</a><a>d</a>",
  },
  {
    name: "data urls",
    input: "<a href=\"data:text/html,<script>alert(1)</script>\">a</a><img src=\"data:image/png;base64,iVBORw0KGgo=\" alt=\"dot\"><img src=\"data:text/html;base64,PHNjcmlwdD4=\">",
    sanitized: "<a>a</a><img src=\"data:image/png;base64,iVBORw0KGgo=\" alt=\"dot\"><img src=\"data:text/html;base64,PHNjcmlwdD4=\">",
    stripped: "<a>a</a><img src=\"data:image/png;base64,iVBORw0KGgo=\" alt=\"dot\"><img src=\"data:text/html;base64,PHNjcmlwdD4=\">",
    page: "<a>a</a><img src=\"data:image/png;base64,iVBORw0KGgo=\" alt=\"dot\"><img src=\"data:text/html;base64,PHNjcmlwdD4=\">",
  },
  {
    name: "svg payloads",
    input: "<svg onload=\"alert(1)\"><use href=\"data:image/svg+xml,&lt;svg id=x&gt;\"></use><circle r=\"4\"></circle><script>alert(2)</script></svg><svg><a xlink:href=\"javascript:alert(3)\"><text>t</text></a></svg>",
    sanitized: "<svg><circle r=\"4\"></circle></svg><svg><a><text>t</text></a></svg>",
    stripped: "<svg><circle r=\"4\"></circle></svg><svg><a><text>t</text></a></svg>",
    page: "<svg><circle r=\"4\"></circle></svg><svg><a><text>t</text></a></svg>",
  },
  {
    name: "embedding elements",
    input: "<iframe src=\"https://evil.example\"></iframe><object data=\"x.swf\"></object><embed src=\"x.swf\"><frameset><frame src=\"x\"></frameset>",
    sanitized: "",
    stripped: "",
    page: "",
  },
  {
    name: "forms and controls",
    input: "<form action=\"https://evil.example\"><input name=\"pw\" type=\"password\"><textarea>t</textarea><select><option>o</option></select><button formaction=\"https://evil.example\">Log in</button></form><p>ok</p>",
    sanitized: "toLog in<p>ok</p>",
    stripped: "<form action=\"https://evil.example\"><input name=\"pw\" type=\"password\"><textarea>t</textarea><select><option>o</option></select><button>Log in</button></form><p>ok</p>",
    page: "toLog in<p>ok</p>",
  },
  {
    name: "style tag and link tag",
    input: "<style>body{display:none}</style><link rel=\"stylesheet\" href=\"https://evil.example/x.css\"><p style=\"background:url(javascript:alert(1))\">s</p>",
    sanitized: "<p style=\"background:url(javascript:alert(1))\">s</p>",
    stripped: "<p style=\"background:url(javascript:alert(1))\">s</p>",
    page: "<p style=\"background:url(javascript:alert(1))\">s</p>",
  },
  {
    name: "head-level tags",
    input: "<meta http-equiv=\"refresh\" content=\"0;url=https://evil.example\"><base href=\"https://evil.example/\"><title>t</title><p>after</p>",
    sanitized: "<p>after</p>",
    stripped: "<p>after</p>",
    page: "<p>after</p>",
  },
  {
    name: "noscript mutation",
    input: "<noscript><p title=\"</noscript><img src=x onerror=alert(1)>\"></noscript>",
    sanitized: "<p></p>",
    stripped: "<p></p>",
    page: "<p></p>",
  },
  {
    name: "math namespace confusion",
    input: "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>",
    sanitized: "<math><mtext><table></table></mtext></math>",
    stripped: "<math><mtext><table></table></mtext></math>",
    page: "<math><mtext><table></table></mtext></math>",
  },
  {
    name: "svg namespace confusion",
    input: "<svg></p><style><a id=\"</style><img src=1 onerror=alert(1)>\">",
    sanitized: "<svg></svg><p></p><img src=\"1\">\"&gt;",
    stripped: "<svg></svg><p></p><img src=\"1\">\"&gt;",
    page: "<svg></svg><p></p><img src=\"1\">\"&gt;",
  },
  {
    name: "template and comments",
    input: "<template><img src=x onerror=alert(1)></template><!-- <img src=x onerror=alert(2)> --><p>c</p>",
    sanitized: "<p>c</p>",
    stripped: "<p>c</p>",
    page: "<p>c</p>",
  },
  {
    name: "unknown and custom elements",
    input: "<x-widget data-a=\"1\">w</x-widget><marquee>m</marquee><blink>b</blink>",
    sanitized: "w<marquee>m</marquee><blink>b</blink>",
    stripped: "w<marquee>m</marquee><blink>b</blink>",
    page: "w<marquee>m</marquee><blink>b</blink>",
  },
  {
    name: "srcset and formaction",
    input: "<img srcset=\"javascript:alert(1) 1x, /a.png 2x\" src=\"/a.png\"><a href=\"#\" formaction=\"javascript:alert(1)\">f</a>",
    sanitized: "<img src=\"/a.png\"><a href=\"#\">f</a>",
    stripped: "<img src=\"/a.png\"><a href=\"#\">f</a>",
    page: "<img src=\"/a.png\"><a href=\"#\">f</a>",
  },
  {
    name: "dom clobbering names",
    input: "<img name=\"cookie\"><form name=\"attributes\"></form><a id=\"location\" href=\"/x\">x</a>",
    sanitized: "<img><a href=\"/x\">x</a>",
    stripped: "<img><form></form><a href=\"/x\">x</a>",
    page: "<img><a href=\"/x\">x</a>",
  },
  {
    name: "unclosed and malformed markup",
    input: "<p><b>bold <i>both</b> italic?</p><div><span>open",
    sanitized: "<p><b>bold <i>both</i></b><i> italic?</i></p><div><i><span>open</span></i></div>",
    stripped: "<p><b>bold <i>both</i></b><i> italic?</i></p><div><i><span>open</span></i></div>",
    page: "<p><b>bold <i>both</i></b><i> italic?</i></p><div><i><span>open</span></i></div>",
  },
  {
    name: "hostile content inside a spoiler",
    input: "<div class=\"spoiler\"><img src=x onerror=alert(1)><script>alert(2)</script></div><p onclick=\"alert(3)\">after</p>",
    sanitized: "<div class=\"spoiler\"><img src=\"x\"></div><p>after</p>",
    stripped: "<div class=\"spoiler\" data-locked=\"1\"></div><p>after</p>",
    page: "<div class=\"spoiler\" data-locked=\"1\"></div><p>after</p>",
  },
];

describe.each([
  ["wiki content", WIKI],
  ["hostile content", HOSTILE],
])("DOMPurify output is unchanged: %s", (_group, cases) => {
  it.each(cases)("$name", ({ input, sanitized, stripped, page }) => {
    expect(sanitizeWikiHtml(input)).toBe(sanitized);
    expect(stripSpoilerContent(input)).toBe(stripped);
    expect(sanitizeWikiHtml(stripSpoilerContent(input))).toBe(page);
  });
});

describe("nothing executable survives", () => {
  it.each(HOSTILE)("$name", ({ input }) => {
    for (const out of [sanitizeWikiHtml(input), sanitizeWikiHtml(stripSpoilerContent(input))]) {
      expect(out).not.toMatch(/<(script|iframe|object|embed|style|form|input|button|textarea|template|meta|base|link)\b/i);
      expect(out).not.toMatch(/\son[a-z]+\s*=/i);
      expect(out).not.toMatch(/(href|src|srcset|formaction)\s*=\s*"\s*(javascript|vbscript):/i);
    }
  });
});
