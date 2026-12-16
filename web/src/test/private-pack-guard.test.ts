import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkPublicPackAssets } from "../../scripts/private-pack-guard";

it.each(["jaccard-baseline", "jaccard-improved", "graph-baseline", "graph-improved"])(
  "blocks restricted research pack %s in directories and indexes",
  (id) => {
    const root = mkdtempSync(join(tmpdir(), "lecturesight-guard-"));
    try {
      mkdirSync(join(root, id));
      expect(() => checkPublicPackAssets(root)).toThrow();
      rmSync(join(root, id), { recursive: true });
      writeFileSync(join(root, "index.json"), JSON.stringify({ packs: [{ id }] }));
      expect(() => checkPublicPackAssets(root)).toThrow();
    } finally {
      rmSync(root, { recursive: true });
    }
  },
);
