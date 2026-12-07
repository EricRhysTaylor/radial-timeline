# Processing details box: padding and a clear error (2026-12-06)

Eric's words: "fix the formatting on the error report in the modal. Beautify it some. Needs padding at a minimum."

## How it was checked

Obsidian Test, on the test copy `Demo Vaults/Testing Vaults/2026-12-06 Seth LocalAI/Sherlock`.

- **Time limit per answer** was set to 1 minute.
- A stand-in Local server took 90 seconds to answer.
- **Scene pulse analysis** ran with **Process open scenes** on *15 Epilogue*.

Radial Timeline stopped waiting at 60 seconds, as in Eric's run, and the run ended with 1 failed.

| File | What it shows |
|---|---|
| `time-limit-error-dark.png` | Dark theme. **Processing details** has padding. **Errors: 1** has an alert icon in red. The error sits in a red-edged panel: the scene line in bold, then the time-limit message beneath it. |
| `time-limit-error-light.png` | The same in the light theme, with a pink panel. |

The words are unchanged. The message was split at its first line break: the scene line comes first, then the time-limit message.

## Not seen on screen

- The live list under the queue, while a longer run continues. It uses the same two-part text, which the tests cover. A warning there keeps its amber text.
- A warning in the box (amber edge and triangle icon). The tests cover how it is written.
- A **Possible fix** line, now in italics and set a little apart from the error. Two more Obsidian Test runs tried to show one: a server that refused the connection and one that said the model was not found. Both errors reached the box as "Provider unavailable or network blocked", which has no Possible fix line.
- Already like this before: in the light theme the modal's glass cards (this box, the cost line and the queue cards) have no visible outline, because their border is white at 10%. That is the modal's shared card style and was left as it is.
