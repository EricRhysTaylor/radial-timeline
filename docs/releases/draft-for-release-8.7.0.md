This release opens every AI feature to a model that runs on your own computer, through Ollama, LM Studio, LocalAI or llama.cpp. Your scenes stay on your computer, and there is no API cost. A slow reasoning model now gets the time and the room it needs to answer. Narrative mode can also color each scene by its Pulse grade.

Thank you to Seth, who asked for these Local LLM features. His request also brought support for more models through two new settings, **Time limit per answer** and **Answer limit**.

## What's new

- **Local LLM:** we chose to open every AI feature to a Local model, Inquiry included, with guidance and warnings. The preview in Settings → AI shows how well your model will likely handle each feature. A small model may fail at the larger features. When it does, the run stops and says why, and what to try. Before, Inquiry refused every Local model, and Pulse and Gossamer ran only after you turned on **Model capabilities**.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/2bc90ed5/wiki/images/release-8-7-local-every-feature.webp" alt="The Settings → AI preview for the Local model qwen3-4b, dark theme: OpenAI-Compatible at http://127.0.0.1:8091/v1, Connected &amp; validated, all checks passed, with the pills Structured (Tier 2), Summary, Pulses, Gossamer (may struggle), Inquiry (unlikely to work), Context 33k tokens and On-device no API cost" width="767"></p>

- **Time limit per answer:** choose how long Radial Timeline waits for a Local answer, from 1 to 60 minutes. It starts at 10. Before, an answer that took more than 2 minutes always failed, and the message blamed the network. A shorter wait you saved before is raised to 10 minutes once. Find it in Settings → AI → Local LLM Configuration, with **Setup** set to **Custom**.

- **Answer limit:** set how many tokens each Local model may write, next to **Context window**. A reasoning model served by llama.cpp, for example through LocalAI, counts its thinking toward this limit. Before, it could stop mid-thought and give no answer. If an answer is cut off now, the message says so and names the setting to raise.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/2bc90ed5/wiki/images/release-8-7-local-limits.webp" alt="Settings → AI → Local LLM Configuration, dark theme: Time limit per answer set to 10 minutes, the Model capabilities text saying every AI feature runs on a Local model and a small one may fail at the larger ones, Context window 32768 and Answer limit 16000" width="764"></p>

- **Inquiry on a Local model:** Inquiry now splits your book so each pass fits the model, then combines the results in steps. A 4-billion-parameter model with a 32,768-token Context window answered a full Inquiry on *The Valley of Fear*.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/2bc90ed5/wiki/images/release-8-7-inquiry-local-finished.webp" alt="Inquiry on The Valley of Fear, Book B4, dark theme, after a run on the Local model Qwen3-4B: the finding that the text implies a deep knowledge of the Scowrers' criminal network not anchored to any prior scene, scored Depth 68 and Flow 72, with the result ring lit green" width="715"></p>

- **Inquiry time estimate:** Inquiry now estimates a run from your last run on the same model, and updates the estimate as each pass finishes. Before, a slow Local model could show a cloud model's 30 seconds.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/2bc90ed5/wiki/images/release-8-7-inquiry-time-estimate.webp" alt="Inquiry running on The Valley of Fear with the Local model qwen3-4b, dark theme: the note reads Running now (Full Scene evidence), Rough ETA 23-35 minutes, Pass 2 of 14, above the question Where does later material rely on setups that are weak, absent, or too subtle?" width="650"></p>

- **Heatmap:** click **Heatmap** beside **Runtime** in Narrative mode to color each scene by its Pulse grade: A green, B amber, C crimson. A scene with no grade turns gray, and beat notes stay white. Click it again for your status and subplot colors. The grade number on each scene now uses the same muted colors, so the number and its scene match.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/74eb05bc/wiki/images/release-8-7-pulse-heatmap-on.webp" alt="Narrative mode with Heatmap on, Pride and Prejudice demo, dark theme: scene wedges in sage green, amber and crimson by Pulse grade, scenes with no grade in gray, and each scene number in the same color as its wedge" width="500"></p>

## Fixes

- **Local time-outs:** when a Local answer runs past its time limit, the message now names **Time limit per answer**. Before, it said the provider was unavailable or the network was blocked.
- **No room for book text:** when your **Context window** leaves no room for book text beside Inquiry's instructions, the preview in Settings → AI now shows **Inquiry (no room for book text)**. The Inquiry **AI Engine** panel now says what to change. Before, both showed a number of passes.
