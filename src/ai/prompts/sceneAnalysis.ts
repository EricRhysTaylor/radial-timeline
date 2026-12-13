/*
 * AI Scene Analysis Prompt Builder
 * This analyzes scene performance, not story beats (timeline slices)
 */

/** One list of pulse points: a title, a sign and a comment each. */
function pulseFindingsSchema(description: string) {
  return {
    type: "array",
    description,
    items: {
      type: "object",
      additionalProperties: false,
      properties: {
        title: { type: "string", description: "Short pulse point title" },
        sign: { type: "string", enum: ["+", "-", "?"], description: "Positive, negative or neutral" },
        comment: { type: "string", description: "Editorial comment (max 10 words)" }
      },
      required: ["title", "sign", "comment"]
    }
  };
}

/**
 * The Pulse answer. The scene's A/B/C grade has its own property, so a letter
 * can never stand where a sign belongs: the schema check rejects it and the
 * AI client retries.
 */
const SCENE_ANALYSIS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    previousSceneAnalysis: pulseFindingsSchema("How the previous scene sets up the current scene"),
    currentSceneAnalysis: pulseFindingsSchema("Pulse points on the current scene itself"),
    nextSceneAnalysis: pulseFindingsSchema("How the next scene builds on the current scene"),
    sceneGrade: { type: "string", enum: ["A", "B", "C"], description: "Overall quality of the current scene" },
    improvement: { type: "string", description: "How to improve the current scene (max 15 words)" }
  },
  required: ["previousSceneAnalysis", "currentSceneAnalysis", "nextSceneAnalysis", "sceneGrade", "improvement"]
};

export function getSceneAnalysisJsonSchema() {
  return SCENE_ANALYSIS_JSON_SCHEMA;
}

export function getSceneAnalysisSystemPrompt(): string {
  return `You are Radial Timeline's scene-analysis assistant.`;
}

export interface SceneAnalysisPromptScene {
  body: string;
  /** null for a scene whose note has no number. */
  sceneNumber: number | null;
  sceneNumberLabel?: string | null;
}

/** The scenes of one Pulse request; prev or next is null at the manuscript's edges. */
export interface SceneAnalysisPromptScenes {
  prev: SceneAnalysisPromptScene | null;
  current: SceneAnalysisPromptScene;
  next: SceneAnalysisPromptScene | null;
}

const EXAMPLE_PREVIOUS = [
  { title: "First-rescue echo", sign: "+", comment: "A supporting character's choice parallels the protagonist's later desperation" },
  { title: "Implant mystery", sign: "?", comment: "Tech anomalies foreshadow later biological puzzles" }
];
const EXAMPLE_CURRENT = [
  { title: "Harsh environment pressure", sign: "+", comment: "Strongly escalates physical and emotional stakes" },
  { title: "Repeated survival beats", sign: "-", comment: "The third setback adds little new tension" }
];
const EXAMPLE_NEXT = [
  { title: "Tech–bio tension", sign: "+", comment: "Survival biology echoes earlier genetic stakes" },
  { title: "Trust and secrecy", sign: "+", comment: "The protagonist's reliance reflects earlier disclosure themes" }
];

/** The example answer for these scenes: a list is empty exactly when its scene is absent. */
function exampleAnswer(scenes: SceneAnalysisPromptScenes): string {
  return JSON.stringify({
    previousSceneAnalysis: scenes.prev ? EXAMPLE_PREVIOUS : [],
    currentSceneAnalysis: EXAMPLE_CURRENT,
    nextSceneAnalysis: scenes.next ? EXAMPLE_NEXT : [],
    sceneGrade: "B",
    improvement: "Tighten pacing and reduce repetition in survival beats"
  }, null, 2);
}

function taskSentence(scenes: SceneAnalysisPromptScenes): string {
  if (scenes.prev && scenes.next) {
    return 'Generate concise narrative pulse points for the three scenes below, from the perspective of the current scene, showing its connections to the previous and next scenes.';
  }
  if (scenes.next) return 'Evaluate the current scene below, the first scene, in the context of the next scene.';
  if (scenes.prev) return 'Evaluate the current scene below, the last scene, in the context of the previous scene.';
  return 'Evaluate the single scene below.';
}

function sceneSection(role: 'Previous' | 'Current' | 'Next', scene: SceneAnalysisPromptScene): string {
  const num = scene.sceneNumberLabel ?? scene.sceneNumber;
  const heading = num === null ? `${role} scene:` : `${role} scene (${num}):`;
  return `${heading}\n${scene.body || 'N/A'}\n`;
}

/**
 * The Pulse prompt: one template for every position in the manuscript. A
 * missing neighbor changes only the task sentence, that list's rule and the
 * example, so the grade and the signs are always explained the same way.
 */
export function buildSceneAnalysisPrompt(scenes: SceneAnalysisPromptScenes, contextPrompt?: string): string {
  const contextPrefix = contextPrompt?.trim()
    ? `${contextPrompt.trim()}\n\n`
    : 'You are a developmental editor for fiction.\n\n';

  const rules = [
    'Output ONLY valid JSON. No markdown code blocks (no ```json), no preamble, no commentary.',
    scenes.prev
      ? 'previousSceneAnalysis: 4-6 pulse points on how the previous scene sets up the current scene.'
      : 'There is no previous scene: previousSceneAnalysis must be an empty array.',
    'currentSceneAnalysis: 4-6 pulse points on the current scene itself.',
    scenes.next
      ? 'nextSceneAnalysis: 4-6 pulse points on how the next scene builds on the current scene.'
      : 'There is no next scene: nextSceneAnalysis must be an empty array.',
    'sign rates each pulse point: "+" positive (a strength or strong connection), "-" negative (a weakness or weak connection), "?" neutral.',
    'sceneGrade is the overall quality of the current scene: A = nearly perfect, C = needs improvement.',
    'improvement: instructions on how to improve the current scene (max 15 words).',
    'Keep each title to a few words and each comment concise (max 10 words).'
  ];

  const sections = [
    scenes.prev ? sceneSection('Previous', scenes.prev) : null,
    sceneSection('Current', scenes.current),
    scenes.next ? sceneSection('Next', scenes.next) : null
  ].filter((section): section is string => section !== null);

  return `${contextPrefix}${taskSentence(scenes)} Return ONLY valid JSON.

Rules:
${rules.map(rule => `- ${rule}`).join('\n')}

Example of valid JSON (do not copy verbatim; adapt to the scenes below):
${exampleAnswer(scenes)}

${sections.join('\n')}`;
}
