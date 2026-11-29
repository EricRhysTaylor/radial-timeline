## Radial Timeline 8.6.0

### Fixes

- **Renumber says when it can't count the notes.** If Radial Timeline couldn't read the vault while counting the notes to renumber, nothing happened. Now a notice says the renumber failed.
- **Settings: Renumber now comes back after a failed count.** The button stayed on "Checking…". Now it goes back to **Renumber now**, so you can click it to try again.
- **Date tools and the subplot manager record a failed read.** If Radial Timeline couldn't read the vault, some actions failed without a trace: **Create subplot**, **Open scene** in Timeline Date Audit, and **Restore Last Snapshot**, the scene history button and the restore-points check in Timeline Date Scaffold. Now the error is written to the developer console.
- **Restore Last Snapshot handles dates written as `When :`.** Timeline Date Scaffold now puts the previous date back when there’s a space before the colon. When an older snapshot is missing information, Restore checks the date change log and skips entries it can’t verify.
- **Timeline Date Audit backs up every date it applies.** Apply saves a snapshot of the approved dates and writes that same set. Approvals are locked while Apply is in progress.
- **Timeline Date Scaffold keeps keyboard focus after an edit.** Focus stays on the same scene control after changing a date or using Undo, so you can keep editing with the keyboard.
