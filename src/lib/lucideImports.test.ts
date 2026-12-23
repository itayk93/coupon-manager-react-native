import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /(?<!\.test)\.tsx?$/.test(entry.name) ? [path] : [];
  });

describe("lucide icons in the bundle", () => {
  // One leftover import of the library's index packs every icon it has: ~1.9MB.
  it("imports each icon from its own file, so the whole library is never packed", () => {
    const imports = [...sources("src"), ...sources("app")].flatMap(
      (file) => readFileSync(file, "utf8").match(/import\s[^;]*?from\s*["']lucide-react-native["']/g) ?? [],
    );
    expect(imports.length).toBeGreaterThan(50);

    // In a child process: babel.config.js is CommonJS and resolves from the root.
    const leftovers = execFileSync(
      process.execPath,
      [
        "-e",
        `const { transformSync } = require("@babel/core");
         const [plugin] = require("./babel.config.js")({ cache() {} }).plugins;
         const imports = JSON.parse(require("fs").readFileSync(0, "utf8"));
         const left = imports.filter((code) => {
           const out = transformSync(code, {
             filename: "icons.tsx", babelrc: false, configFile: false, plugins: [plugin],
             parserOpts: { plugins: ["typescript", "jsx"] },
             generatorOpts: { compact: false },
           }).code;
           return out.split("\\n").some((line) =>
             /from ['"]lucide-react-native['"]/.test(line) &&
             !/^import type /.test(line) &&
             line.replace(/.*\\{(.*)\\}.*/, "$1").split(",").some((n) => !/^\\s*(type |LucideIcon\\b|LucideProps\\b)/.test(n)));
         });
         process.stdout.write(JSON.stringify(left));`,
      ],
      { input: JSON.stringify(imports), encoding: "utf8" },
    );
    expect(JSON.parse(leftovers)).toEqual([]);
  });
});
