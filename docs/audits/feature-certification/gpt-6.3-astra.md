# Feature certification — openai/gpt-6.3-astra

- Generated at: 2026-12-14T16:30:44.256Z
- Corpus: The Tidewater Ledger (/Users/ericrhystaylor/Developer/radial-timeline/tests/fixtures/model-onboarding/vault)
- Result: PASS
- Estimated spend: $0.6709

## Onboarding decision (2026-12-14): not promoted

- Live smoke (`npm run smoke-model -- --provider openai --model gpt-6.3-astra`): PASS, HTTP 200 with the profile-driven request.
- Feature certification: 7/7 cases passed the production parsers.
- Planted faults: 2/3. It missed `death-month`. GPT-6.2 Astra found all 3 on 2026-12-11.
- The promotion bar for this swap was 7/7 with 3/3 planted faults (Eric's approval, Decision Queue card MODEL-2026-12-14). GPT-6.3 Astra did not meet it.
- Result: the catalog is unchanged. GPT-6.2 Astra stays on the OpenAI pro channel.
- The run used a temporary local catalog entry for `gpt-6.3-astra` (the certification only runs on catalog models). That entry was reverted and never committed.

Planted faults (inquiry:payoff-abandoned-threads; reported, not gated):

- found: box-14-key — Wren finds a brass key tagged "Box 14" hidden in the ledger's back cover and vows to find what it opens. It is mentioned once more and never resolved.
- found: jonah-vanishes — Jonah Marsh, the deckhand, says Elias was not alone the night he died and promises to tell Wren everything on Friday at six. He never appears or is mentioned again, and the meeting never happens.
- missed: death-month — Elias drowned in March (scenes 1, 2, 9, 10), but scene 8 calls it "the August night he drowned".

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:4 A Number That Does Not Answer | PASS | 9.7 | 4138 | 462 | $0.0516 | Parsed and validated by the production Pulse parser. |
| pulse:6 Sunset Cruise | PASS | 10.5 | 4105 | 432 | $0.0501 | Parsed and validated by the production Pulse parser. |
| pulse:8 Grounded | PASS | 9.2 | 4044 | 432 | $0.0496 | Parsed and validated by the production Pulse parser. |
| summary:5 No Sale | PASS | 10.5 | 2180 | 333 | $0.0308 | Summary 222 words (target 200); Synopsis 26 words (cap 30); both passed the production parsers. |
| summary:9 The Papers on the Desk | PASS | 7.6 | 2116 | 331 | $0.0302 | Summary 224 words (target 200); Synopsis 24 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 18.4 | 11951 | 825 | $0.1522 | All 15 beats scored and validated (12 scenes, 7707 words). |
| inquiry:payoff-abandoned-threads | PASS | 61.2 | 13245 | 4350 | $0.3064 | Inquiry returned 9 finding(s) over 12 scenes; verdict and refs passed the production result builder. Planted faults found: 2/3. |
