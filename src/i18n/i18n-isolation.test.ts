import { readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Transactions are locale-independent [PM 17:22 #5]: the page locale never reaches tx builders, `/api/*` request
 * handling, the engine or number formatting. Proven structurally: none of those modules can reach `src/i18n` or the
 * i18n library through any first-party import chain, and none reads a language signal from the request.
 * Per-flow en/zh payload-parity tests are added with each `/app` translation phase (C1–C3).
 */
const root = path.resolve(import.meta.dirname, "../..");
const config = ts.readConfigFile(path.join(root, "tsconfig.json"), ts.sys.readFile);
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, root).options;
const i18nDir = path.join(root, "src/i18n") + path.sep;
const I18N_PACKAGE = /^(?:next-intl|use-intl)(?:\/|$)/;
const LANGUAGE_SIGNAL = /accept-language|x-next-intl-locale|NEXT_LOCALE|navigator\.languages?\b/i;

function sourceFiles(directory: string, keep: (file: string) => boolean = () => true): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sourceFiles(file, keep);
    return /\.tsx?$/.test(file) && !/\.(?:test|spec)\.tsx?$/.test(file) && !file.endsWith(".d.ts") && keep(file) ? [file] : [];
  });
}

function specifiers(file: string): string[] {
  const ast = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      // Type-only imports are erased and never load `src/i18n` at runtime.
      if (!node.importClause?.isTypeOnly) found.push(node.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier) && !node.isTypeOnly) {
      found.push(node.moduleSpecifier.text);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) found.push(node.arguments[0].text);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return found;
}

function resolve(specifier: string, importer: string): string | undefined {
  const resolved = ts.resolveModuleName(specifier, importer, options, ts.sys).resolvedModule;
  if (!resolved) return undefined;
  const file = realpathSync(resolved.resolvedFileName);
  return file.startsWith(root + path.sep) && !file.includes("/node_modules/") ? file : undefined;
}

/** Every first-party module reachable from `entries`, with the import chain that first reached it. */
function reachable(entries: string[]) {
  const chains = new Map<string, string[]>();
  const packages: string[] = [];
  const queue = [...entries];
  for (const entry of entries) chains.set(entry, [entry]);
  while (queue.length) {
    const file = queue.shift()!;
    const chain = chains.get(file)!;
    for (const specifier of specifiers(file)) {
      if (I18N_PACKAGE.test(specifier)) packages.push([...chain, specifier].map((step) => path.relative(root, step)).join(" -> "));
      const target = resolve(specifier, file);
      if (!target || chains.has(target)) continue;
      chains.set(target, [...chain, target]);
      queue.push(target);
    }
  }
  return { chains, packages };
}

const rel = (file: string) => path.relative(root, file);

const LOCALE_FREE_ENTRIES = {
  engine: sourceFiles(path.join(root, "packages/engine/src")),
  "transaction use cases": sourceFiles(path.join(root, "src/server/transactions")),
  "tx pipeline": sourceFiles(path.join(root, "src/lib/tx-pipeline")),
  "prepare services": sourceFiles(path.join(root, "src/lib/dex"), (file) => /\.server\.ts$/.test(file)),
  "API routes": sourceFiles(path.join(root, "src/app/api"), (file) => /\/route\.ts$/.test(file)),
  "number formatting": sourceFiles(path.join(root, "src/lib/format")),
};

describe("locale isolation", () => {
  it.each(Object.entries(LOCALE_FREE_ENTRIES))("%s never reach src/i18n or the i18n library", (_, entries) => {
    expect(entries.length).toBeGreaterThan(0);
    const { chains, packages } = reachable(entries);
    const intoI18n = [...chains].filter(([file]) => file.startsWith(i18nDir)).map(([, chain]) => chain.map(rel).join(" -> "));
    expect(intoI18n).toEqual([]);
    expect(packages).toEqual([]);
    const listening = [...chains.keys()].filter((file) => LANGUAGE_SIGNAL.test(readFileSync(file, "utf8"))).map(rel);
    expect(listening).toEqual([]);
  });

  it("the walk does follow first-party imports (control)", () => {
    const { chains } = reachable([path.join(root, "src/components/language-switch.tsx")]);
    expect([...chains.keys()].some((file) => file.startsWith(i18nDir))).toBe(true);
  });

  it("only src/i18n imports next-intl, so components go through the wrapper", () => {
    const offenders = sourceFiles(path.join(root, "src"))
      .filter((file) => !file.startsWith(i18nDir))
      .filter((file) => specifiers(file).some((specifier) => I18N_PACKAGE.test(specifier)))
      .map(rel);
    expect(offenders).toEqual([]);
  });
});
