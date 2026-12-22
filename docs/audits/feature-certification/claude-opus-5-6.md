# Feature certification — anthropic/claude-opus-5-6

- Generated at: 2026-12-21T21:37:20.959Z
- Corpus: The Tidewater Ledger (tests/fixtures/model-onboarding/vault)
- Result: PASS
- Estimated spend: $0.6562

## Evaluation (2026-12-21): promoted

Released 2026-12-21. Tested against Claude Opus 5.5, the model it would replace as current. Opus 5.5 would become the one-back model and Opus 5 would retire.

| The Tidewater Ledger, same day | Claude Opus 5.6 | Claude Opus 5.5 |
| --- | --- | --- |
| Cases passed | 7/7 | 7/7 |
| Planted faults, three Inquiry runs | 3/3, 3/3, 3/3 | 3/3, 3/3, 3/3 |
| Cost of the seven cases | $0.66 | $0.69 |
| Seconds for the seven cases | 95 | 133 |
| Summary / Synopsis words (target 200 / cap 30) | 311 / 31, 299 / 30 | 322 / 32, 323 / 33 |

- Same quality on the planted faults. It was faster, at the same price per token, and its Synopses stayed closer to the cap. The gain is modest, from one full run each.
- In the one Pulse sample compared by hand (scene 8), Opus 5.5 flagged the August/March contradiction and Opus 5.6 did not. Inquiry on 5.6 caught it all three times.
- Pride & Prejudice: 7/7. No refusals in any run.
- Live smoke: PASS, HTTP 200, with the Opus 5.5 request shape.
- **Schema stop:** both 5.6 models can end with `stop_reason: "schema_enforcement_failed"` (HTTP 200) when output never matches the schema. `aiClient` refuses that answer on the stop reason alone, even if its JSON passes the full schema check: it is asked again once (small requests) or rejected; `aiClient.schemaStop.test.ts` holds that. It did not happen in these runs.
- **Data retention:** Opus 5.6 is a Covered Model, so it needs 30-day retention. Anthropic says an organization on standard retention already meets this. An author whose Anthropic organization has a zero-retention agreement can get a 400 and would need Opus 5.5.
- Eric approved the promotion on 2026-12-21. Opus 5.5 is now the one-back model and Opus 5 retires.
- The run used a temporary catalog entry in a scratch clone (certification only runs on catalog models). It was never committed. The JSON beside this file holds the first Tidewater run.

## The Tidewater Ledger, first run

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:4 A Number That Does Not Answer | PASS | 8.3 | 7059 | 917 | $0.0466 | Parsed and validated by the production Pulse parser. |
| pulse:6 Sunset Cruise | PASS | 7.8 | 7085 | 904 | $0.0464 | Parsed and validated by the production Pulse parser. |
| pulse:8 Grounded | PASS | 8.3 | 7041 | 929 | $0.0467 | Parsed and validated by the production Pulse parser. |
| summary:5 No Sale | PASS | 6.0 | 3879 | 643 | $0.0284 | Summary 311 words (target 200); Synopsis 31 words (cap 30); both passed the production parsers. |
| summary:9 The Papers on the Desk | PASS | 6.1 | 3819 | 652 | $0.0283 | Summary 299 words (target 200); Synopsis 30 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 13.2 | 18547 | 1503 | $0.1774 | All 15 beats scored and validated (12 scenes, 7707 words). |
| inquiry:payoff-abandoned-threads | PASS | 45.5 | 20986 | 5728 | $0.2823 | Inquiry returned 9 finding(s) over 12 scenes; verdict and refs passed the production result builder. Planted faults found: 3/3. |

## Pride & Prejudice, full book

Estimated spend: $4.4044

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:16 Wickham's Story | PASS | 8.3 | 15719 | 970 | $0.0823 | Parsed and validated by the production Pulse parser. |
| pulse:30 Bingley Returns | PASS | 7.7 | 13418 | 935 | $0.0724 | Parsed and validated by the production Pulse parser. |
| pulse:44 Invitation and Visit | PASS | 8.3 | 20448 | 968 | $0.1012 | Parsed and validated by the production Pulse parser. |
| summary:21 Bingleys Depart | PASS | 6.5 | 6599 | 770 | $0.0418 | Summary 297 words (target 200); Synopsis 29 words (cap 30); both passed the production parsers. |
| summary:41 Lydia Invited to Brighton | PASS | 6.3 | 7227 | 764 | $0.0442 | Summary 281 words (target 200); Synopsis 28 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 12.3 | 239678 | 1471 | $1.9458 | All 15 beats scored and validated (61 scenes, 121693 words). |
| inquiry:payoff-abandoned-threads | PASS | 59.7 | 245067 | 7820 | $2.1168 | Inquiry returned 12 finding(s) over 61 scenes; verdict and refs passed the production result builder. |
