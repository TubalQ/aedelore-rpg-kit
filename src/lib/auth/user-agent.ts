// A sign-in's browser, operating system and kind of device, read from its
// User-Agent.
// Deliberately small: the common browsers and systems by name, everything
// else "other". The raw User-Agent is kept next to it.

export type DeviceKind = "desktop" | "mobile" | "tablet" | "other";

export interface ParsedUserAgent {
  browser: string;
  os: string;
  device: DeviceKind;
}

// Order matters: Edge and Opera also say "Chrome", Chrome also says "Safari".
const BROWSERS: [RegExp, string][] = [
  [/\bEdg(e|A|iOS)?\//, "Edge"],
  [/\bOPR\/|\bOpera\b/, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\bFirefox\/|\bFxiOS\//, "Firefox"],
  [/\b(Headless)?Chrome\/|\bCriOS\//, "Chrome"],
  [/\bSafari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/\bWindows\b/, "Windows"],
  [/\b(iPhone|iPad|iPod)\b/, "iOS"],
  [/\bAndroid\b/, "Android"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bMac OS X\b|\bMacintosh\b/, "macOS"],
  [/\bLinux\b/, "Linux"],
];

export function parseUserAgent(ua: string | null | undefined): ParsedUserAgent {
  const s = ua ?? "";
  const browser = BROWSERS.find(([re]) => re.test(s))?.[1] ?? "other";
  const os = SYSTEMS.find(([re]) => re.test(s))?.[1] ?? "other";
  let device: DeviceKind = "other";
  if (/\biPad\b|\bTablet\b/.test(s) || (/\bAndroid\b/.test(s) && !/\bMobile\b/.test(s))) device = "tablet";
  else if (/\bMobi|\biPhone\b|\biPod\b/.test(s)) device = "mobile";
  else if (os !== "other") device = "desktop";
  return { browser, os, device };
}
