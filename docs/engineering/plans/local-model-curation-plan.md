# Local model curation and guidance — plan

Status: **approved 2026-12-06** (decisions at the end). Nothing is built yet. PR #103 has merged, so the plugin work can start.

## The problem

Today an author who picks **Local LLM** gets no help choosing a model.

- The wiki names one tested setup: a Mac Studio with 64 GB running Qwen3-Next-80B-A3B (4-bit).
- **Load Models** lists what the author already installed. Each pill gets a tier guessed from the size in its name ("30b" means Tier 4). Mixture-of-experts names fool it: a 30B model with 3B active parameters is rated like a 30B dense model.
- Editorialist calls no model at all. Its README says "smaller local models may not" follow its format, and stops there.
- Nobody tells the author which model fits their computer's memory.
- Nothing records who made a model or where. Some authors and publishers have rules about this. Some authors work in China, where the Chinese-made models are often the easiest to download.
- The weekly **Models** scan (`Command Center/Routines/modules/weekly-models.md`) watches only Anthropic, OpenAI and Google.

## Builds on PR #103 (merged 2026-12-06)

[PR #103](https://github.com/EricRhysTaylor/radial-timeline/pull/103) changes what the list is for:

- Every feature runs on any Local model. The **Model capabilities** toggles are gone.
- The tier pills only guess: **Likely to work**, **May struggle**, **Unlikely to work**.
- Each model has its own **Context window** and **Answer limit**, and there is a **Time limit per answer**.

So the list never blocks a feature. It does three things:

1. **Better guesses.** A recognised model's pills come from the list, not from the size in its name.
2. **Settings filled in.** Choosing a listed model offers its **Context window**, **Answer limit** and sampling (for example Qwen's advice against temperature 0.2 when thinking, a blind spot PR #103 lists). The author can still change them.
3. **Advice before download.** The **Recommended models** panel below.

In the schema below, `features` holds those guesses (`likely` | `may-struggle` | `unlikely`), not yes/no.

## The proposal in one paragraph

Keep one curated list of local models, `scripts/models/local-models.json`, shaped like `pricing.json`: bundled into the plugin at build time and refreshed from `main` (`aiClient.ts` already does this for prices). Each entry says what memory it needs, which features it handles, who made it and in which country, and whether we tested it ourselves. Settings → AI → Local LLM gains a **Recommended models** panel that reads the computer's memory and shows two or three picks. A **Developer country** filter lets an author hide or show models by origin; it starts with everything shown. One wiki page, **Choosing a local model**, serves both plugins. The weekly Models scan gains a local section that proposes list changes for Eric to approve.

## 1. The curated list: `scripts/models/local-models.json`

One file, the single source of truth for local recommendations. Schema-stamped (`schema: "rt-local-models/1"`).

```jsonc
{
  "schema": "rt-local-models/1",
  "updated": "2026-12-06",
  "models": [
    {
      "id": "qwen3-next-80b-a3b-instruct",       // our stable key
      "name": "Qwen3-Next 80B A3B Instruct",      // shown to the author
      "family": "qwen",
      "developer": "Alibaba Cloud (Qwen team)",
      "developerCountry": "CN",                    // ISO 3166-1 alpha-2, HQ of the developer
      "baseModel": null,                           // for fine-tunes: id of the base weights
      "baseCountry": "CN",                         // origin of the base weights (= developerCountry if not a fine-tune)
      "license": "Apache-2.0",
      "params": { "totalB": 80, "activeB": 3 },
      "contextNative": 262144,
      "memoryGB": { "q4": 48, "q8": 88 },          // weights + 32k KV cache, rounded up
      "minTierGB": 64,                             // smallest tier we recommend it for
      "match": ["qwen3-next-80b", "qwen3-next:80b"], // substrings matched against installed model ids
      "get": {
        "ollama": "qwen3-next:80b",
        "lmStudio": "qwen/qwen3-next-80b",
        "huggingFace": "Qwen/Qwen3-Next-80B-A3B-Instruct",
        "modelScope": "Qwen/Qwen3-Next-80B-A3B-Instruct"
      },
      "features": { "summary": "likely", "pulses": "likely", "gossamer": "likely", "inquiry": "likely" },
      "defaults": { "contextWindow": 131072, "answerLimit": 16000, "temperature": 0.7, "thinking": "off-for-json" },
      "editorialist": "good",                      // good | fair | not-recommended
      "evidence": "tested",                        // tested | researched
      "testedOn": "Mac Studio M4 Max 64 GB, MLX 4-bit",
      "lastTested": "2026-07",                    // YYYY-MM-DD, or YYYY-MM when only the month is on record; only on tested models
      "added": "2026-12-06",
      "source": "https://huggingface.co/Qwen/Qwen3-Next-80B-A3B-Instruct"
    }
  ]
}
```

Rules:

- **`evidence: "tested"`** only after a certification run on *The Tidewater Ledger* (see §5). Everything else is `"researched"`, and the panel says so in plain words.
- **Origin is a fact, never a rating.** `developerCountry` is where the developer has its headquarters. It is shown next to the licence, in the same plain style. No warning attaches to any country. Since 2026-12-08 the **Developer country** filter shows each country as a tile with its map and a muted wash of its flag colours (Eric chose this from mockups). Every country gets the same tile, the same size of map and the same strength of colour.
- **Fine-tunes record both.** A US company's fine-tune of a Chinese base model has `developerCountry: "US"` and `baseCountry: "CN"`. The filter looks at both (see §3).
- The list replaces the name-size guess for any installed model it recognises. `capabilityInference.ts` keeps the guess only for models the list doesn't know.

## 2. What the author sees: **Recommended models**

A new panel in Settings → AI → Local LLM, above **Load Models**.

1. **Your computer's memory**: pre-filled on a Mac with Apple silicon from `os.totalmem()` (unified memory is what the model uses). On Windows and Linux the author picks it, because the graphics card's memory matters more than the system's. Choices: 32, 64, 128, 256, 512 GB. A computer below 32 GB shows the 32 GB picks with a note that Summary is the realistic feature.
2. Two or three model cards for that size. Each card shows:
   - the name and a one-line "best for" (for example "All features, including Inquiry");
   - **Last tested: Dec 3, 2026** (from `lastTested`; "Jul 2026" when only the month is on record) or **Untested by Radial Timeline**;
   - memory needed, context length, developer and country, licence;
   - a **Copy** button for the download command (`ollama pull qwen3-next:80b`) or the LM Studio search name;
   - **Installed** when **Load Models** found it.
3. A line under the cards: "A local model runs on your computer. Your manuscript stays on this computer."

When the author's installed model matches a list entry, its pill in **Load Models** uses the list's tier and features instead of the guess.

## 3. **Developer country** filter

The diplomatic version: a neutral filter that lists every country present in the list, with no country singled out.

- Setting name: **Developer country**. Options: **All countries** (default) or a tile for each country in the list (China, France, United States, …), each with a model count, plus **Select all** and **Select none**.
- It filters the **Recommended models** panel.
- An installed model from a hidden country still appears in **Load Models** and still runs. Its pill gets a plain note, "Outside your Developer country filter". The author chose to install it; the plugin doesn't overrule that. (Open question 3 asks whether a publisher-style hard block is wanted.)
- The filter checks both the developer's country and the base weights' country, so a fine-tune can't slip past a rule.
- Unknown origin is its own entry, **Not recorded**, so an author with a strict rule can hide it.

Why a country checklist instead of an "Exclude Chinese models" switch:
- It treats every country the same way, which reads as neutral in every language, including the Chinese translation.
- It serves both groups: an author with a "no models from country X" rule, and an author in China who wants the models that download easily there.

**Access from China.** Hugging Face, the Ollama library and `raw.githubusercontent.com` are often slow or blocked in mainland China. So:
- The bundled copy of `local-models.json` must be complete on its own; the refresh from `main` only updates it.
- Each card offers a **ModelScope** link where one exists (`modelscope.cn`), next to the Hugging Face one.
- The Chinese wiki page mentions ModelScope and LM Studio's download mirror setting.

## 4. Guidance for authors: one wiki page for both plugins

New page **Choosing a local model** in the Radial Timeline wiki; Editorialist's README and wiki link to it.

- A table per memory size: the picks, what each does well, download names.
- What each Radial Timeline feature needs: Summary and Pulse run on smaller models; Gossamer and Inquiry need long context and a large model.
- For Editorialist: the author pastes its format into their model's chat window (Ollama, LM Studio). Which models follow the format reliably.
- The context-window trap: Ollama uses a small window by default; raise it with `OLLAMA_CONTEXT_LENGTH` and set the same number in **Context window (tokens)**.
- Origin: one neutral paragraph pointing to the **Developer country** filter.

Generated from `local-models.json` by a script, so the page and the panel can't disagree.

## 5. Testing local models ourselves

`npm run certify:features` and `smoke-model` support only cloud providers today. Add `RT_CERT_PROVIDER=ollama` (Ollama or LM Studio on `localhost`), so a model on the Mac Studio can run the same Tidewater Ledger certification and earn `evidence: "tested"`.

What we can test: models that fit in 64 GB (the Mac Studio). Larger tiers stay **Untested by Radial Timeline** unless someone with that hardware runs the certification. A tester's report could be accepted later; not part of this plan.

## 6. The weekly Models scan watches local models too

Built 2026-12-09 (Eric's instruction): §4 "Local models" of `Command Center/Routines/modules/weekly-models.md`, part of Monday's Daily brief. No separate schedule. It proposes and checks; it doesn't test.

Add a section "Local models" to `Command Center/Routines/modules/weekly-models.md`:

1. **Detect.** Check primary sources only: the Ollama library, LM Studio's catalogue, Hugging Face pages of the tracked families (Qwen, Gemma, Llama, Mistral, gpt-oss, Phi, Granite, OLMo, DeepSeek, GLM, Kimi, MiniMax, and any other in the list), and each developer's own announcement. Ignore listicles: the 2026-12-06 research found several of them naming models that don't exist.
2. **Decide.** Propose an addition only when a new model beats a listed one at the same memory size, or fills an empty size. Propose removing a model when a newer one from the same family replaces it. Record developer and country for every proposal.
3. **Never edit the list unattended.** Same rule as the cloud catalog: the scan writes its proposals into the report's ACTION ITEMS; Eric approves; an attended session edits `local-models.json`, runs the certification for models that fit 64 GB, sets each passed model's `lastTested` to the day of the run, and pushes to `main`. Authors get the new list at once through the refresh from `main`, without a plugin release.
4. **No downloads by the scan.** A 40 GB download every Monday is too much. Certification downloads happen only after Eric approves the model.

`docs/engineering/standards/model-promotion.md` gains a short "Local list" section with these rules.

## Order of work

1. `local-models.json` with the first list (§7), its schema check in `npm run gates`, and bundling + refresh like `pricing.json`.
2. Match installed models against the list in `capabilityInference.ts`.
3. **Recommended models** panel and **Developer country** filter (English strings only, per the i18n rule).
4. `certify:features` for local providers; certify the 64 GB picks.
5. Wiki page generator and the Editorialist links.
6. Weekly Models scan: the local section. Done 2026-12-09.

Steps 1–3 are one plugin release. 4–6 can follow without one.

## 7. First list, by memory size

Researched 2026-12-06 from Hugging Face model cards, the Ollama library and developers' own pages. Writing rankings come from two third-party boards: [lechmazur/writing](https://github.com/lechmazur/writing) (17 Nov 2026) and [Arena creative writing](https://arena.ai/leaderboard/text/creative-writing) (22 Nov 2026). Memory figures are 4-bit download size plus about 32k tokens of context, estimated, not measured. Only the 64 GB row can be tested on the Mac Studio.

| Memory | First pick | Other picks | Notes |
|---|---|---|---|
| **32 GB** | **Gemma 4 26B A4B** (Google, US) · ~20 GB · 256K context | **Qwen3.8-27B** (Alibaba, CN): best prose at this size · **gpt-oss-20b** (OpenAI, US): lightest, good JSON, weak prose | Gemma 4 31B and Qwen3.6-35B go over the Mac's default GPU limit at 32 GB |
| **64 GB** | **Gemma 4 31B** (Google, US) at 8-bit, or 4-bit with long context | **Qwen3.8-27B** (CN) at 8-bit · **Muse Glimmer 30B** (Meta, US): best long-context reading score at this size, 131K context · **Qwen4-35B-A3B** (CN): 1M context, released 2026-12-04, untested · **Qwen3-Next-80B-A3B** (CN): our tested setup today | Test Gemma 4 31B, Qwen3.8-27B and Muse Glimmer on the Tidewater Ledger before release |
| **128 GB** | **Qwen3.5-122B-A10B** (Alibaba, CN): strongest published instruction, tool and long-context scores that fit | **Mistral Medium 3.5 128B** (Mistral, FR): dense, slower; licence limits very large companies · **Nemotron 3.5 Super 120B** (NVIDIA, US): 1M context · **gpt-oss-120b** (OpenAI, US): JSON yes, prose weak | 80–90 GB models with long context need the Mac's GPU limit raised |
| **256 GB** | **Qwen3.5-397B-A17B** (CN) at 3-bit, or 4-bit with a raised limit | **Mistral Medium 3.5** (FR) at 8-bit, ~140 GB · **MiMo-V2.6-Flash 309B** (Xiaomi, CN), MIT, ~180 GB | No verified US model above 128B fits at 4-bit |
| **512 GB** | **GLM-5.3** (Z.ai, CN): best open model on the writing board (#9 overall) | **Inkling-2-Small** (Thinking Machines, US), Apache-2.0, ~330 GB · **DeepSeek-V4.1-Flash** (DeepSeek, CN), MIT | Check the GLM-5.3 licence before listing it. Both Chinese models need the raised limit |

**For Editorialist**, where prose and editorial judgement matter most: GLM-5.3, then the Qwen line (Qwen3.8-27B at the small end), then Gemma 4 and Mistral. gpt-oss ranks near the bottom on both writing boards; list it for Radial Timeline's structured features, marked **Not recommended** for Editorialist.

**Every tier has a non-Chinese pick.** At 256 GB and 512 GB the strongest picks are Chinese, so an author who hides China gets a weaker model there. The panel should say that plainly when the filter removes the first pick.

### Changes since the first list

**2026-12-24** (Eric approved; facts read that day on each developer's Hugging Face page and the Ollama library; none of these has been run by us):

- **32 GB:** Inkling 2 Mini (Thinking Machines Lab, US) is third; gpt-oss 20B moves to fourth.
- **64 GB:** Muse Glimmer 1.5 30B replaces Muse Glimmer 30B in third place; Inkling 2 Mini is added last.
- **512 GB:** DeepSeek-V4.1-Flash points at its 1214 checkpoint. `totalB` stays 763: that is what the 1214 page shows for the whole download. The 552B on the original V4.1-Flash card is the backbone alone; the card lists 196B of Engram memory beside it. The 16B active figure comes from the original card, because the 1214 page gives none.

**2026-12-29** (Eric approved; facts from the 2026-12-28 cloud AI model onboarding check; neither has been run by us). Writing scores are from the lechmazur/writing board, updated 2026-12-24:

- **256 GB:** Mistral 5 Flash (Mistral AI, FR), a preview release, takes second place from Mistral Medium 3.5, which keeps its 128 GB place. It scores 1.262 against -2.940. It needs about 240 GB, so it leaves little memory free.
- **512 GB:** GLM-5.4 (Z.ai, CN) is second. GLM-5.3 stays first: it scores 2.337 against 2.105, and Z.ai presents 5.4 as a coding model. Inkling-2-Small and DeepSeek-V4.1-Flash move to third and fourth, so the panel shows DeepSeek only when the filter hides a pick above it. GLM-5.4 needs a llama.cpp from 2026-12-24 or later, and its thinking can't be turned off.

### Facts the panel and wiki must carry

- **Send a JSON schema, always.** Ollama (`format`) and LM Studio (`response_format`, grammar for GGUF, Outlines for MLX) constrain the reply to a schema. This matters more than the model. Check that our **Response format** mode sends the full schema, not only `json_object`.
- **Turn thinking off for JSON calls.** Qwen, Gemma 4, Muse Glimmer and gpt-oss think before answering by default. That wastes the output budget and can break JSON. Add a per-model "thinking off" request option in the list.
- **The Mac's GPU limit.** macOS lets the GPU use about two-thirds to three-quarters of unified memory. The top model of each tier needs `sudo sysctl iogpu.wired_limit_mb=<n>`. The wiki explains this; the plugin never runs it.
- **Licences vary.** Most picks are Apache-2.0 or MIT. Mistral Medium 3.5 (revenue exception), Muse Spark Open (attribution, revenue clause) and GLM-5.3 (own licence) need a licence line on their cards.

### Checked and left out

- **"Llama 4 70B"** doesn't exist (several guides name it). Llama 4 is Scout and Maverick only.
- **Kimi K3 / K3.1 Pro** (2.8T): too big for 512 GB.
- **Mistral Large 4**, **Nemotron 3 Ultra**: no verified downloadable weights; Ollama lists them as cloud-only.
- **Muse Spark Open** (Meta, 816B): fits 512 GB only at about 3-bit; no published scores for the open version.

## Eric's decisions (2026-12-06)

Recorded in `Command Center/Decisions/2026-12-06 Local model list, memory tiers and developer-country filter.md`.

1. **Filter:** the neutral **Developer country** checklist, every country shown at first. No China-specific switch.
2. **Installed model from a hidden country:** a plain note on its pill; it still runs.
3. **Untested picks:** shown, labelled **Untested by Radial Timeline**.
4. **First build:** steps 1–3 as one plugin release, after PR #103 merges.
