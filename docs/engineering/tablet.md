# iPad and iPhone

Both manifests allow tablets. The release checks require this and verify that the production bundle can load without desktop modules. Keep phone startup limited to the small-screen notice.

## What an iPad gets

- The timeline in all four modes, the scene notes, Settings (Cor, Soc, Com, Adv, Res), Community.
- Writing Studio, Timetable and Canvas.
- Adding a free story, and importing a Word document or Scrivener export. The import is structure only: its AI choice is not offered.
- A first tap on a scene shows its synopsis. A second tap opens the scene.
- Drag any copy of a scene. Dropping on All Scenes changes book order in Narrative and the date in Chronologue. Dropping on a subplot offers membership choices, including Move and Add. In Progress, the outer ring is Main Plot.
- Export to Markdown, and Writing Studio's notes as a Word file. A Markdown export writes the file and its receipt. Updating scene `Words` is off by default on tablets. If the author enables it for this export, only changed counts are written after the export is saved. Tablet presets keep the computer setting separate. It asks before it replaces a file the author wrote, and archives that file first.

## What an iPad does not get (Eric, 2026-12-21: "no AI support for now. No Inquiry View.")

- **Inquiry.** No view, no ribbon button, no commands, no Settings tab.
- **AI.** `enableAiSceneAnalysis` is held off in memory while the plugin runs on an iPad. That closes the network gate and hides every AI command. The AI Settings tab and the AI activity command are not offered.
- **PDF and Word manuscripts, and the Publish settings.** They need Pandoc, LaTeX and the computer's files.

**Scene IDs.** At startup the plugin gives scenes without an ID one. An iPad skips this when `savedBy` in `data.json` names another device, so a scene that hasn't synced yet never gets two IDs. An iPad that is the only device adds them.

One `data.json` serves the Mac and the iPad through Sync. A save on the iPad writes the Mac's AI choice back unchanged (`desktopAiChoice` in `main.ts`), so an iPad never turns AI off on the Mac.

## Fingers and Obsidian's sidebars

Obsidian on a tablet reads a sideways finger move in the first 0.2 seconds as the swipe that opens a sidebar. The sidebar then covers the timeline and takes the drop. Obsidian leaves alone a touch that starts on an element with the inline style `touch-action: none`. So every drag marks its scenes with `keepSwipeOffScene()` (`src/view/interactions/sceneHold.ts`). A rule in a style sheet does not count.

## What a phone gets

Obsidian has one switch for tablets and phones, so the plugin also loads on a phone. `isPhoneScreen()` in `src/platform/phone.ts` finds one by the size of the device's screen. Don't use `Platform.isPhone` for this: it is also true on an iPad when Obsidian's window is narrow.

On a phone `onload` stops after `startOnPhone()`. It shows "Radial Timeline needs a bigger screen" once per phone, and again in Settings, in a timeline or Writing Studio tab left open on a tablet, and when a Community link opens Obsidian. It reads no settings and writes none, so a phone can't change what the computer and tablet share.

## Split View

Below 600 px wide an iPad gets Obsidian's phone layout (`.is-phone`), with a floating bar at the bottom. The plugin runs in full there. `.radial-timeline-view` in `base.css` ends above that bar.

## The one rule for code

An iPad has no Node and no Electron. A plugin whose `main.js` asks for `fs`, `path`, `os`, `crypto`, `child_process`, `http`, `https`, `string_decoder` or `electron` as it loads never starts there.

- Never `import` a Node or Electron module in `src/` (tests may). `import type` is fine: it is erased from `main.js`.
- Ask for the module where the feature runs, through `src/platform/nodeModules.ts`: `nodeFs().existsSync(...)`, `nodePath().join(...)`.
- Each of those functions throws on an iPad. So a feature that calls one must not be reachable there: gate its command, button, tab or view with `hasDesktopFeatures()`.
- `Buffer` and `process` don't exist on an iPad either. Use them only inside code already behind `hasDesktopFeatures()`. Code that runs at start uses `atob`, `TextDecoder` and `Uint8Array` (see `utils/embeddedAssets.ts`).

## The check

`scripts/check-tablet-start.mjs` loads the built `main.js` with no Node, no Electron, no `Buffer` and no `process`, the way an iPad would, and fails if the file asks for any of them while loading. Every production build runs it (`esbuild.config.mjs`), so `CI=true npm run build-only` and the gates fail with the list of modules asked for.

It covers loading `main.js`. It does not run `onload` or draw the timeline: Obsidian is a stand-in there. What runs after loading is checked in Obsidian Test with `app.emulateMobile(true)`, and in the end on a real iPad.

## Checking in Obsidian Test

`Platform.isMobile` is true both on a real iPad and under `app.emulateMobile(true)`, so the same hiding code runs in both.

1. Start Obsidian Test on a copy of a vault (`obsidian-bg.sh`), with a `CI=true` build copied into its plugin folder.
2. Run `app.emulateMobile(true)`. The app reloads in its phone and tablet layout.
3. Check: the timeline draws; the command list has no Inquiry or AI activity; Settings shows five tabs; a save leaves `enableAiSceneAnalysis` in `data.json` as it was.
4. Run `app.emulateMobile(false)` before you quit. The setting is remembered in that profile.

To see a given screen size, set it with CDP `Emulation.setDeviceMetricsOverride` (11-inch iPad: 1194 by 834; half-screen Split View: 592 by 834). Simulated mouse and touch input misses its target at an emulated size, so check that a button is reachable with `elementFromPoint`, then call its `click()`.

Emulation is still Chromium with Node present. It can't show a WebKit difference or a missing Node module. The check above covers the second; only a real iPad covers the first.

## Testing on a real iPad

Use a dedicated test vault. Run `CI=true npm run build`, copy the three plugin files from `build/` and verify the loaded version after reload. Try the four modes, Quick Tour, tap to preview and open, hold for the menu, drag and cancel, orientation changes and Markdown export. A pointer replay alone cannot verify native swipe interception or Pencil hover.
