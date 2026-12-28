// Server side only (/api/avatar): the definitions weigh about 1 MB together.
import { Avatar, Style } from "@dicebear/core";
import adventurer from "@dicebear/styles/adventurer.json";
import avataaars from "@dicebear/styles/avataaars.json";
import bottts from "@dicebear/styles/bottts.json";
import lorelei from "@dicebear/styles/lorelei.json";
import micah from "@dicebear/styles/micah.json";
import notionists from "@dicebear/styles/notionists.json";
import pixelArt from "@dicebear/styles/pixel-art.json";
import thumbs from "@dicebear/styles/thumbs.json";
import type { AvatarStyle } from "./styles";

// The DiceBear definition behind each style name. The Record makes the
// compiler demand a definition for every name in AVATAR_STYLES.
const DEFINITIONS: Record<AvatarStyle, object> = {
  adventurer,
  avataaars,
  bottts,
  lorelei,
  micah,
  notionists,
  pixelArt,
  thumbs,
};

// A Style checks and parses its definition once (a few tens of ms), so each
// one is built the first time it is drawn and then reused.
const parsed = new Map<AvatarStyle, Style>();

function styleFor(name: AvatarStyle): Style {
  let style = parsed.get(name);
  if (!style) {
    style = new Style(DEFINITIONS[name]);
    parsed.set(name, style);
  }
  return style;
}

/** The SVG of one avatar. The same style and seed always give the same SVG. */
export function renderAvatar(style: AvatarStyle, seed: string): string {
  return new Avatar(styleFor(style), { seed }).toString();
}
