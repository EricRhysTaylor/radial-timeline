import { describe, it, expect } from 'vitest';
import {
  ingestMarkdownFolder,
  stripFrontmatter,
  titleFromFileName,
  type MarkdownNote,
  type MarkdownSource,
} from './mdAdapter';

function sourceOf(notes: MarkdownNote[], toc: string | null = null): MarkdownSource {
  return {
    listNotes: async () => notes,
    readToc: async () => toc,
  };
}

function note(fileName: string, over: Partial<MarkdownNote> = {}): MarkdownNote {
  return {
    fileName,
    path: `Book/${fileName}`,
    content: 'plain prose',
    frontmatter: null,
    ...over,
  };
}

describe('stripFrontmatter', () => {
  it('removes a leading YAML block and keeps the body', () => {
    const content = '---\nClass: Scene\nAct: 1\n---\nThe body starts here.';
    expect(stripFrontmatter(content)).toBe('The body starts here.');
  });

  it('leaves no closing fence at the start of the body', () => {
    const content = '---\nClass: Scene\n---\n\nThe body starts here.\n\n---\n\nPart two.';
    expect(stripFrontmatter(content)).toBe('\nThe body starts here.\n\n---\n\nPart two.');
  });

  it('removes an empty properties block', () => {
    expect(stripFrontmatter('---\n---\nThe body starts here.')).toBe('The body starts here.');
  });

  it('returns content unchanged when there is no frontmatter', () => {
    expect(stripFrontmatter('No frontmatter at all.')).toBe('No frontmatter at all.');
  });
});

describe('titleFromFileName', () => {
  it('drops a leading number and the extension', () => {
    expect(titleFromFileName('01 Ithaca.md')).toBe('Ithaca');
    expect(titleFromFileName('12-The Cyclops.md')).toBe('The Cyclops');
    expect(titleFromFileName('Troy.md')).toBe('Troy');
  });
});

describe('ingestMarkdownFolder', () => {
  it('builds a single-chapter model in reading order', async () => {
    const notes = [
      note('02 Troy.md', { content: '---\nSomething: x\n---\nAt Troy.' }),
      note('01 Ithaca.md', { content: 'On Ithaca.', frontmatter: { Storyline: 'Homecoming' } }),
    ];
    const result = await ingestMarkdownFolder(sourceOf(notes), 'Book');
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      const scenes = result.model.chapters[0].scenes;
      expect(scenes.map((s) => s.sourceRef)).toEqual(['Book/01 Ithaca.md', 'Book/02 Troy.md']);
      expect(scenes[0].rawText).toBe('On Ithaca.');
      // Non-canonical frontmatter is carried; drives the custom-field list.
      expect(scenes[0].knownMetadata).toEqual({ Storyline: 'Homecoming' });
      expect(result.model.customFields).toContain('Storyline');
    }
  });

  it('returns needs-order when files are unnumbered and there is no TOC', async () => {
    const notes = [note('Ithaca.md'), note('Troy.md')];
    const result = await ingestMarkdownFolder(sourceOf(notes), 'Book');
    expect(result.kind).toBe('needs-order');
  });

  it('excludes canonical Scene keys from carried metadata and carries a narration mode as Narration', async () => {
    const notes = [
      note('01 A.md', { frontmatter: { Act: 2, Synopsis: 'x', POV: 'first', Mood: 'tense' } }),
    ];
    const result = await ingestMarkdownFolder(sourceOf(notes), 'Book');
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      const meta = result.model.chapters[0].scenes[0].knownMetadata;
      expect(meta).toEqual({ Mood: 'tense', Narration: 'first' });
    }
  });

  it('keeps a writer’s own Narration text untouched, with a narration value under POV beside it', async () => {
    const notes = [
      note('01 A.md', { frontmatter: { Narration: 'Read by Jim Dale', POV: 'first' } }),
      note('02 B.md', { frontmatter: { Narration: 'Read by Jim Dale', POV: 'Watson' } }),
    ];
    const result = await ingestMarkdownFolder(sourceOf(notes), 'Book');
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      const [first, second] = result.model.chapters.flatMap(chapter => chapter.scenes);
      expect(first.knownMetadata).toEqual({ Narration: 'Read by Jim Dale', POV: 'first' });
      expect(second.knownMetadata).toEqual({ Narration: 'Read by Jim Dale' });
    }
  });

  it('never moves a character name into Narration', async () => {
    const notes = [
      note('01 A.md', { frontmatter: { POV: '[[Elizabeth Bennet]]', Mood: 'tense' } }),
      // A Narration the source already had is the writer's own and stays as written.
      note('02 B.md', { frontmatter: { Narration: 'Darcy', POV: 'Darcy' } }),
    ];
    const result = await ingestMarkdownFolder(sourceOf(notes), 'Book');
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      const [first, second] = result.model.chapters.flatMap(chapter => chapter.scenes);
      expect(first.knownMetadata).toEqual({ Mood: 'tense' });
      expect(second.knownMetadata).toEqual({ Narration: 'Darcy' });
    }
  });
});
