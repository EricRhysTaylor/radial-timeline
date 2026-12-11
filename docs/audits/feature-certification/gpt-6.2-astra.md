# Feature certification — openai/gpt-6.2-astra

- Generated at: 2026-12-11T18:45:25.093Z
- Corpus: The Tidewater Ledger (/Users/ericrhystaylor/Developer/radial-timeline/.claude/worktrees/keen-shamir-f4f496/tests/fixtures/model-onboarding/vault)
- Result: PASS
- Estimated spend: $0.4117

Planted faults (inquiry:payoff-abandoned-threads; reported, not gated):

- found: box-14-key — Wren finds a brass key tagged "Box 14" hidden in the ledger's back cover and vows to find what it opens. It is mentioned once more and never resolved.
- found: jonah-vanishes — Jonah Marsh, the deckhand, says Elias was not alone the night he died and promises to tell Wren everything on Friday at six. He never appears or is mentioned again, and the meeting never happens.
- found: death-month — Elias drowned in March (scenes 1, 2, 9, 10), but scene 8 calls it "the August night he drowned".

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:4 A Number That Does Not Answer | PASS | 14.4 | 4675 | 624 | $0.0624 | Parsed and validated by the production Pulse parser. |
| pulse:6 Sunset Cruise | PASS | 16.7 | 4642 | 874 | $0.0721 | Parsed and validated by the production Pulse parser. |
| pulse:8 Grounded | PASS | 16.3 | 4581 | 829 | $0.0698 | Parsed and validated by the production Pulse parser. |
| summary:5 No Sale | PASS | 15.7 | 2236 | 371 | $0.0327 | Summary 250 words (target 200); Synopsis 27 words (cap 30); both passed the production parsers. |
| summary:9 The Papers on the Desk | PASS | 16.7 | 2154 | 355 | $0.0314 | Summary 241 words (target 200); Synopsis 29 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 30.1 | 12005 | 1178 | $0.0531 | All 15 beats scored and validated (12 scenes, 7707 words). |
| inquiry:payoff-abandoned-threads | PASS | 45.5 | 13335 | 2118 | $0.0902 | Inquiry returned 8 finding(s) over 12 scenes; verdict and refs passed the production result builder. Planted faults found: 3/3. |
