The AI tab controls provider setup, model selection, prompt framing, cost awareness, and the defaults used by Inquiry, Pulse, Gossamer, and Summary scene refresh.

<p align="center"><img src="images/settings-ai.png" alt="Settings → AI tab" width="600"></p>
<p align="center"><sub>Settings → AI</sub></p>

The tab opens with the **AI** title bar. On the right it names the active book. On the left a tag says **On** (green) or **Off**. When AI is on but the provider can't run, the tag names the problem instead: **No key**, **Key rejected**, **No connection** or **No server**.

## Enable AI features

*   **Enable AI features**: Turn it on to use Inquiry, Pulse, Gossamer and Summary scene refresh. Turning it off stops queued requests and closes active AI connections. Saved Inquiry briefings, Pulse notes and Gossamer scores stay available to read. While it is on, the switch reads **AI features enabled**.

On a new install, turn this on, then add a cloud provider's API key or set up a local AI server. Existing vaults keep the setting you chose.

While AI is off, the tab shows only this switch in a standby card.

## Engine

The **Engine** section sets the provider and model for all books.

*   While a cloud provider has no valid API key, **Engine** shows only **Provider** and the API key setup card. Once a key is accepted, the model card and **Model** appear.
*   The card at the top names the model for Inquiry, with its provider and model ID. Its tags show the last run's cost and whether the provider can reuse your book between runs.
*   **Provider**: Choose **Anthropic**, **OpenAI**, **Google**, or **Local LLM**. The text under it says where your manuscript text goes.
*   **Model**: Choose **Auto** for a model suited to each task, or pin a specific model. Your choice takes priority. An unavailable pin stops the request. A retired model with a known replacement moves to its successor in the same price tier.
*   The provider's key status and buttons follow. See [API Keys](#api-keys).

### How Auto chooses a model

Auto stays with your provider. Pulse scene feedback, Inquiry and Gossamer scores request High reasoning. Summary refresh, its optional Synopsis, AI runtime estimates and Date audit use a lower-cost model.

| Provider | Pulse, Inquiry and Gossamer | Summaries, runtime and dates | Cloud manuscript import |
| --- | --- | --- | --- |
| Anthropic | Claude Opus 5.6 | Claude Haiku 5.5 | Claude Haiku 5.5 |
| OpenAI | GPT-6.2 Sol | GPT-6 Luna | GPT-6.2 Sol |
| Google | Gemini 4 Carbon for Pulse and Gossamer, Gemini 4 Hydrogen for Inquiry | Gemini 4 Hydrogen | Gemini 4 Hydrogen |

With Anthropic Auto, manuscript import uses Haiku 5.5 with reasoning off for scene breaks, the book survey, scene notes and character or place profiles. Choosing a specific model in AI settings overrides Auto.

Fable and Astra require an explicit choice. Local AI stays local. Runtime starts with local calculations.

**Pulse passage links** have a separate picker. Text search is the default. For AI links, the picker recommends Luna first, then Haiku, then Hydrogen, depending on available keys. It keeps your selection, including a choice to use the Pulse model.

### Before you start a run

The run window shows the model and estimated cost (≈) in US dollars. When a specific reasoning level such as High or Medium applies, it appears alongside the model. Hover over the model for the provider and model ID or the price for details. **Auto** names the model chosen for this task. A local model has no API charge.

Changing the scene selection, Summary length or linking method updates the estimate. When you add AI passage links to a Pulse, you see both requests and their total. Inquiry asks before sending a new question. Opening a saved answer costs nothing. Guided and Omnibus runs show the plan for the group.

Prices are estimates. Scene batches use the selected text size and an allowance for each answer. Answer length, caching and retries can change the charge. An unavailable estimate means the input size or price is missing.

## What gets sent to the AI

This section shows, for the active book, how much Inquiry and Gossamer send to the AI. Its title line names the book and its scene count.

*   **How passes work…** opens a short explanation of single-pass and multi-pass runs.
*   Each card gives the total sent and how many passes the run takes. Below the total, each line names one part of the request, such as your scenes or the instructions, with its size.
*   The cards fill in while Inquiry is open, because Inquiry measures the book. If Inquiry is closed, click **Open Inquiry**.
*   If an Inquiry source rule points to a missing summary, the **Inquiry** card names the note and offers **Inquiry sources →** and **Refresh summaries…** while **Gossamer** keeps showing its full-scene count.
*   With **Local LLM**, the cards show how much of the book is sent against the local model's context window. The cloud **Cost estimate** table is hidden.
*   **Cost estimate**: Click it to open the price table for your current book. Closed, its line shows your model's price for a fresh run and, when a cache is active, for a cached one. Settings remembers whether you left it open.

