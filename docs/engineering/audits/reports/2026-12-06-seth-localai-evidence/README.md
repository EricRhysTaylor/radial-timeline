# Seth's Local LLM follow-ups (issue #78): what was checked in Obsidian Test

Checked 2026-12-06 in Obsidian Test (profile `seth-localai`) on a copy of the Sherlock demo vault:
`Demo Vaults/Testing Vaults/2026-12-06 Seth LocalAI/Sherlock`. Never in Eric's Obsidian.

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

## Found along the way (not changed here)

With Settings open on a finished book (the Sherlock demo), Settings redraws itself about once a
second. `ProgressSection.ts` saves the settings every time it draws the completion card
(`saveExpandedState(true)`). The save changes `data.json`, and Obsidian redraws the open Settings
page when `data.json` changes. Each redraw also starts a new Local server check: four model-list
requests a second while Settings stays open. A Local check started from **Validate Local LLM** in that
state never shows its result, because the panel that started it is redrawn. This is on `main` too.
