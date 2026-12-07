# Settings → AI checks the Local model once per change

Checked 2026-12-06 in Obsidian Test (profile `local-check-loop`) on a copy of the Sherlock demo vault:
`Demo Vaults/Testing Vaults/2026-12-06 Local check loop/Sherlock`. Never in Eric's Obsidian.
The Local server was Qwen3-4B (Q4_K_M) on llama.cpp's `llama-server`, one slot, 32,768-token context.
*The Valley of Fear* is a finished book, so Settings → Core shows the gold "book complete" card.

## What was wrong

With Settings open, the whole Radial Timeline settings page drew itself again about every 5 seconds.
Every draw built a new AI panel, and every new AI panel asked the Local model for a new check.

The chain, traced with call stacks in Obsidian Test:

1. Two settings saves land close together.
2. Obsidian 1.15 takes our own write for a change from another computer. It calls
   `onExternalSettingsChange`, then redraws the open Settings page (`SettingTab.update()`).
3. That draw saves again. The finished-book card saved its open/closed state on every draw
   (`ProgressSection.ts`), and Settings → Inquiry saved its class scan with a new scan time on
   every draw (`InquirySection.ts`). So step 1 happens again.

The loop also kept the Local preview on "Checking" most of the time, so its pills rarely stayed up.

## What changed

- The finished-book card saves only when its open/closed state changes.
- Settings → Inquiry saves its class scan only when the scan found something new.
- Settings keeps the last Local check while it is open. A redraw with the same Local settings shows
  that result instead of asking the server again. Closing Settings forgets it.
- Clicking the tab that is already open starts no check and saves nothing.
- Changing **Context window** or **Answer limit** now checks the Local model once.

The Local model is checked when you open Settings on the AI tab, come back to the AI tab, change the
server, model, key or limits, or press **Validate Local LLM**.

## Measured in Obsidian Test

Settings open on the AI tab, nothing touched. Counts from the plugin and from the server log
(`processing task` lines, one per check).

| Build | Window | Full Settings redraws | Settings saves | Checks on the server |
|---|---|---|---|---|
| `main` (a36bd6c1) | 132 s | 24 | 73 | 10 |
| This branch | 2 min after opening | 2 (opening) | 0 | 1 (opening) |
| This branch | 4 min 32 s idle, later | 0 | 0 | 0 |

Each real change, one at a time, with the fixed build (server checks before → after):

| What the author did | Checks |
|---|---|
| Opened Settings → Radial Timeline (AI tab) | 67 → 68 |
| Pressed **Validate Local LLM** | 68 → 69 |
| Changed **Answer limit** from 16000 to 12000 | 69 → 70 |
| Clicked **Core**, then **AI** | 70 → 71 |
| Changed **Context window** from 32768 to 2048 | 71 → 72 |
| Closed Settings, opened Inquiry, opened Settings again | 72 → 73 |
| Reopened Settings, then changed **Context window** from 2048 to 4096 1.6 s later, while the opening check was still running | 73 → 75: the opening check, then one more for 4096 |

Each count was read 25 to 30 seconds after the check, so a second check would have shown.

## Screenshots

| File | What it shows |
|---|---|
| `01-status-after-validate-light.png` | Local LLM Status after **Validate Local LLM**: Connected & validated, all checks passed. It stays on screen. |
| `02-preview-no-room-2048-light.png`, `-dark.png` | **Context window** 2048, **Answer limit** 12000, Inquiry open on *The Valley of Fear*: the preview reads "Inquiry (no room for book text)". The earlier session could not capture this pill, because the preview kept going back to "Checking". |
| `03-context-window-2048-light.png` | The two settings behind screenshot 02. |

## Not changed here

- Obsidian still takes some of our own saves for another computer's (step 2 above) and redraws
  Settings once. That redraw no longer saves and no longer checks the Local model, so it stops there.
- A redraw still re-reads the cloud provider keys, as it did before. With the loop gone this happens
  only on a real redraw.
- If Obsidian redraws Settings while the opening check is still running, that check's result is
  dropped and the redrawn page checks once more. It did not happen in these runs.
- Each draw of the tab bar registers its click listeners on the plugin, not on the page, so they are
  only released when the plugin unloads. Small; left for the overhead audit after 8.7.0.
