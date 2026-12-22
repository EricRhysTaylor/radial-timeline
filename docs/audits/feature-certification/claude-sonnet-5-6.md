# Feature certification — anthropic/claude-sonnet-5-6

- Generated at: 2026-12-21T21:41:43.034Z
- Corpus: The Tidewater Ledger (tests/fixtures/model-onboarding/vault)
- Result: PASS
- Estimated spend: $0.3962

## Evaluation (2026-12-21): promoted

Released 2026-12-21. Tested against Claude Sonnet 5.5, the model it would replace. Sonnet has no one-back slot, so Sonnet 5.5 would retire.

| The Tidewater Ledger, same day | Claude Sonnet 5.6 | Claude Sonnet 5.5 |
| --- | --- | --- |
| Cases passed | 7/7 | 7/7 |
| Planted faults, three Inquiry runs | 3/3, 3/3, 3/3 | 3/3, 2/3, 2/3 |
| Cost of the seven cases | $0.40 | $0.29 |
| Seconds for the seven cases | 122 | 66 |
| Summary / Synopsis words (target 200 / cap 30) | 288 / 28, 297 / 27 | 325 / 39, 315 / 35 |

- Better Inquiry: it found all three planted faults in every run. Sonnet 5.5 missed `death-month` in two of three.
- Its Synopses stayed under the 30-word cap. Sonnet 5.5's ran to 39 and 35 words.
- It costs more per run at the same price per token, because it thinks longer, and it is slower.
- Pride & Prejudice: 7/7. No refusals in any run.
- Live smoke: PASS, HTTP 200, with the Sonnet 5.5 request shape.
- **Schema stop:** both 5.6 models can end with `stop_reason: "schema_enforcement_failed"` (HTTP 200) when output never matches the schema. `aiClient` refuses that answer on the stop reason alone, even if its JSON passes the full schema check: it is asked again once (small requests) or rejected; `aiClient.schemaStop.test.ts` holds that. It did not happen in these runs. Sonnet 5.6 is not a Covered Model.
- Eric approved the promotion on 2026-12-21. Sonnet 5.5 retires.
- The run used a temporary catalog entry in a scratch clone (certification only runs on catalog models). It was never committed. The JSON beside this file holds the first Tidewater run.

## The Tidewater Ledger, first run

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:4 A Number That Does Not Answer | PASS | 13.5 | 7059 | 1941 | $0.0335 | Parsed and validated by the production Pulse parser. |
| pulse:6 Sunset Cruise | PASS | 14.0 | 7085 | 1877 | $0.0329 | Parsed and validated by the production Pulse parser. |
| pulse:8 Grounded | PASS | 12.5 | 7041 | 1759 | $0.0317 | Parsed and validated by the production Pulse parser. |
| summary:5 No Sale | PASS | 7.5 | 3847 | 1022 | $0.0179 | Summary 288 words (target 200); Synopsis 28 words (cap 30); both passed the production parsers. |
| summary:9 The Papers on the Desk | PASS | 8.0 | 3811 | 1060 | $0.0182 | Summary 297 words (target 200); Synopsis 27 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 15.3 | 18547 | 2137 | $0.0951 | All 15 beats scored and validated (12 scenes, 7707 words). |
| inquiry:payoff-abandoned-threads | PASS | 51.5 | 20986 | 8303 | $0.1669 | Inquiry returned 10 finding(s) over 12 scenes; verdict and refs passed the production result builder. Planted faults found: 3/3. |

## Pride & Prejudice, full book

Estimated spend: $2.2081

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:16 Wickham's Story | PASS | 7.3 | 15719 | 1093 | $0.0424 | Parsed and validated by the production Pulse parser. |
| pulse:30 Bingley Returns | PASS | 6.9 | 13418 | 984 | $0.0367 | Parsed and validated by the production Pulse parser. |
| pulse:44 Invitation and Visit | PASS | 9.7 | 20448 | 1420 | $0.0551 | Parsed and validated by the production Pulse parser. |
| summary:21 Bingleys Depart | PASS | 6.9 | 6507 | 996 | $0.0230 | Summary 252 words (target 200); Synopsis 26 words (cap 30); both passed the production parsers. |
| summary:41 Lydia Invited to Brighton | PASS | 7.0 | 7209 | 998 | $0.0244 | Summary 262 words (target 200); Synopsis 26 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 15.2 | 239678 | 2139 | $0.9796 | All 15 beats scored and validated (61 scenes, 121693 words). |
| inquiry:payoff-abandoned-threads | PASS | 43.1 | 245067 | 6682 | $1.0470 | Inquiry returned 8 finding(s) over 61 scenes; verdict and refs passed the production result builder. |
