This release opens Inquiry omnibus to everyone: one run asks every Inquiry question about your book. Scene Time now reads in your Obsidian language. Radial Timeline is also ready for a Google price change on January 12, 2027, so update before then if you use Gemini 4.

## What's new

- **Inquiry omnibus:** you can now ask every enabled Inquiry question about a book in one run. Run the **Inquiry omnibus** command. A window lists the questions, the AI engine and an estimated cost, and **Run Omnibus** starts the run. Each question saves a brief and a log as it finishes. Claude and OpenAI send your book once and read it from the provider's cache for the later questions. Gemini asks every question in one request.
- **Stop run:** click **Stop run** to close the request in progress. Answers already saved stay saved. Run **Inquiry omnibus** again and click **Resume Omnibus** to ask the rest.
- **Scene Time:** its newer labels now follow your Obsidian language in Chinese, French, German, Japanese, Korean, Spanish, Thai and Vietnamese. That covers the title bar, the **Scene time** window, **Assign scene time** and the **Time notation shows** setting. Before, they showed in English. The older Spanish, French, Thai and Vietnamese labels are rewritten to read naturally.
- **Gemini 4:** from January 12, 2027, Google charges 25% more for input it saves for reuse on Gemini 4 Carbon and Gemini 4 Hydrogen. From that date Radial Timeline asks Google not to save it, so a Gemini 4 run costs what it costs today. In Settings → AI, the model then shows **Reuse · No provider cache**. On 8.10.0 and earlier, a Gemini 4 run costs 25% more on its input from that date, and the cost shown in Radial Timeline leaves that out.

## Fixes

- **Scene Time title bar:** a scene with one time phrase to review now reads "1 cue". Before, it read "1 cues".
- **Time notation bar:** a time phrase you exclude keeps its sign. "Two days earlier" stays −2d, struck through. Before, it showed +2d.