The section is hidden while the cloud provider has no key.

## Editorial role & feature defaults

*   **Refresh summaries…** opens Summary scene refresh once the provider has a usable key or local server.
*   The defaults sit in two folded sections: **Editorial role & Pulse** and **Scene summaries & Synopsis**. Closed, each line shows the current choices. Click a line to open it; Settings remembers whether you left it open.
*   **Editorial role template**: Choose how the AI reads your book in Inquiry and Pulse. Click **Edit…** to change or add templates. Gossamer scores and Summary scene refresh ignore the role template, so summaries stay factual.
*   **Pulse context**: Include the saved previous and next scene notes in pinned Pulse details.
*   **Target summary length**: The word count Summary scene refresh opens with. You can change it per run.
*   **Treat summary as weak if under**: Scenes with a shorter summary are picked for Summary scene refresh.
*   **Also update Synopsis**: Summary scene refresh also writes `Synopsis`, up to **Synopsis max words**.
*   **Synopsis max words**: The longest Synopsis the AI writes. The scene hover shows up to 20 more words when there is room. The property check flags only a Synopsis longer than that.

Provider citations are off for every provider. Each Inquiry finding still lists a quote from its scene in the **Sources** block.

> [!NOTE]
> AI diagnostics logging lives on the Advanced tab as **Enable AI content logs**. See [Settings → Advanced](Settings-Advanced).

## Prompt Caching And Re-runs

*   **Caching.** Inquiry and Gossamer can reuse matching manuscript material through the selected provider's prompt cache. Anthropic and OpenAI requests include the material, and the provider identifies matching input for reuse. Gemini can store the material in a temporary cache that later requests reference, including after a plugin reload while the cache remains valid. Cache availability and pricing depend on the provider, model, and time between requests.
*   **Gemini 4 from January 12, 2027.** From that date Google charges 25% more for input it saves for reuse on Gemini 4 Carbon and Gemini 4 Hydrogen. Radial Timeline then asks Google not to save it, so a Gemini 4 run costs the plain input price, as it does today. The model's preview shows **Reuse · No provider cache** from that date. This needs Radial Timeline 8.10.1 or later.
*   **Re-runs ask again.** Running Summary scene refresh, Pulse, or a Gossamer score again, even within two minutes, sends a new request instead of returning the previous answer. The Gossamer confirmation notes when that signal was already scored on the same unchanged manuscript in this session, so you can cancel an accidental repeat.

## API Keys

Store each cloud provider’s key in **Obsidian secret storage** on this device. Under **Engine**, the selected provider shows its key status first and a masked API key input when no valid key is saved.

*   Radial Timeline validates saved keys with the provider and shows their status.
*   **Replace key...** updates the saved key. **Copy key name** copies its secret-storage name and opens **Obsidian secret name** if you want to use a different secret name. When a custom secret name has no key stored under it, **Obsidian secret name** stays open so you can check the name.
*   Secure key saving requires an Obsidian build with secret storage.

## AI Processing

Running an AI feature sends its selected manuscript material and instructions to your configured cloud provider or Local LLM server. Inquiry's [material modes](Inquiry#corpus-material-modes) determine which notes contribute prose or summaries.

