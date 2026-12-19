# Feature certification — openai/gpt-6-luna

- Generated at: 2026-12-19T21:58:21.824Z
- Corpus: Pride & Prejudice (/Users/ericrhystaylor/Documents/Radial Timeline LLC/Plugin/Test Vaults/Obsidian Vault AI Certification)
- Result: PASS
- Estimated spend: $0.0509

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:16 Wickham's Story | PASS | 14.9 | 10628 | 1150 | $0.0016 | Parsed and validated by the production Pulse parser. |
| pulse:30 Bingley Returns | PASS | 8.7 | 8854 | 1026 | $0.0014 | Parsed and validated by the production Pulse parser. |
| pulse:44 Invitation and Visit | PASS | 10.3 | 13885 | 1188 | $0.0020 | Parsed and validated by the production Pulse parser. |
| summary:21 Bingleys Depart | PASS | 18.7 | 3934 | 2699 | $0.0017 | Summary 189 words (target 200); Synopsis 25 words (cap 30); both passed the production parsers. |
| summary:41 Lydia Invited to Brighton | PASS | 14.8 | 4389 | 2259 | $0.0016 | Summary 198 words (target 200); Synopsis 28 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 29.8 | 165093 | 2984 | $0.0180 | All 15 beats scored and validated (61 scenes, 121693 words). |
| inquiry:setup-core | PASS | 40.7 | 168196 | 4924 | $0.0193 | Inquiry returned 19 finding(s) over 61 scenes; verdict and refs passed the production result builder. |
| date-audit:day-only correction | PASS | 1.8 | 1166 | 214 | $0.0002 | Matched the expected date and precision. |
| date-audit:no date evidence | PASS | 2.9 | 1145 | 190 | $0.0002 | Matched the expected date and precision. |
| date-audit:flashback | PASS | 3.8 | 1206 | 416 | $0.0003 | Matched the expected date and precision. |
| date-audit:16 Wickham's Story | PASS | 5.9 | 7300 | 675 | $0.0011 | The scan read the scene and validated the answer. |
| date-audit:31 Easter at Rosings | PASS | 16.3 | 4789 | 1996 | $0.0015 | The scan read the scene and validated the answer. |
| date-audit:46 Jane's Letters | PASS | 6.0 | 6439 | 625 | $0.0010 | The scan read the scene and validated the answer. |
| runtime:novel 21 Bingleys Depart | PASS | 1.9 | 3070 | 207 | $0.0004 | Estimated 820s against the local estimate of 800s. |
| runtime:audiobook 41 Lydia Invited to Brighton | PASS | 1.9 | 3501 | 210 | $0.0005 | Estimated 935s against the local estimate of 906s. |
| runtime:screenplay The crossing | PASS | 1.7 | 504 | 141 | $0.0001 | Estimated 33s against the local estimate of 40s. |
