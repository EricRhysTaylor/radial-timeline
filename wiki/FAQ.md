## Do I have to split my chapters into scenes?

No. Each Markdown note with `Class: Scene` gets one place on the wheel. Use a note for a whole chapter, a scene in a novel, or a section of a nonfiction book. You can mix these choices in one book.

For example, keep Chapter 1 in one note and divide Chapter 2 across three notes. Put the `Chapter` title on the first note of each chapter. The other two notes belong to Chapter 2 until the next chapter starts. If you already use chapter folders, [choose that folder level](Settings-Advanced#chapters--scene-notes) instead.

## Custom/Alien Calendars

Use [Planetary Time](Chronologue-Mode#planetary-time) to convert Earth dates into your story’s calendar. Configure day length, year length, labels, and an epoch offset in Settings → Core.

1. Write `When` on Earth’s calendar or the world’s own. To link the world to Earth, right-click a scene whose When is on the world’s calendar and choose **Link [world] through this scene…** Chronologue then places every scene at its real moment.
2. Use the Planetary Time display and calculator to translate dates for your prose.
3. Add Backdrop notes or micro-backdrop rings for seasons, tidal windows, eras, and other world events.

## I Use the Snowflake Method

Radial Timeline visualizes the scene list and draft you develop with the Snowflake Method.

| Snowflake output | Use in Radial Timeline |
|---|---|
| Scene spreadsheet | Create scene notes and view their order and distribution |
| Scene narratives | Keep prose and properties together in each note |
| First draft | Track revision progress, subplots, and chronology |

Track character arcs as colored subplots and use the POV markers on the cast in scene hovers, set by each book's narration. Add a custom beat system when you want structural milestones, then use Gossamer to compare beat scores. Pulse evaluates scene flow in manuscript or subplot order.

## I Use Dramatica

**Q: Can I use Radial Timeline with Dramatica?**

**A:** Yes. Use a custom beat system for signposts and scene properties for Throughline data.

1.  **Beats System**: Set **Settings → Core → Story beats system** to **"Custom"**. Name your system (e.g., "Dramatica Signposts"), add your beats, and assign them to acts. Use **Create beat notes** to generate beat notes, or manually create notes with `Class: Beat` and `Beat Model: Your System Name`.
2.  **Advanced Metadata**: Under **Settings → Core → Scene properties**, use **Show advanced properties editor** to add Dramatica-specific keys to your advanced scene properties. See [Advanced properties editor](YAML-Frontmatter#advanced-yaml-editor). For example, you can add fields like:
    ```yaml
    dramatica:
      MC: Universe
      OS: Mind
      IC: Psychology
      RS: Physics
    ```
    Your Dramatica data stays with the scene it describes.
