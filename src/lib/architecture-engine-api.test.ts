import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The engine/app boundary (packages/engine/README.md, "Boundary"). The app reaches the engine only through the
 * explicit `exports` map; every exported subpath has an app caller; engine test helpers stay out of shipped code;
 * nothing outside the package imports its source by relative path. The reverse direction (engine never imports
 * the app, Next or React) is audited in architecture-boundaries.test.ts.
 */
const root = path.resolve(import.meta.dirname, "../..");
const engineRoot = path.join(root, "packages/engine");
const engineExports = (JSON.parse(readFileSync(path.join(engineRoot, "package.json"), "utf8")) as { exports: Record<string, string> }).exports;

const ENGINE_SPECIFIER = /["'](@sofinance\/engine(?:\/[^"'\s$]*[^"'\s$/])?)["']/g;
const RELATIVE_ENGINE_IMPORT = /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bvi\.mock\s*\(\s*)["']([^"']*packages\/engine\/[^"']*)["']/g;
const ENGINE_TEST_HELPER = /^@sofinance\/engine\/(?:.+\/)?(?:test-support|testing)\//;
/** App-side test code: test files, fixtures and the shared test harnesses. */
const APP_TEST_FILE = /(?:\.test|\.type-test|\.fixtures?)\.tsx?$|\/(?:test-support|testing)\/|\/__contract__\/goldens\.ts$/;

function appFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : appFiles(file);
    return /\.(?:tsx?|mjs|cjs|js)$/.test(entry.name) ? [file] : [];
  });
}
const files = ["src", "scripts"].flatMap(directory => appFiles(path.join(root, directory)))
  .filter(file => file !== import.meta.filename)
  .map(file => ({ name: path.relative(root, file), source: readFileSync(file, "utf8") }));
const uses = files.flatMap(({ name, source }) =>
  [...source.matchAll(ENGINE_SPECIFIER)].map(match => ({ name, specifier: match[1] ?? "" })));
const subpath = (specifier: string) => "." + specifier.slice("@sofinance/engine".length);

describe("engine public API", () => {
  it("is an explicit exports map of existing, non-test engine source files", () => {
    const bad = Object.entries(engineExports).filter(([key, target]) =>
      key.includes("*") || target.includes("*") || !target.startsWith("./src/") || /\.test\.ts$/.test(target) ||
      !existsSync(path.join(engineRoot, target)));
    expect(bad).toEqual([]);
  });

  it("covers every engine subpath the app imports or mocks", () => {
    const unexported = uses.filter(({ specifier }) => !(subpath(specifier) in engineExports))
      .map(({ name, specifier }) => `${name}: ${specifier}`);
    expect(unexported).toEqual([]);
  });

  it("exports nothing the app does not use", () => {
    const used = new Set(uses.map(({ specifier }) => subpath(specifier)));
    expect(Object.keys(engineExports).filter(key => !used.has(key))).toEqual([]);
  });

  it("keeps engine test helpers out of shipped app code", () => {
    const leaks = uses.filter(({ name, specifier }) => ENGINE_TEST_HELPER.test(specifier) && !APP_TEST_FILE.test(name))
      .map(({ name, specifier }) => `${name}: ${specifier}`);
    expect(leaks).toEqual([]);
  });

  it("is never bypassed with a relative import into packages/engine", () => {
    // App tests may load the engine's recorded data fixtures (JSON); code goes through the exports map.
    // The architecture guards hold relative-import probes as string fixtures.
    const bypasses = files.filter(({ name }) => !/\/architecture-[\w-]+\.test\.ts$/.test(name))
      .flatMap(({ name, source }) => [...source.matchAll(RELATIVE_ENGINE_IMPORT)]
        .filter(match => !(APP_TEST_FILE.test(name) && /\/fixtures\/[^/]+\.json$/.test(match[1] ?? "")))
        .map(match => `${name}: ${match[1]}`));
    expect(bypasses).toEqual([]);
  });
});
