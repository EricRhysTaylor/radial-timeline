# Feature certification — openai/gpt-6.2-sol

- Generated at: 2026-12-11T18:44:46.592Z
- Corpus: The Tidewater Ledger (/Users/ericrhystaylor/Developer/radial-timeline/.claude/worktrees/keen-shamir-f4f496/tests/fixtures/model-onboarding/vault)
- Result: PASS
- Estimated spend: $0.1062

Planted faults (inquiry:payoff-abandoned-threads; reported, not gated):

- found: box-14-key — Wren finds a brass key tagged "Box 14" hidden in the ledger's back cover and vows to find what it opens. It is mentioned once more and never resolved.
- found: jonah-vanishes — Jonah Marsh, the deckhand, says Elias was not alone the night he died and promises to tell Wren everything on Friday at six. He never appears or is mentioned again, and the meeting never happens.
- found: death-month — Elias drowned in March (scenes 1, 2, 9, 10), but scene 8 calls it "the August night he drowned".

| Case | Result | Seconds | Input tok | Output tok | Cost | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pulse:4 A Number That Does Not Answer | PASS | 13.2 | 4675 | 828 | $0.0176 | Parsed and validated by the production Pulse parser. |
| pulse:6 Sunset Cruise | PASS | 13.7 | 4642 | 888 | $0.0182 | Parsed and validated by the production Pulse parser. |
| pulse:8 Grounded | PASS | 13.5 | 4581 | 891 | $0.0181 | Parsed and validated by the production Pulse parser. |
| summary:5 No Sale | PASS | 8.2 | 2222 | 354 | $0.0080 | Summary 246 words (target 200); Synopsis 25 words (cap 30); both passed the production parsers. |
| summary:9 The Papers on the Desk | PASS | 7.4 | 2150 | 355 | $0.0078 | Summary 235 words (target 200); Synopsis 29 words (cap 30); both passed the production parsers. |
| gossamer:momentum | PASS | 19.1 | 12005 | 1071 | $0.0122 | All 15 beats scored and validated (12 scenes, 7707 words). |
| inquiry:payoff-abandoned-threads | PASS | 42.0 | 13335 | 2295 | $0.0243 | Inquiry returned 6 finding(s) over 12 scenes; verdict and refs passed the production result builder. Planted faults found: 3/3. |
