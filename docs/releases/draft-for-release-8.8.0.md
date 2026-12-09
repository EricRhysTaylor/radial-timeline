This release gives Inquiry a clearer desktop workspace and lets you choose what it reads from inside the view. It also makes Pulse grades easier to spot on the timeline and helps you find local AI models that fit your computer.

## What's new

- **Inquiry workspace:** Use the title-bar book menu to follow Radial Timeline automatically or pin a book or Saga for Inquiry. New vaults show the next setup step, and the minimap shows each pass and elapsed time during a run.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/96eafb8abe5f23f3480c4b514ef92c7e2ed26397/wiki/images/release-8-8-inquiry-desktop.webp" alt="Pride and Prejudice in Inquiry, with the book in the title bar and the Bingley Arrives finding between the braces" width="962"></p>

- **Timeline scene numbers:** Number squares grow when their ring has room. With Heatmap on, they use the same Pulse grade color as the scene, so you can follow grades across the timeline.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/96eafb8abe5f23f3480c4b514ef92c7e2ed26397/wiki/images/release-8-8-graded-number-squares.webp" alt="Pride and Prejudice in Narrative mode with Pulse colors filling scene sectors and their number squares" width="900"></p>

- **Recommended local models:** Open **Settings → AI → Recommended models** to see models that fit your computer’s memory. The list marks models you already have and gives you the Ollama command or LM Studio search term for each one.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/96eafb8abe5f23f3480c4b514ef92c7e2ed26397/wiki/images/release-8-8-local-models.webp" alt="Recommended models in AI settings with 64 GB selected and an Installed badge beside Gemma 4 31B" width="793"></p>

## Fixes

- **Local AI checks:** The server and model status stay visible when Settings redraws. The next check runs when you change a Local setting or choose to validate again.
- **Scene Pulse:** Scene names, numbers and status badges are easier to read in light and dark themes. The **Processing details** box gives errors more room.
- **Modal sections:** Cards keep their outlines in the light theme, and the colored stripes on scene time cues and error lists are visible again.
