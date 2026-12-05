This is a polish round that irons out bugs as we integrate Community as an independent author environment, one that works with or without the Obsidian plugin. These fixes help a vault you use on several computers stay connected.

## Fixes

- **Community:** when Community stops accepting this computer's key, the notice now shows once, even when two syncs are refused at the same moment. A sync that Community accepts can no longer end in an error.
- **A new computer:** Radial Timeline now loads while Sync is still bringing your notes across. Before, a note moved during startup could stop the plugin from loading.
- **Which vault is this?:** the vault choices now have room around their text.
- **Scene time:** if a book's ring colors fail to load once, Scene time now tries again. Before, it failed on every keystroke until you restarted Obsidian.
- **AI jobs link:** the jobs are now prepared for the book named in **Prepare AI jobs from a link?** Before, if you switched books while that dialog was open, the jobs went to the book you switched to.
- **Local LLM on another computer:** if Ollama or LM Studio runs on another computer at a plain `http://` address, AI runs now stop and say how to go on. To keep using it, turn on **Allow unencrypted connections**. Your prompts and scene text then cross your network unencrypted. A server on this computer works as before. Find it in Settings → AI → Local LLM Configuration.
