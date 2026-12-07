# Seth's Local LLM follow-ups (issue #78): what was checked in Obsidian Test

Checked 2026-12-06 in Obsidian Test (profile `seth-localai`) on a copy of the Sherlock demo vault:
`Demo Vaults/Testing Vaults/2026-12-06 Seth LocalAI/Sherlock`. Never in Eric's Obsidian.

> **Later the same day the Model capabilities toggles were removed** (Eric: "The doors are open").
> Every AI feature now runs on a Local model. Screenshots 02, 03 and 05 and the toggle mentions in
> the real-model section show the earlier build. See "Every feature open to a Local model" below.

The Local server was a stand-in for LocalAI with llama.cpp serving a slow reasoning model
(`qwen3-235b-a22b-thinking`, OpenAI-compatible at `http://127.0.0.1:8089/v1`). Like llama.cpp, it
counts thinking as output: a request whose token limit is under 6,200 gets an answer cut off
mid-thought (`finish_reason: length`, no JSON). It waits a set number of seconds before answering,
and logs each request's token limit.

## Screenshots

| File | What it shows |
|---|---|
| `01-settings-time-limit-and-answer-limit.png` | Settings → AI → Local LLM Configuration: **Time limit per answer (minutes)** set to 20, **Context window** 131072, **Answer limit (tokens)** 32000. |
| `02-inquiry-local-missing-capabilities.png` | Inquiry with the Local model before **High output ceiling** is turned on: read-only, and the panel names the missing capability and where to turn it on. |
| `03-inquiry-local-ready.png` | The same Inquiry once all three **Model capabilities** are on: "OpenAI-Compatible · qwen3-235b-a22b-thinking", ready to run. |
| `04-inquiry-local-run-finished.png` | A full Inquiry run on *The Valley of Fear* with the Local model: four passes, finished with a result. |
| `05-settings-other-model-shows-its-own-values.png` | After picking a second model (`qwen3-8b`) in the AI Strategy model menu: **Context window** and **Answer limit** are empty (defaults shown greyed), and all three **Model capabilities** are off. Clicking into **Answer limit** and pressing Tab saved nothing for it. Picking the thinking model again showed 32000, 131072 and all three toggles on. |

Typing `1e4` into **Answer limit** and pressing Tab shows "Enter a whole number between 256 and 2000000, or leave it empty." and keeps the saved 32000.

## Stand-in server log (what Radial Timeline sent)

With an earlier build, before the check used the **Answer limit**, **Validate Local LLM** asked for a fixed 64 tokens:

```
22:35:42 completion max_completion_tokens: 64
22:38:25 completion max_completion_tokens: 64
```

After the change, every request asks for the declared 32,000 tokens. The Inquiry run's four passes:

```
22:43:30 completion max_completion_tokens: 32000  (163,869 prompt characters)  answered 2.0 s, stop
22:43:32 completion max_completion_tokens: 32000  (153,039)                    answered 2.0 s, stop
22:43:34 completion max_completion_tokens: 32000  (36,978)                     answered 2.0 s, stop
22:43:36 completion max_completion_tokens: 32000  (18,657)                     answered 2.0 s, stop
```

A wait longer than the old 2-minute ceiling. The stand-in answered after 150 seconds, and Radial Timeline waited for it instead of giving up:

```
22:43:57 completion max_completion_tokens: 32000
22:46:27 answered afterSeconds: 150.006, finish_reason: stop
22:46:28 completion max_completion_tokens: 32000   (the structured check that follows)
22:48:58 answered afterSeconds: 150.017, finish_reason: stop
```

On load, the vault copy's saved 45-second wait became 10 minutes, and the one-time change was recorded
in `appliedMigrations` (`local-llm-wait-10-minutes-2026-12-06`).

## A real reasoning model: Qwen3-4B on llama.cpp

Checked the same evening with a real model instead of the stand-in: Qwen3-4B (Q4_K_M) on llama.cpp's
own server (`llama-server`, OpenAI-compatible at `http://127.0.0.1:8091/v1`, reasoning on, one slot,
32,768-token context, an API key). In Settings: **Setup** Custom, **Context window** 32768, **Answer
limit** 16000, all three **Model capabilities** on. Screenshots are in `real-model/`, each in dark and
light.

| File | What it shows |
|---|---|
| `real-model/10-settings-validated-*.png` | Local LLM Configuration with the llama.cpp server, checked and ready. |
| `real-model/11-inquiry-ready-*.png` | Inquiry with the Local model, ready to run. |
| `real-model/20-main-inquiry-refuses-local-*.png` | The same setup on `main`: Inquiry is read-only ("No eligible model"). |

