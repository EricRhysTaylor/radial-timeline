This is a polish round that irons out bugs as we integrate Community as an independent author environment, one that works with or without the Obsidian plugin. These fixes help a vault you use on several computers stay connected.

## New

- **Local LLM API key:** a Local server that asks for a key, such as LocalAI, now works with Radial Timeline. Paste its key into **API key (optional)** in Settings → AI → Local LLM Configuration. The key is saved in Obsidian's secret storage and sent with every request to that server. Requested in [issue #78](https://github.com/EricRhysTaylor/radial-timeline/issues/78).

## Fixes

- **Community:** when Community stops accepting this computer's key, the notice now shows once, even when two syncs are refused at the same moment. A sync that Community accepts can no longer end in an error.
- **A new computer:** Radial Timeline now loads while Sync is still bringing your notes across. Before, a note moved during startup could stop the plugin from loading.
- **Which vault is this?:** the vault choices now have room around their text.
- **Scene time:** if a book's ring colors fail to load once, Scene time now tries again. Before, it failed on every keystroke until you restarted Obsidian.
- **AI jobs link:** the jobs are now prepared for the book named in **Prepare AI jobs from a link?** Before, if you switched books while that dialog was open, the jobs went to the book you switched to.
- **Local LLM on another computer:** if Ollama or LM Studio runs on another computer at a plain `http://` address, AI runs now stop and say how to go on. To keep using it, turn on **Allow unencrypted connections**. Your prompts and scene text then cross your network unencrypted. A server on this computer works as before. Find it in Settings → AI → Local LLM Configuration.
