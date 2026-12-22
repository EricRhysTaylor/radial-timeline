# Feature certification — anthropic/claude-haiku-5-5

- Generated at: 2026-12-19T04:44:50.318Z
- Corpus: Pride & Prejudice (/Users/ericrhystaylor/Documents/Radial Timeline LLC/Plugin/Test Vaults/Obsidian Vault AI Certification)
- Result: PASS
- Estimated spend: $0.5267

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:16 Wickham's Story | PASS | 11.2 | 16265 | 1166 | $0.0022 | Parsed and validated by the production Pulse parser. |
| pulse:30 Bingley Returns | PASS | 12.3 | 13959 | 1172 | $0.0020 | Parsed and validated by the production Pulse parser. |
| pulse:44 Invitation and Visit | PASS | 12.7 | 20995 | 1190 | $0.0027 | Parsed and validated by the production Pulse parser. |
| gossamer:momentum | PASS | 23.3 | 239579 | 1279 | $0.2427 | All 15 beats scored and validated (61 scenes, 121693 words). |
| inquiry:setup-core | PASS | 102.4 | 244857 | 10616 | $0.2714 | Inquiry returned 24 finding(s) over 61 scenes; verdict and refs passed the production result builder. |
| date-audit:day-only correction | PASS | 2.6 | 2621 | 452 | $0.0005 | Matched the expected date and precision. |
| date-audit:no date evidence | PASS | 2.3 | 2605 | 480 | $0.0005 | Matched the expected date and precision. |
| date-audit:flashback | PASS | 3.0 | 2685 | 664 | $0.0006 | Matched the expected date and precision. |
| date-audit:16 Wickham's Story | PASS | 4.3 | 11656 | 889 | $0.0016 | The scan read the scene and validated the answer. |
| date-audit:31 Easter at Rosings | PASS | 3.2 | 8069 | 727 | $0.0012 | The scan read the scene and validated the answer. |
| date-audit:46 Jane's Letters | PASS | 4.0 | 10208 | 865 | $0.0015 | The scan read the scene and validated the answer. |
