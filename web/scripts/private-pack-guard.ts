import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";

// Vite copies publicDir wholesale, including files excluded by .gitignore.
export function checkPublicPackAssets(directory: string, visited = new Set<string>()): void {
  const realDirectory = realpathSync(directory);
  if (visited.has(realDirectory)) return;
  visited.add(realDirectory);
  const privateName = /^(?:cs50-private-.*\.zip|(?:cs50-binary-search-excerpt|sample-lecture)(?:_pack\.zip)?|(?:jaccard|graph)-(?:baseline|improved)(?:\.zip)?|(?:jaccard-similarity|graph-linear-algebra))$/i;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (privateName.test(entry.name)) {
      throw new Error(`Remove the private pack export from the public build: ${file}`);
    }
    if (entry.isDirectory() || (entry.isSymbolicLink() && statSync(file).isDirectory())) checkPublicPackAssets(file, visited);
    else if (entry.name === "manifest.json" || entry.name === "index.json") {
      const metadata = readFileSync(file, "utf8");
      if (/cs50-binary-search-excerpt|cs50\.harvard\.edu\/x\/shorts\/binary_search|(?:jaccard|graph)-(?:baseline|improved)/i.test(metadata)) {
        throw new Error(`Private CS50 pack referenced by public metadata: ${file}`);
      }
    }
  }
}
