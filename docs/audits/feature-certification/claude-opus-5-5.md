# Feature certification — anthropic/claude-opus-5-5

- Generated at: 2026-12-19T22:02:16.137Z
- Corpus: Pride & Prejudice (/Users/ericrhystaylor/Documents/Radial Timeline LLC/Plugin/Test Vaults/Obsidian Vault AI Certification)
- Result: PASS
- Estimated spend: $4.3576

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:16 Wickham's Story | PASS | 10.2 | 15537 | 869 | $0.0795 | Parsed and validated by the production Pulse parser. |
| pulse:30 Bingley Returns | PASS | 9.4 | 13236 | 972 | $0.0724 | Parsed and validated by the production Pulse parser. |
| pulse:44 Invitation and Visit | PASS | 9.9 | 20266 | 949 | $0.1000 | Parsed and validated by the production Pulse parser. |
| gossamer:momentum | PASS | 24.1 | 239579 | 2042 | $1.9565 | All 15 beats scored and validated (61 scenes, 121693 words). |
| inquiry:payoff-abandoned-threads | PASS | 91.9 | 244866 | 9522 | $2.1492 | Inquiry returned 11 finding(s) over 61 scenes; verdict and refs passed the production result builder. |
