Open your story on an iPad, drag a scene to a new subplot and keep writing in Writing Studio.

## What's new

- **Radial Timeline on iPad.** Tap a scene for its synopsis or tap again to open it. Drag onto **All Scenes** in Narrative to change the book order, or in Chronologue to change the scene time. Drop on a subplot to move the scene or add it to another plot. In Progress, the outer ring represents a plot too, usually Main Plot.

  You can export a Markdown manuscript and send Writing Studio notes as Word comments from the iPad. Use a computer for Inquiry, AI analysis and Word or PDF manuscript exports.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/15c9c967edd2837a696287e29244bb4956c7f2e8/wiki/images/release-9-6-subplots.webp" alt="The Odyssey in Narrative mode. Scene 11 can join a new subplot or replace either of its two current subplots." width="660"></p>

- **Quick Tour.** Open the three dots in a timeline or Inquiry pane and choose **Quick Tour**. On the timeline, follow the arrows to explore the mode keys, open a lookup key and see where to drag a scene.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/15c9c967edd2837a696287e29244bb4956c7f2e8/wiki/images/release-9-6-tour.webp" alt="The first Quick Tour step shows the four view shortcuts above The Odyssey in Narrative mode." width="550"></p>

- **Review cast.** When importing a Word document or a single manuscript file with AI, check names such as Darcy and Mr. Darcy before creating scene links. You decide which names belong together.

- **Model choices and costs.** Check which model Auto chooses for a task and preview the cost before running it. The comparison includes Claude Opus and Sonnet 5.6.

- **Local token report.** Choose **Preview report** to compare the estimate with the counts returned by your local server. The report stays in memory and excludes manuscript text, prompts, responses and file paths. You choose whether to copy it.

- **Recover project settings.** Open **Settings → Advanced → Files & logs → Restore settings** to preview the books in a recovery copy. Look for the project copy in `Radial Timeline/Recover/Settings/current.json`. Radial Timeline saves a separate copy before restoring.

  Keep a full vault backup, including the hidden `.obsidian` folder. A project copy leaves out items such as AI settings, Community connections and writing sessions.

- **Private revision tasks.** If you use Editorialist, choose **Create private task in Editorialist** on a marker. Write a reminder in your own words. Only the reminder and the references needed to find the scene and marker go into Pending edits.

## Thank you

Thanks to Devin for suggesting the marker folder option introduced in 9.5.0, and to Seth (SCBionicle) for requesting a Git-friendly project settings file and flagging the difference between estimated and actual token counts on local servers.

## Fixes

- Scene numbers share a height within each ring. Wider numbers have more room on both sides.
- Timeline titles remain visible across the acts on iPad. Cancelling a drag clears its highlight.
- If another device saves your vault settings, the iPad leaves missing scene IDs for that device to add at startup. An iPad used on its own still adds them.
- Ask AI editor stays open while you wait for a reply. Choose Stop to end the request.
- A small slip across a scene boundary near twelve o’clock keeps the click on the scene you pressed.
- Radial Timeline now recognizes an existing markers folder regardless of capitalization.
