const fs = await import("node:fs/promises");
const path = await import("node:path");

const root = process.cwd();
const outDir = path.join(root, "www");
const entries = [
  "index.html",
  "styles.css",
  "app.js",
  "manifest.webmanifest",
  "service-worker.js",
  "assets",
  "vendor"
];

await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

for (const entry of entries) {
  await fs.cp(path.join(root, entry), path.join(outDir, entry), { recursive: true });
}

console.log(`Built ${outDir}`);
