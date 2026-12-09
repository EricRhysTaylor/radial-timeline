# Recommended models: checked in Obsidian Test

Checked on 6 December 2026 in Obsidian Test, never in Eric's Obsidian. The vault was a copy of the Sherlock demo vault, `Demo Vaults/Testing Vaults/2026-12-06 Local model list/`. The build was this change, built with `env CI=true node esbuild.config.mjs production`.

The Mac has 16 GB of memory. A stand-in server answered Radial Timeline's model list request with three installed models: `mlx-community/Qwen3-Next-80B-A3B-Instruct-4bit`, `mlx-community/gemma-4-31b-it-4bit` and `mlx-community/Llama-3.2-3B-Instruct-4bit`. It answered no prompts.

| Picture | What it shows |
|---|---|
| 01-panel-16gb-mac-dark.png | The panel on a 16 GB Mac. The memory menu shows 32 GB, with the note that this computer has less. Three picks for 32 GB, each with its badge, strengths, memory, context, developer and country, licence, Editorialist fit, `ollama pull` line, LM Studio search line and links. |
| 02-panel-64gb-installed-dark.png | 64 GB chosen. Gemma 4 31B carries **Installed**, matched from the MLX folder name. |
| 03-panel-64gb-china-hidden-dark.png | China unchecked. The summary reads "3 of 4 shown", and the picks fill from the remaining countries and the 32 GB list. |
| 04-pills-china-hidden-dark.png | The installed Qwen3-Next pill with a dashed border and "Outside your Developer country filter". It stays selectable and stays the active model. |
| 05-panel-512gb-first-pick-hidden-dark.png | 512 GB with China hidden: "Your Developer country filter hides the first pick for this size." |
| 06-panel-64gb-china-hidden-light.png, 07-pills-china-hidden-light.png | The same in the light theme. |
| 08-panel-narrow-window-light.png | The panel in a 720-pixel-wide window. Rows and checkboxes wrap; nothing is cut off. |

Also seen, without a picture:

- Before any check ran, the pills took their tier from the list. Gemma 4 31B and Qwen3-Next were tier 4, and Qwen3-Next's label said "Tested by Radial Timeline: Mac Studio M4 Max, 64 GB, MLX 4-bit: manuscript import, 2026-07." Llama 3.2 3B, which is not in the list, kept the guess from its name (tier 1).
- The stand-in refuses prompts, so the active model's check failed. Its pill then dropped to tier 1. A failed check outranks the list, as intended.
- **Copy** on the LM Studio line put `thinkingmachines/Inkling-2-Small` on the clipboard.
- Unchecking China saved `hiddenDeveloperCountries: ["CN"]` in the plugin's settings.
- The first build showed the model cards with no border or gap: a class with no styles. Fixed before these pictures.

## Changed after the pictures

The fresh review came after the pictures. Its fixes change two lines of text, and tests cover them:

- **Developer country** now reads "Show models by the country of their developer, and of any model they are built on." The pictures show the older sentence, which ended "Models you already installed keep running."
- The last line now reads "A local model runs on your computer." The pictures add "Your manuscript stays on this computer."

## Blind spots

These are not counted as tested.

- **A real Ollama or LM Studio.** Neither is installed on this Mac. The installed models came from a stand-in server, so a real Ollama name (`gemma4:31b`) was matched by tests only.
- **The list download.** Model data fetching was off in the test vault, so the panel showed the bundled list. Downloading `scripts/models/local-models.json` from GitHub and caching it is covered by tests only.
- **A Mac with 32 GB or more.** This Mac has 16 GB. Larger sizes were picked from the menu, not read from the computer.
- **Windows and Intel Macs**, where the panel cannot read the memory and asks for it: tests only.
- **The model names, sizes and Ollama tags in the list** come from each model's own page (see `docs/engineering/plans/local-model-curation-plan.md` §7). Only Qwen3-Next 80B was run by us. Every other pick says **Not yet tested by us** (since 2026-12-08, **Untested by Radial Timeline**).
