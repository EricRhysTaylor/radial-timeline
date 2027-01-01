Pulse analyzes each scene with its previous and next scenes, then saves grades and editorial feedback in scene properties for hover review.

*   **Manuscript or subplot order**: Evaluate the reading sequence or follow one subplot.
*   **Scene feedback**: Review strengths, continuity, and opportunities to improve scene flow.
*   **Compact hover**: Turn off **Pulse context** in Settings → AI to show the current scene’s feedback alone.

**Modes**: Progress mode (key `1`), Narrative mode (key `2`), Chronologue mode (key `3`)
**Command**: `Scene pulse analysis (manuscript order)`, `Scene pulse analysis (subplot order)`
**Settings**: [Settings → AI](Settings-AI) — enable **Enable AI features** and choose a provider

<p align="center"><img src="images/feature-pulse.png" alt="Pulse triplet output in scene hover metadata" width="720"></p>
<p align="center"><sub>Pulse triplet output — previous, current, and next scene grades surfaced in hover</sub></p>

## AI activity and Stop

When AI is on, click **AI activity** in the bottom status bar. During a run, the same button shows progress. You can also run **AI activity** from the command palette. The panel keeps active jobs above your run history. When two jobs run at once, each counts only its own requests. Use **Open window** to return to a running job. **Stop** prevents further requests. Your provider may still charge for work already sent.

When you choose an AI model in **Link Pulse findings**, look for **Pulse links** in the status bar. Click **AI activity** in the window to see the estimate, even after the links are saved. **Stop lookup** and the panel’s **Stop** button both stop the lookup. Closing the window also stops it. If you link passages as part of Pulse analysis, those calls count toward the Pulse run.

For individual calls, look for **Pulse Passage Lookup** in `Radial Timeline/Logs/Pulse`.

**Today** estimates what you’ve spent in this vault on this device. It includes individual requests as well as batches. The total survives a restart and starts over at local midnight. A reply that comes back after **Stop** still counts toward the run that sent it.

Choose **7 days** or **30 days** for daily spending and request counts. Use the arrows below the bars to browse earlier dates. Each reply counts on the local day it arrives. The run appears on the day it ended with its full cost.

The arrow next to a run opens its latest summary log when the feature wrote one. **Open AI log** opens the newest summary across all features. History keeps 366 days of run details on this device, including the model, time, outcome, estimated cost and summary path. Clearing local storage clears history. Existing logs stay in the vault. History starts when you install this update and carries over any saved total for today.

The estimate uses the token counts your provider reports. Calls without a known cost appear separately. The estimate excludes Gemini cache storage and any fees for a hosted local endpoint. Check your provider’s bill for the final amount.

If a run stops because the provider rejects a key, follow the link to AI settings and check the saved key before trying again. A series of failed calls can also stop a batch early. Read the reason in the panel before starting another run.

## Find the passage behind a finding

Pin a scene in **Scene details** to read its Pulse feedback. Click **Open passage** beside a finding to open the scene at the words it is about. A finding with several passages numbers them, such as **Open passage 2 of 3**.

To link a scene's findings to passages, pin the scene, click **Locate passages** above its Pulse feedback and choose how to search:

*   **Text search · No AI** looks for passages that share key words with each finding, on this computer.
*   Choose a model under **Passage linking** to use AI. With a cloud model, **Find passages** sends the scene text and findings to your provider. Charges may apply.

For a new analysis, choose a search method under **Links** and click **Run Pulse**. Pulse analyzes the selected scenes and links the new findings in the same run.

To link saved findings without repeating the analysis, open the command palette and choose **Link existing Pulse findings in this book**. For one scene, use **Refresh links** in **Scene details** after rewriting a passage.

Links are saved in `Radial Timeline/Pulse/Passages`. Linking leaves your scene text and properties unchanged.

## Supported Providers

Pulse works with all supported AI providers:

*   **Anthropic Claude**
*   **OpenAI GPT**
*   **Google Gemini**
*   **Local LLM** (Ollama, LM Studio, and OpenAI-compatible servers)

Local LLM setup is documented under [Settings → AI → Local LLM](Settings-AI#local-llm). Local runs are validated before analysis starts and results are written with the same safeguards as hosted providers.

While a batch runs, the scene map shows the current scene and the grades saved so far. Select a grade to read that scene’s suggestion while the run continues. Choose **Show latest** to return to the most recent result.

When a Pulse batch finishes, the run window shows the grade totals and batch cost. Cache use and per-scene costs are under **AI prompt & context**.

For the command-specific batch workflows, see:

*   [Scene pulse analysis (manuscript order)](Commands#scene-pulse-analysis-manuscript-order)
*   [Scene pulse analysis (subplot order)](Commands#scene-pulse-analysis-subplot-order)
*   [Summary scene refresh](Commands#summary-refresh)

## Reminders in Pulse Update

You can leave a reminder such as “Redo by Friday” in **Pulse Update**. If you added a suffix such as `-redo` to an older model name and Pulse can’t recognize the complete entry, Pulse leaves it in the scene. Flagging and Purge also leave it alone. You may see an old date there even after a new analysis. Keep reminders separate from generated dates so they’re easy to spot.

**Before you choose Flag Triplet Pulse**, copy any date you want to keep. Flagging can replace a recognized Pulse timestamp with a flag without saving a separate copy first. Pulse analysis and Purge save a copy of the fields they change. If Pulse leaves an older date in place, check the analysis itself to see what changed.
