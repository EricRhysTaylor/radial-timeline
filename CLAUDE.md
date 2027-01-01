# Agent Instructions — Radial Timeline

Applies to all coding agents (Claude Code, Codex, Gemini — AGENTS.md is a symlink to this file). Company-wide context and shared doctrine: `/Users/ericrhystaylor/Documents/Radial Timeline LLC/CLAUDE.md`.

## Master sessions and delivery

Eric works with one master conversation per provider across all three products. One lead owns each issue, coordinates scoped workers and reports back. Use the shared issue ID in each board claim. On Eric's Mac, read `~/Documents/Radial Timeline LLC/Command Center/Master Sessions.md` and check the lead's review inbox before resuming. Never register workers as masters.

- Fetch origin, check `git log HEAD..origin/main -- <affected paths>` and inspect overlapping PRs with `gh pr list` before editing or pushing.
- Start each task from `origin/main` in `~/Developer/worktrees/radial-timeline/<name>` or the host's required isolated worktree. Record any alternate path. Leave the main checkout untouched. Give each task one branch per affected repo, named `<provider>/YYYY-MM-DD-<topic>` with the prefix `codex`, `claude` or `gemini`. Give each file one writer at a time.
- Check the result, commit only task files and run `git push -u origin <branch>`. Verify the remote commit. Open the PR into `main`. End its description with `Checked by:` and `Reviewed by:` lines. Report only checks and reviews that ran.
- When the round is complete, use the Control Board's `ready` command. Keep two independent outside reviews for code. Prose-only docs follow the board's exemption. The lead handles technical findings and the re-check. Keep prior feature decisions through routine fixes. Ask Eric only about three things (2026-12-30, `Command Center/Decisions/2026-12-30 Eric is asked about three things.md`): a new feature or design he hasn't asked for or approved (or taking a feature away), the yes to release, and a step that can't be undone. Settle bugs, wording and small changes to approved screens yourself, and ask once. A changed disputed version still needs the current approval required by `merge-check`.
- Once the reviews and the board's `merge-check` pass, the lead merges the task PR into `main`, which is the release queue. Eric asking for the change is his yes to it. Pictures go to him for information. During a plugin release, from the version push until it is public, merge only that release's own repairs into `main`: any other merge stops the release from finishing. Exception: installed plugins download `scripts/models/pricing.json`, `local-models.json` and `latest-models.json` straight from `main`, so merging a change to them publishes it. Merge one only after Eric's yes to that change. Never bypass review checks. Verify the merge and a clean task worktree before removing it and deleting the merged task branch locally and remotely. For unfinished work, leave the branch, worktree, progress and next step in Command Center's Agent Runs.
- Release questions are collected on request, with no fixed approval or release times. Feature approval, merge and public release are separate steps.

Use only Obsidian Test with a copied vault and `Video/tools/capture/obsidian-bg.sh`. Never run checks in Eric's personal vaults.

## Product naming

Use **Radial Timeline** in full in product copy, UI labels, wiki prose, and new code comments. Do not abbreviate the product name to **RT**. The manuscript source button is **Radial Timeline Book**. The shortened logo is a graphic mark, not the product's written name.

Preserve established technical identifiers (such as `ert-*` CSS classes and existing persisted keys), literal filenames, and controls where `RT` means **Runtime**. Do not rename these as part of a copy edit.

## GitHub issues are inbound only — never file your own

**Do not open GitHub issues.** Not for bugs you find, not for design
proposals, not for triage notes, not "filed for triage, not a commitment to
scope." The issue tracker is where *other people* report problems and where
we respond to them. It is not our record-keeping system.

This repo is **public and has real users filing real reports** — #14 alone
drew four outside contributors asking for local-LLM support. Agent-authored
tickets bury those people under our own noise, and publish internal
root-cause analysis, file paths, and unshipped design thinking to anyone
reading.

Where findings actually go:

- **A bug you can fix** → fix it. The analysis belongs in the commit or PR
  that carries the fix, attached to the change rather than floating free.