Cloud providers process submitted content under their own retention, caching, and model-training policies. Every Gemini request opts out of Google's request storage (`store: false`), which is on by default for new paid Google projects. See [Anthropic's data retention policy](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data), [OpenAI's data controls](https://developers.openai.com/api/docs/guides/your-data), and [Gemini's terms](https://ai.google.dev/gemini-api/terms).

---

## Local LLM

Choose **Provider → Local LLM** to use Ollama, LM Studio, or another OpenAI-compatible server. Select a model and run **Validate Local LLM** to check its readiness for the features you use.

A server on the same machine keeps manuscript text on-device and uses your own hardware. If you configure a network server, manuscript text is sent to that endpoint.

### Setup

**Setup** sits under **Provider** and **Model** in the **Engine** section.

*   **Auto**: Radial Timeline finds a local server running on this computer.
*   **Custom**: you set the server and its address yourself. Choose it when Auto can't find your server. The **Local LLM Configuration** card then appears.

### Local LLM Configuration

This card shows when **Setup** is **Custom**.

*   **Local server**: Select the runtime behind the Local LLM path — **Ollama**, **LM Studio**, or a generic **OpenAI-Compatible** server.
*   **Base URL**: Endpoint for the selected server. Defaults differ per runtime — see the setup blocks below.
*   **Allow unencrypted connections**: Appears when the **Base URL** is a plain `http://` address that isn't this computer, such as Ollama on another machine on your network. Radial Timeline sends plain http only to this computer (`localhost`, `127.0.0.1`, `::1`) unless you turn this on. With it on, your prompts and manuscript text travel unencrypted, so turn it on only for a network you trust, or give the server an `https://` address instead.
*   **Manual model ID (fallback)**: Type the model's name when it isn't in the **Model** list.

### Local LLM Status And Validation

This card is the health check for local AI.

*   **Status** and **Local server**: whether Radial Timeline reached a server, and which one.
*   **Capability**: a guess at how each feature will go on the selected model, such as **Gossamer (may struggle)** or **Inquiry (unlikely to work)**.
*   **Validate Local LLM**: runs the checks again. Click it after you start or change your server.

Every AI feature runs on a Local model. Scene pulse analysis, Gossamer and Inquiry all try, whatever the model. A small model may fail at the larger ones. When it does, the run stops and says why, for example that the answer was not the JSON the feature needs.

<a name="local-llm-advanced"></a>
### Advanced

Local servers don't report their limits. The **Advanced** card holds the numbers you set to match your server. It sits under **Local LLM Status / Validation**.

The card is folded until you need it. Folded, it shows the numbers in use, such as `32,000 context · 4,000 answer · 10 min`. Click it to open it. It opens by itself when a check fails.

<p align="center"><img src="images/settings-ai-local-advanced.png" alt="The open Advanced card in the dark theme: Context window (tokens) empty for 32,000, Answer limit (tokens) empty for 4,000, Time limit per answer (minutes) set to 10, Structured JSON mode set to Response format, and API key (optional) with no key saved" width="600"></p>
<p align="center"><sub>The Advanced card, open</sub></p>

*   **Context window (tokens)**: How many tokens your server holds for the selected model. Local servers don't report this reliably, so Radial Timeline plans for 32,000 until you set it; each model keeps its own value. Match your server's setting. Ollama uses a small window unless you raise `OLLAMA_CONTEXT_LENGTH` or the model's `num_ctx`, and a number above what the server actually uses gets prompts cut off without warning. A larger window lets Gossamer and Inquiry send a manuscript in one pass instead of several.
*   **Answer limit (tokens)**: The most tokens the model may write in one answer. Leave it empty for 4,000. Reasoning models count their thinking toward this limit, so raise it if answers stop partway. An answer can use at most half of **Context window**. Radial Timeline keeps some of the window free, because your server may count more tokens than the estimate.
*   **Time limit per answer (minutes)**: How long Radial Timeline waits for one answer. It starts at 10. Type a whole number from 1 to 60. A large reasoning model can take several minutes, so raise it if a run stops and the message names **Time limit per answer**.
*   **Structured JSON mode**: Choose server-enforced **Response format** or **Prompt only**. **Response format** is the safest choice, and it can be several times slower. Radial Timeline checks every answer in both modes.
*   **API key (optional)**: For a Local server that asks for a key, such as LocalAI or a server behind an authenticating proxy. Paste the key and press Enter. It is saved in Obsidian's secret storage, never in the plugin's settings file, and sent as `Authorization: Bearer <key>` with every request to this server. **Remove key** deletes it. Leave it empty for a server without a key.
*   **Local token report**. Choose **Preview report** to compare the estimated input with the last local run. A positive input difference means the server counted more tokens. Each retry has its own entry and may include a changed prompt. A missing count appears as `null`. If the plugin stopped the request before sending, there is no server count.

    The last local AI request and the last search request have separate reports. Use **View search** to switch when both exist. Search stops reading once it has an answer, so the server counts are usually unavailable. Each report stays in memory until replaced, cleared or the plugin unloads. It contains counts, limits, model family, backend and outcomes. It excludes prompts, replies, book names, file paths, server addresses and keys. Review it before copying. Sharing it is optional. No report is sent automatically.

<a name="recommended-models"></a>
### Recommended models

**Recommended models** lists models that fit your computer. Download one with Ollama or LM Studio, then choose it in **Engine → Model**. The card sits under **Advanced**.

<p align="center"><img src="images/settings-ai-recommended-models.png" alt="The Recommended models card in the dark theme, set to 64 GB: the Developer country chips China 8, France 1, United States 8 and Not recorded, each with a small flag and a check, and cards for Gemma 4 31B, Qwen3.8 27B and Muse Glimmer 1.5 30B, each with Copy buttons for Ollama and LM Studio search" width="600"></p>
<p align="center"><sub>Recommended models for a computer with 64 GB of memory</sub></p>

*   **Your computer's memory**: On a Mac with Apple silicon, Radial Timeline reads it for you. On another computer, choose your graphics card's memory. Choose 32, 64, 128, 256 or 512 GB to see the picks for that size.
*   **The picks**: three models for each memory size. Each card says what the model is good at, about how much memory it needs, its context size, who made it and its license.
*   **Last tested**: a model Radial Timeline has run shows the month it was last tested. The others read **Untested by Radial Timeline**.
*   **Copy**: each card has an **Ollama** line, such as `ollama pull gemma4:31b`, and an **LM Studio search** line. Click **Copy** beside one, then paste it into Ollama or LM Studio.
*   **Model page** and **ModelScope**: links to the model's own pages.

<a name="developer-country"></a>
#### Developer country

The **Developer country** chips show models by the country of their developer, and of any model they are built on. Each chip shows a small flag, the country's name and how many models it has. Point at a chip to read the count in words, such as **China, 8 models**. **Not recorded** holds the models with no country on record.

*   A chip with a check is on. Click it to hide that country's models. The chip turns grey. Click it again to show them.
*   **Select all** and **Select none** change every chip at once.
*   The line under **Developer country** reads **All countries**, or how many are shown, such as **3 of 4 countries**.

When your choice hides the top pick for your memory size, a note says so, and the list shows the next models that fit.

### Setting Up Ollama

1. Install and run [Ollama](https://ollama.com) on the same machine as Obsidian (or a machine reachable from it).
2. Pull a model with Ollama's own tooling. With **Setup** on **Auto**, Radial Timeline finds Ollama on this computer.
3. If Ollama runs elsewhere on your network, set **Setup** to **Custom** and select **Ollama** as the local server. **Base URL** defaults to `http://localhost:11434/v1`. Change the host, then turn on **Allow unencrypted connections** (or use an `https://` address).
4. Check that your pulled model is in the **Model** list, then click **Validate Local LLM**.

### Setting Up LM Studio

1. Install [LM Studio](https://lmstudio.ai) and download a model inside it.
2. Start LM Studio's local server (its own UI has a server toggle), then select **LM Studio** as the local server in Radial Timeline.
3. **Base URL** defaults to `http://localhost:1234/v1`.
4. Check that the loaded model is in the **Model** list, then click **Validate Local LLM**.

### Local LLM Troubleshooting

**Validate Local LLM** runs a sequence of checks — each can fail independently, and the message tells you which one to fix first.

| Check | What it means | How to fix |
| :--- | :--- | :--- |
| Server unreachable | Radial Timeline could not reach the **Base URL** at all. | Confirm the runtime is running, the port matches (Ollama `11434`, LM Studio `1234`), and no firewall/VPN is blocking localhost traffic. |
| Model not loaded | The server responded, but the model you selected isn't among the models it reports. | In Ollama, pull the model; in LM Studio, load it in the app. Then click **Validate Local LLM** again. |
| No structured-output support | The server returned text, but Radial Timeline could not get clean structured JSON out of it — required for Pulse, Gossamer, and Inquiry to parse results. | Try a different, more capable model. Some small or heavily quantized models cannot reliably follow structured-output instructions. |
| Context too small | The model's context window or output limit is too small for the prompt Radial Timeline needs to send (this shows up as a low capability tier, or as a timeout on basic/structured completion checks). | Choose a model with a larger context window, or reserve Local LLM for lighter tasks (Summary, single-scene work) and use a hosted provider for larger corpus features. |

### Pulse Model Requirements

Pulse sends three scenes together and requires structured JSON results. Choose a model that can handle the full prompt and return complete results, then check its capability and feature-support readout with **Validate Local LLM**.

### Onboarding And Local Model Hardware

[Import a manuscript](Onboard-Existing-Manuscript) reads your book without AI, so you need no model or special hardware. You can choose to use AI in two places. One is [AI assistance](Manuscript-Review#ai-assistance) in Manuscript Review. The other is [Advanced folder review](Onboard-Existing-Manuscript#advanced-folder-review), which starts on **Structure only — no AI**.

The verified hardware setup is a **Mac Studio M4 Max with 64GB unified memory** running **Qwen3-Next-80B-A3B-Instruct (4-bit)**. Earlier testing also used **Qwen3-30B-A3B-2507 (4-bit)**, with weaker results. Treat these as tested setups and validate your chosen model before importing a manuscript. For models that fit your own computer, see [Recommended models](#recommended-models).

### Choosing a Provider

*   **Local LLM** uses your own server and hardware. Validate the model for each workflow.
*   **Anthropic**, **OpenAI**, and **Google** use your provider account and API billing. Review the cost estimate before a run.
