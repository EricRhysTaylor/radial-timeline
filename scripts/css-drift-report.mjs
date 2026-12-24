#!/usr/bin/env node
// Dumps the full CSS drift offender list to docs/engineering/audits/css-drift-debt.md
// Use the gate's file inventory and warning rules, including nested feature folders.
import fs from "node:fs";
import path from "node:path";
import { WARN } from "./css-drift-check.mjs";

const ROOT = process.cwd();
const OUTPUT = path.join(ROOT, "docs/engineering/audits/css-drift-debt.md");
const rel = (p) => path.relative(ROOT, p);
const buckets = { "spacing-px": [], "raw-hex": [], "shadow-rgba": [], "rt-legacy": [] };
for (const { rule, file, sample, line } of WARN) {
  buckets[rule].push({ file: rel(file), line, sample });
}

const total = WARN.length;
const timestamp = new Date().toISOString();

let md = "";
md += "# CSS Drift Debt\n\n";
md += `Generated: ${timestamp}\n\n`;
md += "Run `node scripts/css-drift-report.mjs` to refresh this list. It includes each source stylesheet under `src/styles` once.\n\n";
md += "## Totals\n\n";
md += `- **Total WARN hits:** ${total}\n`;
for (const rule of Object.keys(buckets)) {
  md += `- \`${rule}\`: ${buckets[rule].length}\n`;
}
md += "\n## Reviewing a change\n\n";
md += "1. Check [the closure audit](../standards/css-drift-debt.md) for the scope and rationale of each exception.\n";
md += "2. Remove retired entries from `scripts/audit/css-exceptions.mjs`. Document the reason for any new exception.\n";
md += "3. Rebuild and re-run `npm run css-drift -- --maintenance` to confirm the count dropped.\n";
md += "4. After verifying a reduction, run `npm run css-drift -- --maintenance --update-baseline`.\n\n";
md += "### Fix hints per rule\n\n";
md += "- `spacing-px` — check the fixed steps and their scopes in `src/styles/base.css`. Inside `.ert-ui`, check the density tokens in `src/styles/rt-ui.css` in normal and compact mode. Use Obsidian’s `--size-*` scale where the values match.\n";
md += "- `raw-hex` — use matching theme or plugin colors. Check SVG paint, print colors and fallbacks before changing them.\n";
md += "- `shadow-rgba` — replace raw `rgba(...)` in `box-shadow` with `color-mix(in srgb, var(--...) N%, transparent)` or an ERT shadow token.\n";
md += "- `rt-legacy` includes supported SVG renderer names. Check `css-namespace-policy.md` before changing them.\n";

for (const rule of Object.keys(buckets)) {
  const items = buckets[rule];
  md += `\n## \`${rule}\` (${items.length})\n\n`;
  if (!items.length) {
    md += "_No hits. 🎉_\n";
    continue;
  }
  const byFile = new Map();
  for (const it of items) {
    if (!byFile.has(it.file)) byFile.set(it.file, []);
    byFile.get(it.file).push(it);
  }
  const sortedFiles = [...byFile.keys()].sort((a, b) => byFile.get(b).length - byFile.get(a).length);
  for (const f of sortedFiles) {
    const hits = byFile.get(f);
    md += `\n### ${f} (${hits.length})\n\n`;
    md += "```\n";
    for (const h of hits) {
      md += `${f}:${h.line}: ${h.sample}\n`;
    }
    md += "```\n";
  }
}

fs.writeFileSync(OUTPUT, md);
console.log(`Wrote ${total} reviewed warnings to ${rel(OUTPUT)}`);
