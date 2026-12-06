This release irons out bugs as we integrate Community as an independent author environment, one that works with or without the Obsidian plugin. You can now send a bug report from Radial Timeline straight to Community. These fixes also help a vault you use on several computers stay connected.

## What's new

- **Report a bug:** with this vault connected to Community, press **Send to Radial Timeline** to file a report from inside Obsidian. It sends what you write, one screenshot if you add one, the view you were in, your Radial Timeline and Obsidian versions, and your operating system. The report appears on your **Requests** page in Community, and replies come back there and show on the **Mailbox** button. Open it from the bug button at the top of the timeline or Inquiry.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/43f892b35a8abe71b9d3294fc2c040a3c3b066b6/wiki/images/release-8-7-report-bug.webp" alt="The Report a bug window, dark theme: a description of the Chronologue ring staying empty after a book switch, steps in Error text or log, a captured window screenshot with Remove, and the buttons Send to Radial Timeline, Post on GitHub and Email client" width="549"></p>

- **Local LLM API key:** a Local server that asks for a key, such as LocalAI, now works with Radial Timeline. Paste its key into **API key (optional)** in Settings → AI → Local LLM Configuration, which shows with **Setup** set to **Custom**. The key is saved in Obsidian's secret storage and sent with every request to that server. Requested in [issue #78](https://github.com/EricRhysTaylor/radial-timeline/issues/78).

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/43f892b35a8abe71b9d3294fc2c040a3c3b066b6/wiki/images/release-8-7-local-llm-key.webp" alt="Settings, Local LLM Configuration, dark theme: Base URL http://localhost:8080/v1, then API key (optional) with the line A key is saved in Obsidian's secret storage and a Remove key button" width="751"></p>

- **Scene time strip:** each scene's strip now shows where the scene ends. A green row under the last line gives the end time and day. The start time and date at the top are now purple, and a clock that lands a week or more away, in another year, names that year. The paragraph you are in is marked in the scene's subplot color. You see the strip beside a scene note, in Reading view and in Writing Studio.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/43f892b35a8abe71b9d3294fc2c040a3c3b066b6/wiki/images/release-8-7-scene-time-end.webp" alt="The end of Baskerville Hall in The Hound of the Baskervilles, dark theme: the strip shows +0.5h at 4:30p beside the last paragraph, then a green end row reading ~4:30p, Sun Oct 13 1889" width="1015"></p>

## Fixes

- **Community settings:** closing and reopening Settings → Community while it checks the connection no longer leaves the badge on **Checking…**.
- **Community key:** when Community stops accepting this computer's key, the notice now shows once, even when two syncs are refused at the same moment. A sync that Community accepts can no longer end in an error.
- **A new computer:** Radial Timeline now loads while Sync is still bringing your notes across, and it waits for your settings instead of starting fresh. Before, a note moved during startup could stop the plugin from loading.
- **Local LLM on another computer:** if Ollama or LM Studio runs on another computer at a plain `http://` address, AI runs now stop and say how to configure it properly. To keep using it, turn on **Allow unencrypted connections**. Your prompts and scene text then cross your network unencrypted. A server on this computer works as before, including an Ollama address of `0.0.0.0`. Find it in Settings → AI → Local LLM Configuration, with **Setup** set to **Custom**.