**Validate Local LLM** sent the 16,000-token Answer limit and got a whole answer (251 tokens, `stop`).
With no Answer limit set, the automatic check asked for 64 tokens and the model was cut off mid-thought.

### Inquiry on The Valley of Fear (15 scenes, ~94,000 tokens)

The book is far larger than the model's 16,768-token input budget, so Inquiry splits it into passes.
Every request asked for 16,000 tokens, and every answer ended on its own (`finish_reason: stop`), after
2,000 to 3,400 tokens of thinking.

The real model found two bugs the stand-in could not, both fixed in this branch:

1. **A pass over the budget.** Run 1 stopped at pass 3: "Input token estimate 17220 exceeds safe
   threshold (16768)". The splitter counted the book text more loosely than the check that guards each
   request. It now measures every pass the way that check does, including the instructions around it.
2. **A summary over the budget.** Run 2 finished all 12 passes (85 to 135 seconds each, one past the old
   2-minute limit), then stopped at the summary: "Input token estimate 16811 exceeds safe threshold
   (16768)". Twelve pass results did not fit in one request. Inquiry now combines results in groups
   that fit, then summarizes the groups.

**Run 3** (with both fixes) sent all 12 book passes (74 to 140 seconds each; pass 11 took 140 s, past
the old 2-minute limit), every one under the budget and every answer whole. The 12 results were too
long for one summary, so Inquiry combined them in two groups (126 s and 120 s, both whole), then sent
the summary. That summary ran 12.6 minutes: the model thought for all 16,000 tokens and never wrote
an answer (`finish_reason: length`, 52,813 characters of thinking, 0 of answer). Radial Timeline
waited for it, as it should.

The log called this "output that did not satisfy the required JSON structure", which points the
author at the wrong thing. Now a Local answer stopped at the limit says: "The model ran out of room
before it finished its answer (limit: 16000 tokens). In Settings → AI → Local LLM Configuration,
raise Answer limit. An answer can use at most half of Context window, so you may need to raise that
too, but never past the server's own context size." Inquiry shows "The answer was cut off."

Inquiry sends temperature 0.2. Qwen3's makers advise against near-greedy decoding in thinking mode,
since it can loop. That may be why a 4B model thought without end. Not changed here.

**Run 4** (the reviewed build) finished. Thirteen book passes ran 83 to 139 seconds each, every
answer whole (`stop`) with 16,000 tokens asked. One combine pass took 177 s (68,548 prompt characters).
The summary took 95 s. All 15 requests ended on their own. Result: B4, depth 68, flow 72 (Inquiry Log
Set2, Dec 6, 4:57 PM).

| File | What it shows |
|---|---|
| `real-model/12-inquiry-run4-finished-*.png` | Run 4 finished on *The Valley of Fear* with Qwen3-4B. |

### Scene analysis, before and after

One scene (*15 Epilogue*), **Scene pulse analysis** with **Process open scenes**:

| Build | Token limit sent | Time | How it ended | Result |
|---|---|---|---|---|
| This branch | 16,000 | 88 s | `stop`, whole answer | "1 / 1 scenes updated"; pulse written to the scene |
| `main` | 944 | 35 s | `length`, cut off after 944 tokens | "Processing failed … did not satisfy the required JSON structure" |

| File | What it shows |
|---|---|
| `real-model/30-scene-analysis-done-*.png` | This branch: the Epilogue analysed, grade B. |
| `real-model/31-main-scene-analysis-cut-off-*.png` | `main`: the same scene fails, the answer cut off. |

### A deliberate long wait