- **A bug you should not fix unilaterally** → report it to Eric in the
  session. He decides whether it becomes work.
- **Design proposals and open questions** → the session, or a doc under
  `docs/engineering/`. Never an issue.

Responding to issues opened by other people is expected and welcome.
Opening them is not. This rule was added after five agent-authored issues
were filed on the public Editorialist repo and had to be closed.

## Live tests that send email: one test address

Owner's decision, 2026-11-17. Every live test that makes the real services
send email (sign-up, sign-in, magic link, password or backup-code flows,
invitations, newsletter sign-up, Resend or Supabase Auth test sends) uses one
fixed address: `ericrhystaylor+rt-qa@gmail.com`.

- Never make up a new plus-address (`+rt-signup-<date>qa`, `+nltest`,
  `+rttest1`...) and never use Eric's plain address for a test. Each new
  alias lands in his inbox as if a real person had signed up, and leaves
  another test account behind.
- Reuse the existing test account. If a test really needs a brand-new
  account, ask Eric first rather than creating a second one.
- Unit tests, fixtures and docs use `example.com` addresses, never a real
  inbox.
- In the final report, say which live emails the run caused: the flow, the
  number of emails, and that they went to the test address. Note any email
  sequence a test started that will keep sending (for example a newsletter
  welcome series), and stop it when the test ends if you can.
- Exception: a preview Eric asked to see (a newsletter draft, a new email
  template) goes to his own address, as the email repo's docs describe. That
  is a review copy, not a test.

## Cloud sessions

A cloud build does not update a local vault. Hand the verified branch and PR to the lead, who merges after review. Only a separate Mac sync of merged work updates a local installation.

## Releases: Eric approves the version and the notes

Owner's decision, 2026-11-20. This applies to every public release an agent runs.

