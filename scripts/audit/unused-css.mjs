#!/usr/bin/env node
// Check plugin classes against runtime strings and reviewed per-file builders.
// TypeScript evidence is a static check. Verify the actual state before deletion.
//
// Usage: node scripts/audit/unused-css.mjs [--json out.json]
import fs from 'node:fs';
import path from 'node:path';
import { producers, hostClasses } from './css-producers.mjs';
import { cssClassNames, classEvidence } from './source-analysis.mjs';

const root = process.cwd();
const jsonIdx = process.argv.indexOf('--json');
const jsonOut = jsonIdx > -1 ? process.argv[jsonIdx + 1] : null;
// --check: fail when the hard-unused count exceeds scripts/unused-css-baseline.json
// (a ratchet; --write-baseline records the current count).
const checkMode = process.argv.includes('--check');
const writeBaseline = process.argv.includes('--write-baseline');
const baselinePath = path.join(root, 'scripts/unused-css-baseline.json');
const walk = (d, ext, out = []) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') walk(p, ext, out); }
        else if (p.endsWith(ext)) out.push(p);
    }
    return out;
};
const cssFiles = walk(path.join(root, 'src/styles'), '.css');
const sourceTokens = new Set();
const builders = new Map();
for (const file of walk(path.join(root, 'src'), '.ts')) {
    if (file.endsWith('.test.ts') || file.endsWith('.d.ts')) continue;
    const { literals, patterns } = classEvidence(fs.readFileSync(file, 'utf8'), file);
    for (const value of literals) sourceTokens.add(value);
    builders.set(path.relative(root, file).split(path.sep).join('/'), patterns);
}
const classDef = new Map();
for (const f of cssFiles) {
    for (const name of cssClassNames(fs.readFileSync(f, 'utf8'), f)) {
        if (!classDef.has(name)) classDef.set(name, new Set());
        classDef.get(name).add(path.relative(root, f));
    }
}
const real = [], dyn = [], host = [];
for (const [c, files] of classDef) {
    if (sourceTokens.has(c)) continue;
    const entry = { c, files: [...files] };
    const producer = producers.get(c);
    if (hostClasses.has(c)) host.push(entry);
    else if (producer && builders.get(producer)?.some(pattern => pattern.test(c))) dyn.push({ ...entry, producer });
    else real.push({ ...entry, producer });
}
console.log(`distinct classes: ${classDef.size} | reviewed dynamic: ${dyn.length} | host: ${host.length} | unverified: ${real.length}`);
const byFile = {};
for (const u of real) for (const f of u.files) (byFile[f] = byFile[f] || []).push(u.c);
console.log('\nunverified by file:');
for (const [f, cs] of Object.entries(byFile).sort((a, b) => b[1].length - a[1].length)) console.log(String(cs.length).padStart(5), f);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ real, dyn, host }, null, 1));
if (writeBaseline) {
    fs.writeFileSync(baselinePath, JSON.stringify({ hardUnused: real.length, updatedAt: new Date().toISOString() }, null, 2) + '\n');
    console.log(`Baseline written: ${real.length} hard-unused classes.`);
}
if (checkMode) {
    const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    if (real.length > baseline.hardUnused) {
        console.error(`\n❌ Unused CSS ratchet: ${real.length} unverified classes > baseline ${baseline.hardUnused}. Check the rule and its emitter. Review dynamic variants in scripts/audit/css-producers.mjs.`);
        process.exit(1);
    }
    console.log(`\n✅ Unused CSS ratchet held (${real.length} <= baseline ${baseline.hardUnused}).`);
}
