# Feature certification — google/gemini-helium

- Generated at: 2026-12-21T21:39:22.893Z
- Corpus: The Tidewater Ledger (tests/fixtures/model-onboarding/vault)
- Result: PASS
- Estimated spend: $0.4727

## Evaluation (2026-12-21): do not promote

Eric asked for this evaluation on 2026-12-21. Gemini Helium was tested against Gemini 4 Hydrogen, the model it would replace.

| The Tidewater Ledger, same day | Gemini Helium | Gemini 4 Hydrogen |
| --- | --- | --- |
| Cases passed | 7/7 | 7/7 |
| Planted faults, three Inquiry runs | 2/3, 2/3, 2/3 | 2/3, 2/3, 2/3 |
| Cost of the seven cases | $0.47 | $0.28 |
| Seconds for the seven cases | 217 | 129 |
| Summary / Synopsis words (target 200 / cap 30) | 290 / 27, 309 / 26 | 257 / 27, 289 / 27 |

- It matches Hydrogen on quality and finds the same two faults every time. Both always miss `death-month`.
- The price per token is the same, but it thinks longer, so the set cost about 66% more and took about 68% longer. Its Summaries run further past the target.
- Policy (model-promotion.md): a swap needs a demonstrably better model. This is not one.
- Live smoke: PASS, HTTP 200. `cacheControl: { mode: 'OFF' }` is accepted. Whether the paid cache write from 2027-01-12 applies to Helium is still not settled.
- Not run: Pride & Prejudice. Google refused every request with HTTP 429, "temporarily rate-limited to prevent exceeding its monthly spending cap". That is an account limit, not a model result.
- Hydrogen has no shutdown date. Test Helium again if Google announces one.
- The run used a temporary catalog entry in a scratch clone (certification only runs on catalog models). It was never committed. The JSON beside this file holds the first Tidewater run.

## The Tidewater Ledger, first run

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:4 A Number That Does Not Answer | PASS | 15.8 | 4941 | 3288 | $0.0321 | Parsed and validated by the production Pulse parser. |
| pulse:6 Sunset Cruise | PASS | 11.4 | 4881 | 2526 | $0.0263 | Parsed and validated by the production Pulse parser. |
| pulse:8 Grounded | PASS | 12.0 | 4823 | 2714 | $0.0276 | Parsed and validated by the production Pulse parser. |
| summary:5 No Sale | PASS | 50.2 | 2706 | 12805 | $0.1001 | Summary 290 words (target 200); Synopsis 27 words (cap 30); both passed the production parsers. |
| summary:9 The Papers on the Desk | PASS | 39.0 | 2622 | 9796 | $0.0774 | Summary 309 words (target 200); Synopsis 26 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 26.6 | 13082 | 6172 | $0.0659 | All 15 beats scored and validated (12 scenes, 7707 words). |
| inquiry:payoff-abandoned-threads | PASS | 62.2 | 14722 | 16176 | $0.1434 | Inquiry returned 8 finding(s) over 12 scenes; verdict and refs passed the production result builder. Planted faults found: 2/3. |
