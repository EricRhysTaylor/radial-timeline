This release builds on Manuscript Markers from 8.9.0. You can now see where your markers sit in the whole book, and how far each one travels before it pays off. Scene time also reads clock times the way writers spell them out.

## What's new

- **Markers wheel:** in **Whole book**, the Markers sidebar now shows your book as a small wheel above the list. Each marker is a numbered circle on the scene where you marked it, and a dashed circle on the scene you linked it to. Click a marker's number, on its card or on the wheel, to light up both scenes. The other markers turn gray. Click it again to see them all.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/60adff5eca4ab6fc5649fc3c273896e0c4bed71b/wiki/images/release-8-10-markers-wheel.webp" alt="The Markers sidebar for A Study in Scarlet in Whole book, with marker 1 selected: its circle on scene 1 and its dashed circle on scene 14 are violet, both scenes are lit on the wheel, and the other nineteen markers are gray" width="317"></p>

- **Scene time:** clock times written in words now move the scene's clock. "At a quarter past six Ada woke" sets it to 6:15, and "It was twenty to seven" to 6:40. A time inside dialogue leaves the clock where it was. "Ten to one he's lying" and "the odds were ten to one" are not read as times. A choice you made in 8.9.0 on part of a phrase still holds: if you set "past six" to 6 p.m., "a quarter past six" now reads 6:15 p.m.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/735436f78d392b9151ce6d83052590c248d38971/wiki/images/release-8-10-clock-times.webp" alt="A scene in reading view with its time strip: a quarter past six reads 6:15a, twenty to seven 6:40a, the line of dialogue holds at 6:40a, half past seven 7:30a, the odds line is not read, nine reads 9a and eight reads 8p" width="800"></p>

## Fixes

- **Local LLM settings:** the folded **Advanced** card now shows the answer limit your server is sent. With a 32,000 context window and 64,000 typed, it reads 16,000.
- **Local LLM settings:** **Advanced** opens again each time a check fails, even after you folded it.