- **Ask before Step 1 of `npm run release`.** Step 1 pushes the new version to `main`, and Obsidian sees it at once.
- **Ask once, in one release message** (AskUserQuestion, or the session's equivalent), never as a line inside a report. Name any one-way door in it, and what could not be tested. One yes answers all of it. Eric must approve:
  - **the version number**, saying why it is a patch, minor or major release;
  - **the draft release notes**, with a link he can open on his phone. Push `docs/releases/draft-for-release-<v>.md` on a task branch and link it on GitHub, where its screenshots render.
- The lead merges the reviewed PR containing the approved draft, verification record and wiki updates before the release. Verify those files on the merged commit. The release script requires a clean, current `main` and pushes a version commit. Reserve that operation for Eric or a separately authorized release process with explicit permission for that push. Task agents never commit on main.
- **No release until Obsidian's scan of the final `main` is read and clean** (Eric, 2026-12-31). Merge and push everything first, scan that commit, fix what it finds, and name every warning that stays in the release message. `npm run release` stops without the record. Steps: `docs/engineering/standards/release-process.md`, "The scan".
- **Run the release only after his yes** to that version. A correction to the notes or a fix afterwards needs no second yes (`Command Center/Decisions/2026-12-25 One yes through publication.md`). A different version number, a new feature or a new one-way door does.
- **"Release" from Eric starts this process; it is not the approval.**
- **Release queues (2026-12-22):** Community and the platform batch their
  changes on a `next` branch and go live on request. This repo has no
  `next`: reviewed task PRs merge into `main`. Merged `main` is the
  unreleased batch. Its train is the release: one hands-on Obsidian check
  of the batch in Obsidian Test with a copied vault, then Eric's approval of version and
  notes. A plugin change that needs a Community or platform change says so in
  its commit; that side lands on their `next` and goes live at their train,
  before the plugin release that relies on it. Decision:
  `Command Center/Decisions/2026-12-22 Release queues, no fixed times.md`.
- **The wiki ships with the release** (Eric, 2026-12-10). Write each What's new feature into `wiki/` before the release, and name its page on the item's line in `docs/releases/checked-<v>.md` (`— wiki: Scene-Time`, or `— wiki: none needed (why)`). The release check refuses a release without it. `npm run release` publishes the wiki itself, after the release is public.
- The version rule, the screenshot rule and the wiki rule are in `docs/engineering/standards/release-process.md`, "Release notes".

## Audit Ownership

- Recurring engineering audits are agent-owned tasks, not manual user tasks.
- When Daily Control Tower, Friday Release Gate, or Biweekly Deep Audit is due,
  the agent should run the appropriate repo command itself:
  - `CI=true npm run auditDaily -- --no-record`
  - `CI=true RT_RELEASE_BUILD=1 node esbuild.config.mjs production && CI=true npm run auditFriday -- --no-record`
  - `CI=true RT_RELEASE_BUILD=1 node esbuild.config.mjs production && CI=true npm run auditDeep -- --no-record`
- Save private reports in Command Center. If a public report belongs in the repo, commit that file alone on the task branch for review. Never use `npm run backup` for agent work.
- Do not tell Eric to run these commands manually unless he explicitly asks for
  the raw command instead of agent execution.

## Build

- Build in task worktrees with `CI=true npm run build`. Use `CI=true` for every verification command that builds, including `build-only`, `gates` and audits. A plain build writes to personal vaults.
- TypeScript check: `npx tsc --noEmit`
- Build must pass before considering work complete

## Code Style

- This is an Obsidian plugin (TypeScript)
- CSS classes use `ert-` prefix (ERT design system)
- Modal sizing uses inline styles (Obsidian pattern), marked with `// SAFE:` comments
- Event listeners in Modal classes use direct `.addEventListener()` (Modal lifecycle manages cleanup)
- **Scene YAML belongs to the author.** Never add frontmatter fields to
  operate plugin features — operational state lives in sidecars or plugin
  data. Every scene YAML field must serve the author (readable by them, or
  materially helps AI understand the scene). Managed fields are defined by
  the advanced YAML manager templates (Settings → Core); everything else is
  an author custom field, untouched beyond sorting. Full rule + case study:
  `docs/engineering/standards/code-doctrine.md` → "Scene YAML Belongs to the
  Author"

## Strings and translations (English first until features settle)

Owner's decision, 2026-11-07. Full rule: `docs/engineering/standards/i18n.md`.

- Add new strings to `src/i18n/locales/en.ts` only. The other languages show
  the English string until they are translated; `t()` falls back to English.
- When an English string's meaning changes, delete that key from every other
  locale, so the language shows the new English text instead of an outdated
  translation. Delete a removed key from every locale too.
- One translation pass brings the languages back to full coverage before a
  major release (8.0).
- Keep every existing language. Do not remove a locale.
- `npm run release:i18n` reports each language's coverage and fails on a key
  English no longer has. For an `x.0.0` release the preflight adds
  `--full-coverage`, which also fails on any string still shown in English.

## Refactor Guard

Before performing any architectural refactor the agent must read:

- `docs/engineering/INDEX.md`
- `docs/engineering/standards/code-doctrine.md`
- `docs/engineering/standards/inquiry-critical-path-rules.md`
- `docs/engineering/standards/refactor-playbook.md`

All refactors must follow the RT Engineering Doctrine.
Refactors must reduce complexity and remove fallback logic
rather than adding additional abstraction layers.

Or use `/refactor` slash command which loads them automatically.

## Feature Audit Guard

Before considering any new feature or significant addition complete, the
agent must run a post-feature audit, cleanup, and harden pass per:

- `docs/engineering/standards/feature-audit-playbook.md`

This pass is report-first (no edits without approval), does not add
features, and verifies via `tsc --noEmit` / `vitest`, with
`env CI=true npm run build` when a build is needed. Never run plain
`npm run build` or `build-only`: they copy the plugin into Eric's own vaults.

Or use the `/feature-audit` slash command which loads the playbook and
supporting doctrine automatically.
