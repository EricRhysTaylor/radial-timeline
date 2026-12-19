# Feature certification — google/gemini-4-hydrogen

- Generated at: 2026-12-19T21:59:00.372Z
- Corpus: Pride & Prejudice (/Users/ericrhystaylor/Documents/Radial Timeline LLC/Plugin/Test Vaults/Obsidian Vault AI Certification)
- Result: FAIL
- Estimated spend: $0.8777

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:16 Wickham's Story | PASS | 10.2 | 11438 | 2161 | $0.0334 | Parsed and validated by the production Pulse parser. |
| pulse:30 Bingley Returns | PASS | 12.1 | 10439 | 2476 | $0.0342 | Parsed and validated by the production Pulse parser. |
| pulse:44 Invitation and Visit | PASS | 10.2 | 14613 | 2158 | $0.0381 | Parsed and validated by the production Pulse parser. |
| summary:21 Bingleys Depart | PASS | 20.2 | 4376 | 3696 | $0.0343 | Summary 247 words (target 200); Synopsis 25 words (cap 30); both passed the production parsers. |
| summary:41 Lydia Invited to Brighton | PASS | 24.2 | 4798 | 4575 | $0.0415 | Summary 238 words (target 200); Synopsis 26 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 14.9 | 166592 | 2624 | $0.2696 | All 15 beats scored and validated (61 scenes, 121693 words). |
| inquiry:payoff-abandoned-threads | PASS | 71.3 | 170302 | 14120 | $0.3614 | Inquiry returned 6 finding(s) over 61 scenes; verdict and refs passed the production result builder. |
| date-audit:day-only correction | FAIL | 0.2 | — | — | — | * GenerateContentRequest.generation_config.response_schema.properties[issueType].enum[5]: cannot be empty |
| runtime:novel 21 Bingleys Depart | PASS | 5.6 | 3275 | 892 | $0.0116 | Estimated 840s against the local estimate of 800s. |
| runtime:audiobook 41 Lydia Invited to Brighton | PASS | 4.1 | 3699 | 631 | $0.0103 | Estimated 945s against the local estimate of 906s. |
| runtime:screenplay The crossing | PASS | 2.7 | 710 | 351 | $0.0037 | Estimated 36s against the local estimate of 40s. |
| OnboardingSplit:chapters 1 and 2 | PASS | 3.0 | 3567 | 628 | $0.0101 | Recovered the unmarked transition at paragraph 35. |
| OnboardingSplit:chapters 34 and 35 | PASS | 4.6 | 4090 | 921 | $0.0130 | Recovered the unmarked transition at paragraph 32. |
| OnboardingSurvey:whole book | PASS | 7.8 | 2383 | 1734 | $0.0166 | Surveyed 61 chapters using the importer’s 30 openings. Returned 6 subplots. |
| OnboardingScene:chapter 19 | FAIL | 0.1 | — | — | — | Invalid JSON payload received. Unknown name "type" at 'generation_config.response_schema.properties[5].value': Proto field is not repeating, cannot start list. Invalid JSON payload received. Unknown name "type" at 'generation_config.response_schema.properties[6].value': Proto field is not repeating, cannot start list. |
