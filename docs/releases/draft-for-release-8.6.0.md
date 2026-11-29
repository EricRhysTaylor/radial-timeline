## Radial Timeline 8.6.0

### Fixes

- **Renumber says when it can't count the notes.** If Radial Timeline couldn't read the vault while counting the notes to renumber, nothing happened. Now a notice says the renumber failed.
- **Settings: Renumber now comes back after a failed count.** The button stayed on "Checking…". Now it goes back to **Renumber now**, so you can click it to try again.
- **Date tools and the subplot manager record a failed read.** If Radial Timeline couldn't read the vault, some actions failed without a trace: **Create subplot**, **Open scene** in Timeline Date Audit, and **Restore Last Snapshot**, the scene history button and the restore-points check in Timeline Date Scaffold. Now the error is written to the developer console.
