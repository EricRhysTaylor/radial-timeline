# Design Wizard — Completion Plan

> **Closed, November 28, 2026.** Done: **Design your own…** ships in every build, in Settings → Publish, and the compile test in `tests/publishing-pdf-assembly.test.ts` covers every setting it offers. Kept for history. Current work: [ROADMAP.md](../ROADMAP.md).

**Goal:** un-gate "Design your own…" (`plugin.betaFeatures` gate, PublishSection)
so from-scratch PDF style creation ships in release builds, without taking on
a combinatorial QA burden or a font-download subsystem.

**Origin:** Command Center Decision 2026-07-09 (Professional manuscript
export) + the 6.2.7 export release. This plan encodes the scope-shrink
strategy agreed with Eric on 2026-07-09.

---

## Current state (verified 2026-07-09)

Shipping today, in release builds:
- **Edit/fork path** — pencil button on each layout row in Settings → Publish
  opens `DesignedStyleWizardModal` pre-filled (`initialSpec`); editing a
  bundled layout forks a copy. Pro-gated via `isProActive`.
- **The engine is proven.** `generateDesignedStyleTex()` regenerates all four
  bundled fiction templates (they are *generated artifacts* of
  `BUNDLED_FICTION_SPECS`, not hand-authored `.tex`). The 6.2.7 release
  (widow/orphan penalties, `$header-includes$` hook) shipped through this
  exact generator with real-render verification.
- **Persistence** — `persistLayout()`: spec stored in
  `settings.pandocLayouts[].designedSpec`, compiled `.tex` written to
  `Radial Timeline/Pandoc/designed/<slug>.tex`, `tier:'pro'`,
  `origin:'designed'`.

Gated / unfinished:
1. **"Design your own…" button** is disabled unless `plugin.betaFeatures`
   is true (development vaults only; see `src/settings/featureGate.ts`) with
   tooltip "BETA release pending…". This is the gate this plan exists to
   remove.
2. **Font install is a Phase-1 stub** — the wizard's font row "Install"
   affordance opens a Notice; the planned Phase-2 download was never built.
3. **No QA harness** covers wizard-reachable spec space; only the four
   bundled spec points are render-verified.

Free wins already banked (6.2.7): designed layouts inherit widow/orphan
control, the `$header-includes$` hook (so the binding-gutter toggle and Pro
custom preamble work with them), and spec-drift overwrite on install.

---

## Strategy: shrink the space, don't conquer it

The wizard stalls whenever it is treated as a free-form designer: 8 category
tabs × dozens of controls = a design space nobody can QA. The fix is
editorial, not technical:

> **Creation is always "fork a curated archetype, then adjust within
> QA'd ranges."** Blank-canvas design is a non-goal, permanently.

The code already agrees — the from-scratch flow opens with the archetype
picker overlay and `cloneArchetypeSpec()` deep-clones a bundled spec. This
plan just finishes that thought: clamp the adjustable ranges, restrict fonts
to what we can guarantee, and prove the clamped space compiles.

---

## Workstreams

### A — Font picker: bundled + detected only (kills Phase 2)

Replace the Phase-1 install stub with a picker whose options are:
1. **Bundled families** (ship in `src/assets/fonts/`, listed in
   `BUNDLED_PANDOC_FONT_FILES`): Source Serif 4, Sorts Mill Goudy, Latin
   Modern. "Install" = the existing `installBundledPandocFonts()` copy —
   already written, already tested.
2. **Detected system fonts** from the curated `FONT_REGISTRY` rows whose
   files resolve on this machine (EB Garamond, Crimson, TeX Gyre Pagella,
   Arial…). Shown with an "installed on this system" badge; no install
   affordance at all.

Rules:
- No download path. Remove/repurpose the Phase-2 comments.
- A spec referencing a font that resolves neither way → wizard blocks Save
  with the same structured font diagnostic the export modal uses
  (`getStructuredFontDiagnostic`) — one policy, both surfaces.
- `FONT_REGISTRY` (fontResolver.ts) stays the single source of truth; adding
  a font remains a one-row change.

### B — Clamp controls to QA'd neighborhoods

For each category tab, define min/max (and step) around the values the four
bundled specs actually use, rather than whatever the widget allows:
- margins 0.75–1.25 in; body size 10–13 pt; line spacing 1.15–2.0;
  chapter/opener spacing fractions 0.08–0.5; letter-spacing 0–20.
- Enum controls (header mode, folio position, opener style, chapter mode)
  are already closed sets — no work.
- Encode the clamps in one exported table (e.g. `WIZARD_CONTROL_RANGES` next
  to the spec types) so the compile matrix (C) and the sliders read the same
  numbers. No hardcoded ranges inside slider construction.

### C — Compile matrix: the un-gating evidence

Extend the `RT_PUBLISH_PDF_ASSEMBLY=1`-gated suite with a wizard matrix:

- For each archetype × each numeric control at {min, max} (one-at-a-time,
  not cross-product) × each enum value not already covered by a bundled
  spec: `generateDesignedStyleTex(spec)` → `pandoc --pdf-engine=xelatex`
  a fixture manuscript → **assert exit 0 and non-empty PDF**.
- Compile-only assertions need pandoc + xelatex, both present on this
  machine (`~/.local/bin/pandoc` 3.10, TeX Live 2026). The deeper
  text-extraction assertions in the existing suite need poppler
  (`pdftotext`/`pdfinfo`) — not required for the matrix.