The same scene with llama-server slowed down (only 16 of the model's layers on the GPU). The vault
copy's **Time limit per answer** was 20 minutes.

| Server | Time | How it ended | Result |
|---|---|---|---|
| Partly on the GPU | 391 s (6.5 min) | `stop`, 1,357 tokens of answer after 2,526 of thinking | "1 / 1 scenes updated", grade B |
| CPU, one thread | 1,200 s | Radial Timeline stopped at the 20-minute limit; the server was still reading the prompt | "Processing failed" |
| Partly on the GPU, limit set to 1 minute | 60 s | stopped at the limit | the new timeout message |

The 20-minute run used a build from before the timeout fix, and its message blamed the network:
"Provider unavailable or network blocked. Check connectivity and provider status." Now a Local
timeout says: "The Local model did not answer within Time limit per answer. A large or reasoning
model can take many minutes. Raise Time limit per answer in Settings → AI → Local LLM
Configuration, or try a smaller model."

| File | What it shows |
|---|---|
| `real-model/33-scene-analysis-slow-server-done-*.png` | The 6.5-minute answer: Epilogue updated, grade B. |
| `real-model/32-scene-analysis-time-limit-reached-dark.png` | The 20-minute limit reached, with the old message. |
| `real-model/34-scene-analysis-time-limit-message-dark.png` | The new message, after a 1-minute limit. |

## Every feature open to a Local model

Eric, 2026-12-06: a Local model may try every feature. The plugin build with this change was
installed in the same Obsidian Test copy, and the stored capability declarations were cleared.

| File | What it shows |
|---|---|
| `real-model/13-settings-open-doors-*.png` | **Model capabilities**: no toggles. The text says every AI feature runs on a Local model and a small one may fail at the larger ones. |
| `real-model/14-settings-preview-pills-dark.png` | Qwen3-4B validated as Tier 2: Summary, Pulses, Gossamer (may struggle). |
| `real-model/15-inquiry-ready-no-declarations-*.png` | Inquiry with nothing declared: "Ready — can run". |

The tier pills now only guess how well a feature will go.

## Eric's three follow-ups (fixed)

Eric, 2026-12-06: "Yes, fix all three." Same Obsidian Test copy, same Qwen3-4B server.

| File | What it shows |
|---|---|
| `real-model/40-settings-inquiry-pill-*.png` | 1. Qwen3-4B validated as Tier 2. The preview now lists every feature: Summary · Pulses · Gossamer (may struggle) · Inquiry (unlikely to work). Before, Inquiry was missing. |
| `real-model/41-inquiry-eta-first-pass-dark.png` | 2. A Local Inquiry starts with "Rough ETA 11-17 minutes. Pass 1 of 14." A 25-second cloud time was saved from another model and is no longer used. Before, the estimate used the last run's time on any model. |
| `real-model/42-inquiry-eta-after-pass-1-*.png` | 2. After pass 1 (about 2 minutes), the note updates to "Rough ETA 23-35 minutes. Pass 2 of 14." Before, the note kept its first estimate. |

3. When no book text fits beside Inquiry's instructions, Settings now says so instead of a pass
count: the Local preview's Inquiry pill reads "Inquiry (no room for book text)", the cloud cost
table reads "Won't run", and the capacity panel reads "Execution: no room for book text beside the
instructions".

| File | What it shows |
|---|---|
| `real-model/43-settings-no-room-pill-*.png` | 3. Context window 4,096, Answer limit 16,000: the preview reads "Inquiry (no room for book text)", and the status line ends the same way. At 2,048 tokens the preview never stayed on Connected long enough to draw its pills. The capacity panel line is in the page but hidden for a Local model. |

The **Context · 33k tokens** pill beside it shows the window the server reports (32,768), not the
4,096 set in **Context window**. 8.6.4 shows it the same way; not changed here.

### After the release review

A fresh review of everything since 8.6.4 found two places that still disagreed. Both are fixed
and seen in Obsidian Test with qwen3-4b on llama-server.

| File | What it shows |
|---|---|
| `real-model/44-inquiry-no-room-panel.png` | Context window 4,096, Answer limit 16,000. The Inquiry **AI Engine** panel reads **Exceeds limits** and gives the reason: no book text fits, raise **Context window** or lower **Answer limit**. Before the fix it read "Estimated execution: N passes", which can never run. |
| `real-model/45-settings-status-after-context-raised.png` | The same vault after typing 32,768 in **Context window**. The **Capability** line drops "(no room for book text)" at once, with Settings still open. Before the fix it kept the old label until Settings was reopened. |

Also checked there: with Local LLM turned off, Inquiry says "Configure and enable Local LLM in AI
settings before using Inquiry." Before the fix it said to add an API key.

## Found along the way (not changed here)

With Settings open on a finished book (the Sherlock demo), Settings redraws itself about once a
second. `ProgressSection.ts` saves the settings every time it draws the completion card
(`saveExpandedState(true)`). The save changes `data.json`, and Obsidian redraws the open Settings
page when `data.json` changes. Each redraw also starts a new Local server check: four model-list
requests a second while Settings stays open. A Local check started from **Validate Local LLM** in that
state never shows its result, because the panel that started it is redrawn. This is on `main` too.

Measured again during the follow-ups: with Settings open on the AI tab, the llama.cpp server log
recorded about 1,184 short generations in 47 minutes, one every 5 to 8 seconds. Each Local check
ends by redrawing the routing panel (`onSettled` in `AiSection.ts`). What starts the next check
was not traced.
