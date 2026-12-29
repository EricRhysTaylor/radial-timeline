# Model onboarding test vault

A small, original manuscript for testing a model before it enters the catalog, and for catching bugs in the AI features themselves. *The Tidewater Ledger* is a novella of about 8,300 words in 12 scenes, with 15 Save The Cat beat notes, written for this vault. It is unpublished on purpose: a model cannot answer Inquiry from memory, so a corpus the plugin sends broken or cut short shows up as a bad answer.

## What is here

- `vault/The Tidewater Ledger/` — 12 scene notes (managed YAML fields only, Summary and Synopsis empty) and 15 beat notes.
- `answer-key.json` — three faults planted in the prose: two abandoned threads (the Box 14 key; Jonah, who promises to explain the night Elias died and then vanishes) and one continuity error (Elias drowned in March, but scene 8 says August). `tests/model-onboarding-fixture.test.ts` keeps the plants in place and the vault under 10,000 words.

## Live certification (scripted)

```sh
RT_CERT_PROVIDER=google RT_CERT_MODEL=gemini-4-hydrogen npm run certify:features
```

This runs 3 Pulse triplets, Summary and Synopsis on 2 scenes, Gossamer momentum, the Inquiry *Abandoned Threads* question, Date audit and Runtime estimates through the production request builders and validators. It writes `docs/audits/feature-certification/<model>.md` with spend and which planted faults Inquiry found (reported, not gated). It needs the provider's API key.

Set `RT_CERT_FEATURES=summary,runtime` to check Summary refresh, its optional Synopsis and Runtime estimates. Keep the same book and vault as the existing report. Summary and Synopsis must both pass the production parsers. The default Synopsis prompt asks for 30 words and the hover accepts up to 50. Runtime checks novel and audiobook scenes plus a screenplay with a 30-second shot. The estimates must be positive and include the timed shot. Each answer must come from the selected model and report token usage.

To check Date audit alone, set `RT_CERT_FEATURES=date-audit`. Use the same `RT_CERT_BOOK` and `RT_CERT_VAULT` as the previous report to keep earlier results. The scan checks a wrong date with day-only evidence, a scene with no date evidence and a flashback with an exact time. It then reads three scenes from the book. Each answer must come from the selected model and pass the production scan. The three controlled scenes must also match their expected dates and precision.

The small corpus never reaches a long-context price tier (Haiku over 100K, OpenAI over 272K) or book-scale Gossamer, so before a release also run the full Pride & Prejudice book with `RT_CERT_VAULT` and `RT_CERT_BOOK` (see the harness header).

## Model tests in Settings

Use the same task and inputs for each comparison. Results are reviewed observations from the sample, separate from model selection and feature certification. The Settings panel never runs a model. Reuse existing reports first. For any new paid runs, choose the appropriate feature and set a spending cap outside the harness.

| Class | Task | What to check |
| --- | --- | --- |
| Basic | Summaries | Read scene 5 and 9 summaries against four details. Wren promises **most** of the money by June 30. Tobias offers to work. Wren has $64,000 against $120,000. She leaves the offer unsigned. Include both Synopsis calls in the cost. |
| Basic | Pulse links | Use the same 53 saved findings in 11 Pride and Prejudice chapters. Review the first highlighted quotation in manuscript order. Count direct evidence only. Include only linking cost. |
| Basic | Runtime | Count valid estimates for novel, audiobook and screenplay. The screenplay must include the explicit 30-second shot. Completion does not measure timing accuracy. |
| Basic | Date audit | Use the three controlled cases only. Compare both date and precision to the answer key. |
| Advanced | Inquiry | Run the two independent questions below. Count the two abandoned threads and the date conflict separately. Keep each run's own date. |
| Advanced | Pulse | Read the response for scene 6 with scenes 5 and 7. Count a flagged skipped appointment with Jonah and the overlooked brass key separately. Charge just that triplet. |
| Advanced | Gossamer | Count validated momentum scores for the 15 beats. This checks coverage only. |

Record model IDs and run dates in Pacific time. Group calls only from the same test day for the same task and model. Review the finding, cost and corresponding author guidance together. Keep missing tests distinct from stopped requests. The local panel links to independent writing results and describes the documented Mac Studio import only.

### Inquiry comparison

Run each question separately on the unchanged 12 scenes. Use the same model ID and High reasoning for both runs. The commands below are paid calls with the configured provider key. Use a budget guard for paid runs. These flags alone do not cap spending.

```sh
RT_CERT_FEATURES=inquiry RT_INQUIRY_CHECK=threads npm run certify:features
RT_CERT_FEATURES=inquiry RT_INQUIRY_CHECK=continuity npm run certify:features
```

Set `RT_CERT_PROVIDER` and `RT_CERT_MODEL` as above. The two reports in `.gate-logs/inquiry-checks/` include all findings and leave feature certification and Auto untouched. Ordinary certification still runs its usual single Inquiry question.

Review both reports before updating the reviewed figures in `src/ai/certification/modelChecks.ts` and the task guidance in `src/i18n/locales/en.ts`. Record USD costs including cache writes and reasoning. The first question scores only the unresolved key and Jonah's missing meeting. The second asks about conflicting details without naming the fault. Confirm the finding connects the two months to the same drowning. Keyword matches alone are insufficient. Record unfinished answers separately from misses and leave unasked questions untested. Do not publish manuscript excerpts, credentials or local paths.

## By hand in Obsidian

`npm run model-vault:reset` copies the book into `Test Vaults/Obsidian Vault Model Onboarding` beside the repo, replacing everything there except `.obsidian`. `npm run deploy` installs the plugin in it. Set Source path to `The Tidewater Ledger`, choose the model, and run the features from the UI. Reset again before testing the next model.

## Editing the story

Keep the plants. If a change moves one, update `answer-key.json` in the same commit and run `npx vitest run tests/model-onboarding-fixture.test.ts`. A change to the corpus makes earlier certification reports incomparable, so say so in the commit.

### December 21 Claude comparison

The [Opus](../../../docs/audits/feature-certification/claude-opus-5-6.md) and [Sonnet](../../../docs/audits/feature-certification/claude-sonnet-5-6.md) reports compare three runs of one Inquiry prompt against all three planted issues. The time and price columns measure one seven-case suite. Keep those results separate from the earlier two-question Inquiry scores and the manually scored Pulse and Summary samples. The 15-beat Gossamer task is comparable, so its individual case costs also appear in that table. Archived labels do not change model availability.
