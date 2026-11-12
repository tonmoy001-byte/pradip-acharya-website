import fs from "node:fs/promises";
import path from "node:path";

const EXCLUDED_SEGMENTS = new Set(["node_modules", ".git", ".next", "dist", "build", ".insforge"]);

function shouldExcludeDeploymentPath(normalizedName) {
  const segments = normalizedName.split("/");
  if (segments.some((segment) => segment === ".env" || segment.startsWith(".env."))) return true;
  if (segments.some((segment) => EXCLUDED_SEGMENTS.has(segment))) return true;
  return normalizedName === ".DS_Store" || normalizedName.endsWith("/.DS_Store") || normalizedName.endsWith(".log");
}

async function collectFiles(rootDirectory) {
  const files = [];
  async function walk(currentDirectory) {
    const entries = await fs.readdir(currentDirectory, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolutePath = path.join(currentDirectory, entry.name);
      const normalizedPath = path.relative(rootDirectory, absolutePath).split(path.sep).join("/").replace(/\\/g, "/");
      if (!normalizedPath || shouldExcludeDeploymentPath(normalizedPath)) continue;
      if (entry.isDirectory()) { await walk(absolutePath); continue; }
      if (!entry.isFile()) continue;
      const stat = await fs.stat(absolutePath);
      files.push({ path: normalizedPath, size: stat.size });
    }
  }
  await walk(rootDirectory);
  return files;
}

const rootDirectory = process.cwd();
const files = await collectFiles(rootDirectory);
const required = ["package.json", "package-lock.json", "next.config.ts", "tsconfig.json", "proxy.ts", "app/page.tsx", "app/layout.tsx"];
const present = new Set(files.map((f) => f.path));
const missingRequired = required.filter((p) => !present.has(p));
const publicFiles = files.filter((f) => f.path.startsWith("public/"));
const totalSize = files.reduce((sum, f) => sum + f.size, 0);

console.log("File count:", files.length);
console.log("Total size (bytes):", totalSize);
console.log("Public files:", publicFiles.length);
for (const name of required) {
  console.log(`${present.has(name) ? "OK " : "MISSING "} ${name}`);
}
if (missingRequired.length) {
  console.log("MISSING REQUIRED:", missingRequired.join(", "));
  process.exitCode = 1;
} else {
  console.log("All required files present.");
}
