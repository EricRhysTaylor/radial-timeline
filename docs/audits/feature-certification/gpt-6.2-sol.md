# Feature certification — openai/gpt-6.2-sol

- Generated at: 2026-12-19T22:03:21.159Z
- Corpus: Pride & Prejudice (/Users/ericrhystaylor/Documents/Radial Timeline LLC/Plugin/Test Vaults/Obsidian Vault AI Certification)
- Result: PASS
- Estimated spend: $1.2025

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:16 Wickham's Story | PASS | 10.9 | 10214 | 889 | $0.0293 | Parsed and validated by the production Pulse parser. |
| pulse:30 Bingley Returns | PASS | 13.7 | 8444 | 1066 | $0.0275 | Parsed and validated by the production Pulse parser. |
| pulse:44 Invitation and Visit | PASS | 14.9 | 13475 | 1208 | $0.0390 | Parsed and validated by the production Pulse parser. |
| summary:21 Bingleys Depart | PASS | 5.7 | 3951 | 359 | $0.0115 | Summary 194 words (target 200); Synopsis 27 words (cap 30); both passed the production parsers. |
| summary:41 Lydia Invited to Brighton | PASS | 5.2 | 4398 | 318 | $0.0120 | Summary 190 words (target 200); Synopsis 25 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 19.6 | 165142 | 1444 | $0.4272 | All 15 beats scored and validated (61 scenes, 121693 words). |
| inquiry:payoff-abandoned-threads | PASS | 81.9 | 168281 | 6324 | $0.4839 | Inquiry returned 20 finding(s) over 61 scenes; verdict and refs passed the production result builder. |
| date-audit:day-only correction | PASS | 2.7 | 1201 | 168 | $0.0041 | Matched the expected date and precision. |
| date-audit:no date evidence | PASS | 2.8 | 1180 | 166 | $0.0040 | Matched the expected date and precision. |
| date-audit:flashback | PASS | 3.4 | 1241 | 208 | $0.0046 | Matched the expected date and precision. |
| date-audit:16 Wickham's Story | PASS | 3.5 | 7335 | 228 | $0.0169 | The scan read the scene and validated the answer. |
| date-audit:31 Easter at Rosings | PASS | 6.3 | 4824 | 472 | $0.0144 | The scan read the scene and validated the answer. |
| date-audit:46 Jane's Letters | PASS | 8.2 | 6474 | 561 | $0.0186 | The scan read the scene and validated the answer. |
| runtime:novel 21 Bingleys Depart | PASS | 1.5 | 3084 | 71 | $0.0069 | Estimated 825s against the local estimate of 800s. |
| runtime:audiobook 41 Lydia Invited to Brighton | PASS | 2.1 | 3515 | 84 | $0.0079 | Estimated 925s against the local estimate of 906s. |
| runtime:screenplay The crossing | PASS | 1.6 | 518 | 68 | $0.0017 | Estimated 34s against the local estimate of 40s. |
| OnboardingSplit:chapters 1 and 2 | PASS | 1.9 | 3244 | 92 | $0.0074 | Recovered the unmarked transition at paragraph 35. |
| OnboardingSplit:chapters 34 and 35 | PASS | 1.6 | 3844 | 81 | $0.0085 | Recovered the unmarked transition at paragraph 32. |
| OnboardingSurvey:whole book | PASS | 1.4 | 2176 | 80 | $0.0052 | Surveyed 61 chapters using the importer’s 30 openings. Returned 7 subplots. |
| OnboardingScene:chapter 19 | PASS | 2.5 | 4313 | 148 | $0.0101 | Matched the key event and principal character. Source prose unchanged. |
| OnboardingScene:chapter 34 | PASS | 2.4 | 4553 | 134 | $0.0104 | Matched the key event and principal character. Source prose unchanged. |
| OnboardingScene:chapter 43 | PASS | 2.7 | 8199 | 167 | $0.0181 | Matched the key event and principal character. Source prose unchanged. |
| OnboardingScene:chapter 46 | PASS | 3.9 | 5789 | 243 | $0.0140 | Matched the key event and principal character. Source prose unchanged. |
| OnboardingEntity:character Mr. Darcy | PASS | 5.2 | 3411 | 277 | $0.0096 | Checked character details in a 202-word profile. |
| OnboardingEntity:place Pemberley | PASS | 4.5 | 3450 | 282 | $0.0097 | Checked place details in a 210-word profile. |
