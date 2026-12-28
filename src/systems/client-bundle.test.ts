import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config";

// The browser holds no bundled seed (runtime.ts): <SystemProvider> installs
// the live system the root layout loaded, before any child renders. The seed
// JSON (every system's races, classes, spells, weapons ...) is large, so no
// module a client component imports may reach it. This walks the imports from
// every "use client" module (type-only imports leave no code behind) and
// fails on any that reaches the seed registry or a system's data. And since
// the browser has no system until the provider renders, no client module may
// read game data while it loads.
//
// Nor does the browser bundle any language's dictionary: it gets the
// reader's with the page and loads another from /api/i18n. The walk resolves
// imports as the browser build does, with next.config.ts's browser aliases,
// and fails on any client module that reaches a dictionary.

const SRC = resolve(import.meta.dirname, "..");
const ROOT = resolve(SRC, "..");

/** The browser's aliases from next.config.ts (turbopack.resolveAlias), import to file. */
const BROWSER_ALIASES = new Map<string, string>(
  Object.entries(nextConfig.turbopack?.resolveAlias ?? {}).flatMap(([from, to]): [string, string][] =>
    typeof to === "object" && !Array.isArray(to) && typeof to.browser === "string" ? [[from, resolve(ROOT, to.browser)]] : [],
  ),
);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
}

function isClientEntry(file: string, sf: ts.SourceFile): boolean {
  if (/(^|\/)instrumentation-client\.ts$/.test(file)) return true;
  const first = sf.statements[0];
  return !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use client";
}

function typeOnly(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return false; // a bare import runs the module
  if (clause.isTypeOnly) return true;
  const named = clause.namedBindings;
  return !clause.name && !!named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly);
}

/** The specifiers a module loads at run time: value imports, re-exports and import(). */
function runtimeSpecifiers(sf: ts.SourceFile): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && !typeOnly(node)) {
      out.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
      out.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments;
      if (arg && ts.isStringLiteralLike(arg)) out.push(arg.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function resolveSpecifier(from: string, spec: string): string | null {
  const aliased = BROWSER_ALIASES.get(spec);
  if (aliased) return aliased;
  let base: string;
  if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null; // a package
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`${relative(SRC, from)} imports ${spec}, which resolves to no file`);
}

/** Every module reachable from the client entries, each with the module that first imported it. */
function clientGraph(): Map<string, string | null> {
  const entries = sourceFiles(SRC).filter((f) => isClientEntry(f, parse(f)));
  const importer = new Map<string, string | null>(entries.map((e) => [e, null]));
  const queue = [...entries];
  for (let file = queue.shift(); file; file = queue.shift()) {
    if (file.endsWith(".json")) continue;
    for (const spec of runtimeSpecifiers(parse(file))) {
      const dep = resolveSpecifier(file, spec);
      if (dep && !importer.has(dep)) {
        importer.set(dep, file);
        queue.push(dep);
      }
    }
  }
  return importer;
}

const SEED = [/^systems\/index\.ts$/, /^systems\/server-seed\.ts$/, /^systems\/[^/]+\/.*/];

/** A language's dictionary, every language's list of them, and what the server makes of them for the browser. */
const DICTIONARIES = [/^lib\/i18n\/[a-z]{2}\.ts$/, /^lib\/i18n\/dictionaries\.ts$/, /^lib\/i18n\/client-dictionary\.ts$/, /^lib\/i18n\/translation-keys\.ts$/];

describe("the client bundle", () => {
  const graph = clientGraph();
  const chain = (file: string): string => {
    const links: string[] = [];
    for (let f: string | null | undefined = file; f; f = graph.get(f)) links.unshift(relative(SRC, f));
    return links.join(" -> ");
  };

  it("starts from the client components", () => {
    expect(graph.has(join(SRC, "components/system/SystemProvider.tsx"))).toBe(true);
    expect(graph.has(join(SRC, "systems/runtime.ts"))).toBe(true);
    expect(graph.has(join(SRC, "components/system/AppSystemProvider.tsx"))).toBe(true);
    expect(graph.has(join(SRC, "lib/i18n/dictionaries.browser.ts"))).toBe(true);
  });

  it("aliases the dictionaries away from the browser", () => {
    expect([...BROWSER_ALIASES]).toEqual([["@/lib/i18n/dictionaries", join(SRC, "lib/i18n/dictionaries.browser.ts")]]);
  });

  it("holds no dictionary: no client module reaches a language's texts", () => {
    const dictionaries = [...graph.keys()].filter((f) => DICTIONARIES.some((re) => re.test(relative(SRC, f))));
    expect(dictionaries.map(chain)).toEqual([]);
  });

  it("holds no bundled seed: no client module imports the seed registry or a system's data", () => {
    const seed = [...graph.keys()].filter((f) => SEED.some((re) => re.test(relative(SRC, f))));
    expect(seed.map(chain)).toEqual([]);
  });

  it("loads with no system active: no client module reads game data at import", async () => {
    vi.resetModules();
    const runtime = await import("@/systems/runtime");
    expect(() => runtime.getSystem()).toThrow(/No game system is active/);
    const failed: string[] = [];
    for (const file of [...graph.keys()].filter((f) => !f.endsWith(".json"))) {
      await import(/* @vite-ignore */ file).catch((e: unknown) => failed.push(`${chain(file)}: ${e instanceof Error ? e.message : String(e)}`));
    }
    expect(failed).toEqual([]);
    expect(() => runtime.getSystem()).toThrow(/No game system is active/);
  }, 120_000);
});
