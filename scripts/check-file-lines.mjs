import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative } from "node:path";

const MAX_LINES = 5_000;
const ROOTS = ["apps", "packages", "scripts"];
const SOURCE_EXTENSIONS = new Set([".css", ".js", ".jsx", ".mjs", ".ts", ".tsx"]);
const IGNORED_DIRECTORIES = new Set(["dist", "node_modules"]);

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return IGNORED_DIRECTORIES.has(entry.name) ? [] : sourceFiles(path);
    return SOURCE_EXTENSIONS.has(extname(entry.name)) ? [path] : [];
  }));
  return nested.flat();
}

const files = (await Promise.all(ROOTS.map(sourceFiles))).flat();
const violations = [];
for (const file of files) {
  const content = await readFile(file, "utf8");
  const lines = content === "" ? 0 : content.split(/\r?\n/).length;
  if (lines > MAX_LINES) violations.push({ file: relative(process.cwd(), file), lines });
}

if (violations.length > 0) {
  for (const violation of violations) console.error(`${violation.file}: ${violation.lines} lines (maximum ${MAX_LINES})`);
  process.exitCode = 1;
} else {
  console.log(`File-size check passed: ${files.length} source files, maximum ${MAX_LINES} lines each.`);
}
