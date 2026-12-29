/*
 * AI Summary & Synopsis Prompt Builders
 * Summary = factual record of scene events at the chosen length
 * Synopsis = concise, skimmable navigation text (strict max word cap)
 */

import { SYNOPSIS_CONTENT_RULE } from '../../utils/synopsisContent';

const SYNOPSIS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    "synopsis": {
      type: "string",
      description: `Concise scene synopsis for navigation and hovers (strict word cap). ${SYNOPSIS_CONTENT_RULE}`
    }
  },
  required: ["synopsis"]
};

function summaryLength(targetWords: number): string {
  const minimum = Math.max(1, Math.round(targetWords * 0.9));
  return `For a full scene, aim for ${minimum} to ${targetWords} words. Write at most ${targetWords} words.`;
}

export function getSummaryJsonSchema(targetWords = 200) {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      summary: { type: 'string', description: `Factual account of scene events. ${summaryLength(targetWords)}` }
    },
    required: ['summary']
  };
}

export function getSynopsisJsonSchema() {
  return SYNOPSIS_JSON_SCHEMA;
}

export function getSummarySystemPrompt(): string {
  return `You are a precise, neutral summarizer for fiction manuscripts. Your goal is to generate concise, factual summaries of scene events within the requested word limit. Do not critique, do not improve the prose, and do not use flowery language.`;
}

export function buildSummaryPrompt(
  sceneBody: string,
  sceneNumber: string,
  targetWords: number = 200,
  extraInstructions?: string
): string {
  const instructions = extraInstructions ? extraInstructions.trim() + '\n\n' : '';
  return `${instructions}Write a neutral, factual summary of this scene in chronological order.
${summaryLength(targetWords)} This limit covers the entire summary, across all paragraphs.
Prioritize who did what, the decisions they made and what changed as a result. Keep names and important causes clear.
Omit minor details, repeated events, commentary and critique. A short scene can have a shorter summary.
Before returning the answer, check the word count and shorten it if needed. Finish with a complete sentence.
Return only a JSON object with one string field named "summary". Do not include a word count or markdown.

Scene ${sceneNumber}:
${sceneBody || 'N/A'}
`;
}

/**
 * Build a prompt for generating a short Synopsis with a strict word cap.
 * Synopsis is concise, skimmable navigation text for hovers and outlines.
 */
export function buildSynopsisPrompt(
  sceneBody: string,
  sceneNumber: string,
  maxWords: number = 30,
  extraInstructions?: string
): string {
  let instructions = extraInstructions ? extraInstructions.trim() + '\n\n' : '';
  // Models aiming at the cap land a word or two over it; aiming below it
  // keeps them under.
  const aimWords = Math.max(1, Math.round(maxWords * 5 / 6));

  return `${instructions}Read the scene below and write a concise synopsis (brief summary).
Return ONLY valid JSON matching this structure:

{
  "synopsis": "Short factual synopsis of the scene."
}

Rules:
1. FOCUS: Purely factual summary of the main event(s) in the scene.
2. LENGTH: Aim for about ${aimWords} words. Never more than ${maxWords}.
3. TONE: Neutral, objective, concise. No flowery prose.
4. CONTENT: Capture the key action or turning point. Prefer one compact paragraph. Do NOT include analysis or "The scene is about...".
5. SCHEDULING: ${SYNOPSIS_CONTENT_RULE}
6. FORMAT: Output ONLY valid JSON. No markdown fencing around the JSON.

Scene ${sceneNumber}:
${sceneBody || 'N/A'}
`;
}