- One-at-a-time keeps the matrix ~O(archetypes × controls × 2) ≈ low
  hundreds of fast XeLaTeX runs; acceptable as a manual pre-release gate,
  not per-commit CI.
- Any red cell → tighten the clamp in B or fix the fragment emitter. The
  matrix green at the clamped ranges **is** the definition of "safe to
  un-gate."

### D — Un-gate + UX truth-telling

- Remove the `plugin.betaFeatures` guard on "Design your own…" once A–C land.
- First wizard screen copy should say what the feature now is: "Start from
  a professional layout and make it yours" (fork-first framing), not
  blank-canvas language.
- Keep designed styles always-Pro (`templateTiering` already enforces).
- Run `/feature-audit` before flipping the flag (repo rule for significant
  additions).

### E — Fold in the deferred Standard-font decision

6.2.7 deferred replacing the free Standard Manuscript layout's body font
(system Arial — the only bundled layout with no shipped font files). Decide
here, once the A-picker exists: either bundle a metrically-reasonable free
sans/serif and migrate the spec, or keep Arial and mark the layout
"system font" in its card. Don't silently change existing users' output —
whichever way, note it in release notes.

---

## Un-gating checklist

- [x] A: font picker lists bundled + detected only; install = existing copy
      path; save blocked on unresolvable font via structured diagnostic
- [x] B: `WIZARD_CONTROL_RANGES` table exported; sliders + matrix share it
- [x] C: compile matrix green at clamped ranges (archetypes × control
      extremes × uncovered enum values)
- [x] D: flag flipped; fork-first copy; `/feature-audit` pass complete
- [x] E: Standard-layout font decision made and release-noted.
      Eric, 2026-11-17: keep Arial (no existing PDF changes), say so on
      the layout's card ("Uses Arial from this computer"), and add TeX
      Gyre Heros to the font list as a sans that needs no install. The
      layout this plan calls "Standard Manuscript" is the one the UI
      calls Basic.
- [x] Wiki: `wiki/Manuscript-Export.md` describes fork-first creation
      (publishes with the release)
- [x] Release notes entry (`draft-for-release-8.0.5.md`)

## What was built (2026-11-17)

Paths, so the next reader does not have to rediscover them:

- **A** — `src/publishing/wizardFontChoices.ts` (which fonts the picker
  offers), `src/publishing/fontDiagnosticMessage.ts` (the one missing-font
  message, shared with the export dialog), `src/publishing/designedLayoutFiles.ts`
  (Save installs an included font and writes the vault font path; export
  refreshes that path). The "Custom (system font)" option, added after this
  plan (#35), stays: it is offered under "On this computer" and passes the
  same found-or-blocked check.
- **B** — `src/publishing/wizardControlRanges.ts`. Two deliberate differences
  from the numbers above: line spacing is 1.0–2.0, not 1.15–2.0, because the
  wizard's "Tight" card is 1.0 and already ships; and three controls this
  plan did not list have ranges (custom paper 4.25–8.5 × 6.75–11.7 in,
  paragraph indent 0–3 em). A stored value outside a range is warned about
  and left alone until the author edits that control.
- **C** — `src/publishing/wizardControlMatrix.ts` builds the cases;
  `tests/publishing-pdf-assembly.test.ts` ("Design wizard compile matrix")
  runs them through `runPandocOnContent`, the plugin's own Pandoc call. 444
  cases, about 45 seconds with `npm run publish:pdf-assembly -- --maxConcurrency=8`.
  First run: 4 failures, all the scene separator `⁂` (no offered font has the
  glyph, and the exporter refuses to print an empty box). Fixed by limiting
  the separator field to printable ASCII plus `WIZARD_SEPARATOR_MARKS`, and
  by compiling every accepted mark with every offered font.
- **D** — gate removed in `src/settings/sections/PublishSection.ts`;
  "Import template…" keeps its gate.

Not covered by the matrix on the machine it ran on: EB Garamond and Crimson
Text, which were not installed. The picker does not offer them there and
Save refuses them; where they are installed they are loaded the same way as
Arial (`\setmainfont{Name}`), which is covered.

## Explicitly out of scope — permanently or for later

- Font downloading from the network (permanently — bundled/system only)
- Blank-canvas (non-archetype) creation (permanently — fork-first is the
  product)
- Live WYSIWYG preview beyond the existing pictogram/preview cards (later;
  compile matrix covers correctness, preview is polish)
- Drop caps / `lettrine`, half-title & `\frontmatter` machinery, PDF/X
  (tracked in the 2026-07-09 Decision doc as future print-readiness work)

## Verification commands

```bash
export PATH="$HOME/.local/bin:/Library/TeX/texbin:$PATH"   # pandoc 3.10 + TeX Live 2026
npx tsc --noEmit
npx vitest run
RT_PUBLISH_PDF_ASSEMBLY=1 npx vitest run tests/   # includes the new matrix
npm run build-only                                 # never npm run build (auto-commits)
```

Line references (drift-prone, verified 2026-07-09): scratch-create gate
`PublishSection.ts:~2845`; archetype clone `DesignedStyleWizardModal.ts:~260`;
Phase-1 font stub `DesignedStyleWizardModal.ts:~1326-1340`; persist
`DesignedStyleWizardModal.ts:~2305-2370`; beta gate
`src/settings/featureGate.ts` (`detectBetaFeatures`).
