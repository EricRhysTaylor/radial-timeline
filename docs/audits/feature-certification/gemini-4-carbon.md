# Feature certification — google/gemini-4-carbon

- Generated at: 2026-12-19T22:11:08.666Z
- Corpus: Pride & Prejudice (/Users/ericrhystaylor/Documents/Radial Timeline LLC/Plugin/Test Vaults/Obsidian Vault AI Certification)
- Result: FAIL
- Estimated spend: $2.8473

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:16 Wickham's Story | PASS | 51.1 | 10802 | 5159 | $0.1464 | Parsed and validated by the production Pulse parser. |
| pulse:30 Bingley Returns | PASS | 49.3 | 9099 | 5130 | $0.1390 | Parsed and validated by the production Pulse parser. |
| pulse:44 Invitation and Visit | PASS | 55.0 | 13973 | 5862 | $0.1731 | Parsed and validated by the production Pulse parser. |
| summary:21 Bingleys Depart | PASS | 131.8 | 4382 | 2587 | $0.0346 | Summary 246 words (target 200); Synopsis 27 words (cap 30); both passed the production parsers. |
| summary:41 Lydia Invited to Brighton | PASS | 17.9 | 4819 | 661 | $0.0162 | Summary 247 words (target 200); Synopsis 29 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 171.1 | 166595 | 16745 | $1.0013 | All 15 beats scored and validated (61 scenes, 121693 words). |
| inquiry:payoff-abandoned-threads | FAIL | 351.4 | 170305 | 32768 | $1.3366 | Inquiry rejected:  |
