## Fixes

- **Scene time:** typing in a scene no longer redraws every scene's time strip. Writing Studio and Reading view stay quick in a long book, and a strip changes only when its own scene's time does.
- **Community:** when Community no longer accepts this computer's key, the Community tab now says so, with **Reconnect**, and a notice tells you when Obsidian opens. Before, sharing stopped without a word.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/87f8726e797faf2f578bc71fce09f3dc9c5413e7/wiki/images/release-8-6-3-key-not-accepted.webp" alt="The Connection row in Community settings: Community no longer accepts this computer's key, so this computer has stopped sharing. On My Books, under Plugin connection, click Add a computer to this vault, then paste the code here. Ends with the link Open Plugin connection, beside Reconnect and Disconnect buttons" width="766"></p>

- **My Books:** the plugin now says **My Books**, the website's new name for My Share. When this computer needs reconnecting, **Open Plugin connection** opens the right part of that page.

- **Several computers:** switching mode or book on one computer no longer shows "settings changed on another computer" on the other, or moves its timeline. Scene time confirmations made on two computers now both stay. If a save fails while settings from your other computer arrive, you see that save's notice once.
- **A new computer:** Radial Timeline now recognises a vault it has used before by its scene notes too, so it never starts over with default settings there. **New book from Community** waits until your settings have arrived.
- **Is this book on Community?:** the question now stays until you answer it, even after you quit Obsidian. The book's timeline waits for your answer.
