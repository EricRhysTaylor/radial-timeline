This release adds **Ask all** to Inquiry: one run asks every Inquiry question about your book, one after another. Scene Time now reads in your Obsidian language. Radial Timeline is also ready for a Google price change on January 12, 2027, so update before then if you use Gemini 4.

## What's new

- **Ask every question:** click **Ask all** in the Inquiry title bar, or run **Inquiry ask all questions**, to ask every enabled question about your book, Setup through Payoff. A card below the glyph shows each question, and the minimap lights the scenes the last answer cited. Click **Start now** to skip the short wait between questions. With Claude and OpenAI, later questions read your book from the provider's cache, at a fraction of the price. At the end, an index note links every brief.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/f08fe39707fe165ea644c6f8193efe3a08eea684/wiki/images/release-8-11-ask-all.webp" alt="Inquiry for The Sign of the Four, with the Ask every question card centred under the glyph: 27 questions, 9 each in Setup, Pressure and Payoff, free with a local model, and Cancel and Start buttons" width="560"></p>

- **Stop and resume:** click **Stop run** to close the request in progress. Answers already saved stay saved. Click **Resume** to ask the rest.
- **Command names start with their feature:** the palette now keeps each feature's commands together. **Add marker** is now **Marker add**, and **Open markers** is **Markers open**. **Timeline date scaffold** and **Timeline date audit** are now **Date scaffold** and **Date audit**, since dates serve the Timetable and Chronologue too. Hotkeys you set keep working.
- **Scene Time:** its newer labels now follow your Obsidian language in Chinese, French, German, Japanese, Korean, Spanish, Thai and Vietnamese. That covers the title bar, the **Scene time** window, **Assign scene time** and the **Time notation shows** setting. Before, they showed in English. The older Spanish, French, Thai and Vietnamese labels are rewritten to read naturally.
- **Gemini 4:** from January 12, 2027, Google charges 25% more for input it saves for reuse on Gemini 4 Carbon and Gemini 4 Hydrogen. From that date Radial Timeline asks Google not to save it, so a Gemini 4 run costs what it costs today. In Settings → AI, the model then shows **Reuse · No provider cache**. On 8.10.0 and earlier, a Gemini 4 run costs 25% more on its input from that date, and the cost shown in Radial Timeline leaves that out.
- **OpenAI models:** GPT-6.2 Sol is now the OpenAI default, at the same price as GPT-6.1 Sol. GPT-6.2 Astra replaces GPT-6 Astra and costs 20% less. If you chose GPT-6 Astra, Radial Timeline now uses GPT-6.2 Astra. See Settings → AI.

## Fixes

- **Scene Time title bar:** a scene with one time phrase to review now reads "1 cue". Before, it read "1 cues".
- **Time notation bar:** a time phrase you exclude keeps its sign. "Two days earlier" stays −2d, struck through. Before, it showed +2d.
- **Spoken clock times:** "a quarter past 9 am" now keeps its am, and "ten past 6 pm" reads 6:10 pm. Before, Scene Time could read them as 9:15 pm and 6:00 pm. "She handed a quarter to one kid" is no longer read as 12:45. A choice you made on such a phrase in 8.10.0 still applies.
- **Markers:** a marker that couldn't be saved now stays on this computer through a reload or restart, until it saves or you choose **Discard note**. A change you make to a note while **Retry** is saving is saved too. A click outside a note you've typed in, or **Mark selection** on another passage, no longer closes it: save or cancel the note.
- **Writing on two computers:** while a writing session runs on one computer, the other no longer shows "Settings changed on another computer" every 30 seconds.
- **Links on a card back:** a link written as `[map](Old%20Mill.md)` now opens the note Old Mill. Before, clicking it made a new, empty note named "Old%20Mill.md".
- **Scenes from Windows or Scrivener:** a scene saved with Windows line endings now opens from its card back at the words you clicked. Before, every click said the card was refreshing.
