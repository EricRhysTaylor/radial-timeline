#!/usr/bin/env node
/**
 * CSS Quality Checker
 * Scans styles.css for duplicate selectors and empty rulesets
 * Scans src/styles/*.css for !important declarations
 */

import { existsSync, readFileSync, readdirSync } from 'fs';
import postcss from 'postcss';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const cssPath = join(process.cwd(), 'styles.css');
const srcStylesDir = join(process.cwd(), 'src', 'styles');
const quiet = process.argv.includes('--quiet');

// ========================================
// Check 1: !important declarations in source CSS
// ========================================
function checkImportantDeclarations() {
  const violations = [];
  
  try {
    const cssFiles = readdirSync(srcStylesDir).filter(f => f.endsWith('.css'));
    
    for (const file of cssFiles) {
      const filePath = join(srcStylesDir, file);
      const content = readFileSync(filePath, 'utf-8');
      const lines = content.split('\n');
      
      lines.forEach((line, idx) => {
        if (line.includes('!important')) {
          violations.push({
            file,
            line: idx + 1,
            content: line.trim()
          });
        }
      });
    }
  } catch (error) {
    // src/styles may not exist in some setups - skip silently
  }
  
  return violations;
}

const importantViolations = checkImportantDeclarations();

function reportImportantViolations() {
  console.log(`\x1b[31m❌ Found ${importantViolations.length} !important declaration(s) in source CSS:\x1b[0m\n`);
  importantViolations.forEach(({ file, line, content }) => {
    console.log(`  \x1b[33m${file}:${line}\x1b[0m`);
    console.log(`    ${content}`);
    console.log('');
  });
  console.log('\x1b[33m💡 Fix: Use proper CSS specificity instead of !important:\x1b[0m');
  console.log('   - Increase selector specificity: .rt-settings-root .setting-item { }');
  console.log('   - Use data attributes for mode states: [data-mode="active"] .element { }');
  console.log('   - Order rules correctly: base → state → hover (later wins)');
  console.log('   - See docs/engineering/standards/modal-styling.md for patterns\n');
}

// ========================================
// Check 2: Duplicate selectors and empty rulesets
// ========================================
// styles.css is a build artifact: absent on a fresh checkout until the first
// esbuild run. Pre-build invocations skip the artifact check explicitly; the
// post-build invocation in the build chain enforces it on fresh output.
if (!existsSync(cssPath)) {
  if (importantViolations.length > 0) {
    reportImportantViolations();
    process.exit(1);
  }
  console.log('⚠️  styles.css not built yet — skipping duplicate/empty-ruleset check (source !important check passed; the post-build check enforces the artifact).');
  process.exit(0);
}

try {
  const css = readFileSync(cssPath, 'utf-8');
  
  const root = postcss.parse(css, { from: cssPath });
  const selectors = new Map();
  const emptyRules = [];
  const issues = [];

  root.walkRules(rule => {
    // A shared group and a narrower override can end with the same selector.
    // Compare complete lists and keep conditional rules out of the global scope.
    const selector = rule.selectors.join(', ');
    const line = rule.source.start.line;
    if (!rule.nodes.some(node => node.type !== 'comment')) {
      emptyRules.push({ selector, line });
    }
    // Nested selectors, media conditions and keyframes have their own scope.
    if (!selectors.has(rule.parent)) selectors.set(rule.parent, new Map());
    const siblings = selectors.get(rule.parent);
    const key = rule.selectors.slice().sort().join(', ');
    if (!siblings.has(key)) siblings.set(key, []);
    siblings.get(key).push(line);

    const declarations = new Set();
    for (const decl of rule.nodes.filter(node => node.type === 'decl')) {
      const prop = decl.prop;
      if (prop.startsWith('--') && [...decl.value.matchAll(/var\(\s*(--[\w-]+)/g)].some(m => m[1] === prop)) {
        issues.push(`Self-referencing token ${prop} at line ${decl.source.start.line}`);
      }
      const signature = JSON.stringify([prop, decl.value, Boolean(decl.important)]);
      if (declarations.has(signature)) issues.push(`Repeated declaration ${prop} at line ${decl.source.start.line}`);
      declarations.add(signature);
    }

    // One-line utility rules and engine-specific pseudo-elements often need
    // independent selectors. Invalid vendor selectors can invalidate a group.
    let prev = rule.prev();
    while (prev?.type === 'comment') prev = prev.prev();
    if (!rule.parent.name?.endsWith('keyframes') && prev?.type === 'rule' &&
        !/::?-/.test(prev.selector + selector) &&
        rule.nodes.every(n => n.type === 'decl') && rule.nodes.length >= 2 &&
        rule.nodes.length === prev.nodes.length &&
        rule.nodes.every((node, i) => node.prop === prev.nodes[i].prop &&
          node.value === prev.nodes[i].value && node.important === prev.nodes[i].important)) {
      issues.push(`Adjacent identical declaration blocks at lines ${prev.source.start.line}, ${line}`);
    }
  });

  // Find duplicates
  const duplicates = [];
  for (const siblings of selectors.values()) {
    for (const [selector, lines] of siblings) {
      if (lines.length > 1) duplicates.push({ selector, lines });
    }
  }
  
  // Report results
  let hasIssues = issues.length > 0;
  for (const message of issues) console.error(message);
  
  // Check for !important violations first
  if (importantViolations.length > 0) {
    reportImportantViolations();
    hasIssues = true;
  }
  
  if (duplicates.length > 0) {
    console.log(`⚠️  Found ${duplicates.length} duplicate CSS selector(s):\n`);
    duplicates.forEach(({ selector, lines }) => {
      console.log(`  ${selector}`);
      console.log(`    Defined at lines: ${lines.join(', ')}`);
      console.log('');
    });
    console.log('💡 Tip: Consolidate duplicate rules to avoid conflicts.\n');
    hasIssues = true;
  }
  
  if (emptyRules.length > 0) {
    console.log(`⚠️  Found ${emptyRules.length} empty CSS ruleset(s):\n`);
    emptyRules.forEach(({ selector, line }) => {
      console.log(`  ${selector}`);
      console.log(`    Line ${line}`);
      console.log('');
    });
    console.log('💡 Tip: Remove empty rulesets or add properties.\n');
    hasIssues = true;
  }
  
  if (!hasIssues) {
    if (!quiet) {
      console.log('✅ No CSS quality issues found (no duplicates, empty rulesets, or !important).');
    }
    process.exit(0);
  } else {
    process.exit(1);
  }
  
} catch (error) {
  console.error('Error reading styles.css:', error.message);
  process.exit(1);
}
