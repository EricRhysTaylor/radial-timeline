This release adds **Ask all** to Inquiry: one run asks every Inquiry question about your book, one after another. Scene Time now reads in your Obsidian language. Radial Timeline is also ready for a Google price change on January 12, 2027, so update before then if you use Gemini 4.

## What's new

- **Ask every question:** click **Ask all** in the Inquiry title bar, or run **Inquiry ask all questions**, to ask every enabled question about your book, Setup through Payoff. A card below the glyph shows each question, and the minimap lights the scenes the last answer cited. Click **Start now** to skip the short wait between questions. With Claude and OpenAI, later questions read your book from the provider's cache, at a fraction of the price. At the end, an index note links every brief.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/3472d9510b0bc3fc3035d3f75fd91a0f6ccf1d25/wiki/images/release-8-11-ask-all.webp" alt="Inquiry for The Sign of the Four, with the Ask every question card under the glyph: 26 questions, 8 in Setup, 9 in Pressure and 9 in Payoff, free with a local model, and Cancel and Start buttons" width="560"></p>

- **Stop and resume:** click **Stop run** to close the request in progress. Answers already saved stay saved. Click **Resume** to ask the rest.
- **Command names start with their feature:** the palette now keeps each feature's commands together. **Add marker** is now **Marker add**, and **Open markers** is **Markers open**. **Timeline date scaffold** and **Timeline date audit** are now **Date scaffold** and **Date audit**, since dates serve the Timetable and Chronologue too. Hotkeys you set keep working.
- **Scene Time:** its newer labels now follow your Obsidian language in Chinese, French, German, Japanese, Korean, Spanish, Thai and Vietnamese. That covers the title bar, the **Scene time** window, **Assign scene time** and the **Time notation shows** setting. Before, they showed in English. The older Spanish, French, Thai and Vietnamese labels are rewritten to read naturally.
- **Gemini 4:** from January 12, 2027, Google charges 25% more for input it saves for reuse on Gemini 4 Carbon and Gemini 4 Hydrogen. From that date Radial Timeline asks Google not to save it, so a Gemini 4 run costs what it costs today. In Settings → AI, the model then shows **Reuse · No provider cache**. On 8.10.0 and earlier, a Gemini 4 run costs 25% more on its input from that date, and the cost shown in Radial Timeline leaves that out.

## Fixes

- **Scene Time title bar:** a scene with one time phrase to review now reads "1 cue". Before, it read "1 cues".
- **Time notation bar:** a time phrase you exclude keeps its sign. "Two days earlier" stays −2d, struck through. Before, it showed +2d.
