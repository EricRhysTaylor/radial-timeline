# Feature certification — anthropic/claude-haiku-5-5

- Generated at: 2026-12-19T19:32:24.049Z
- Corpus: Pride & Prejudice (/Users/ericrhystaylor/Documents/Radial Timeline LLC/Plugin/Test Vaults/Obsidian Vault AI Certification)
- Result: PASS
- Estimated spend: $0.5386

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:16 Wickham's Story | PASS | 11.2 | 16265 | 1166 | $0.0022 | Parsed and validated by the production Pulse parser. |
| pulse:30 Bingley Returns | PASS | 12.3 | 13959 | 1172 | $0.0020 | Parsed and validated by the production Pulse parser. |
| pulse:44 Invitation and Visit | PASS | 12.7 | 20995 | 1190 | $0.0027 | Parsed and validated by the production Pulse parser. |
| summary:21 Bingleys Depart | PASS | 3.3 | 7211 | 588 | $0.0010 | Summary 180 words (target 200); Synopsis 34 words (cap 30); both passed the production parsers. |
| summary:41 Lydia Invited to Brighton | PASS | 4.1 | 7928 | 651 | $0.0011 | Summary 214 words (target 200); Synopsis 31 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 23.3 | 239579 | 1279 | $0.2427 | All 15 beats scored and validated (61 scenes, 121693 words). |
| inquiry:setup-core | PASS | 102.4 | 244857 | 10616 | $0.2714 | Inquiry returned 24 finding(s) over 61 scenes; verdict and refs passed the production result builder. |
| date-audit:day-only correction | PASS | 2.6 | 2621 | 452 | $0.0005 | Matched the expected date and precision. |
| date-audit:no date evidence | PASS | 2.3 | 2605 | 480 | $0.0005 | Matched the expected date and precision. |
| date-audit:flashback | PASS | 3.0 | 2685 | 664 | $0.0006 | Matched the expected date and precision. |
| date-audit:16 Wickham's Story | PASS | 4.3 | 11656 | 889 | $0.0016 | The scan read the scene and validated the answer. |
| date-audit:31 Easter at Rosings | PASS | 3.2 | 8069 | 727 | $0.0012 | The scan read the scene and validated the answer. |
| date-audit:46 Jane's Letters | PASS | 4.0 | 10208 | 865 | $0.0015 | The scan read the scene and validated the answer. |
| runtime:novel 21 Bingleys Depart | PASS | 2.2 | 5256 | 337 | $0.0007 | Estimated 880s against the local estimate of 800s. |
| runtime:audiobook 41 Lydia Invited to Brighton | PASS | 2.3 | 5896 | 343 | $0.0008 | Estimated 960s against the local estimate of 906s. |
| runtime:screenplay The crossing | PASS | 1.9 | 1524 | 274 | $0.0003 | Estimated 40s against the local estimate of 40s. |
| OnboardingSplit:chapters 1 and 2 | PASS | 1.5 | 5238 | 262 | $0.0007 | Recovered the unmarked transition at paragraph 35. |
| OnboardingSplit:chapters 34 and 35 | PASS | 1.8 | 6141 | 337 | $0.0008 | Recovered the unmarked transition at paragraph 32. |
| OnboardingSurvey:whole book | PASS | 1.0 | 3937 | 146 | $0.0005 | Surveyed 61 chapters using the importer’s 30 openings. Returned 8 subplots. |
| OnboardingScene:chapter 19 | PASS | 1.9 | 7097 | 372 | $0.0009 | Matched the key event and principal character. Source prose unchanged. |
| OnboardingScene:chapter 34 | PASS | 1.8 | 7429 | 363 | $0.0009 | Matched the key event and principal character. Source prose unchanged. |
| OnboardingScene:chapter 43 | PASS | 2.3 | 12704 | 382 | $0.0015 | Matched the key event and principal character. Source prose unchanged. |
| OnboardingScene:chapter 46 | PASS | 1.8 | 9225 | 368 | $0.0011 | Matched the key event and principal character. Source prose unchanged. |
| OnboardingEntity:character Mr. Darcy | PASS | 3.0 | 5540 | 546 | $0.0008 | Checked character details in a 218-word profile. |
| OnboardingEntity:place Pemberley | PASS | 2.7 | 5718 | 512 | $0.0008 | Checked place details in a 220-word profile. |
