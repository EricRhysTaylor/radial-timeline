import { describe, it, expect } from 'vitest';
import {
  extractPlainText,
  trimGutenbergBoilerplate,
  htmlToText,
  isDivisionHeading,
  normalizeHeading,
  detectDivisions,
  ingestSingleFile,
} from './singleFileAdapter';

describe('isDivisionHeading', () => {
  it('matches standalone book/chapter headings, not prose', () => {
    expect(isDivisionHeading('BOOK I.')).toBe(true);
    expect(isDivisionHeading('CHAPTER 12')).toBe(true);
    expect(isDivisionHeading('Chapter One')).toBe(true);
    expect(isDivisionHeading('## Part 3')).toBe(true);
    expect(isDivisionHeading('the removal to Book i., 1-79, was the only')).toBe(false);
    expect(isDivisionHeading('Tell me, O Muse, of that ingenious hero.')).toBe(false);
  });
});

describe('normalizeHeading', () => {
  it('title-cases but keeps Roman numerals uppercase', () => {
    expect(normalizeHeading('BOOK IV.')).toBe('Book IV');
    expect(normalizeHeading('CHAPTER ONE')).toBe('Chapter One');
    expect(normalizeHeading('### Part 2')).toBe('Part 2');
  });
});

describe('detectDivisions', () => {
  it('keeps repeated canto numbers within their parent books, including proems', () => {
    const divisions = detectDivisions([
      'BOOK I.', '', 'First proem.', '', 'CANTO I.', '', 'First quest.',
      '', 'CANTO II.', '', 'Second encounter.', '', 'BOOK II.', '',
      'Second proem.', '', 'CANTO I.', '', 'Another quest.',
    ].join('\n'));
    expect(divisions).toEqual([
      { title: 'Book I', body: 'First proem.' },
      { title: 'Book I — Canto I', body: 'First quest.' },
      { title: 'Book I — Canto II', body: 'Second encounter.' },
      { title: 'Book II', body: 'Second proem.' },
      { title: 'Book II — Canto I', body: 'Another quest.' },
    ]);
  });

  it('removes contents duplicates using the full division path', () => {
    const divisions = detectDivisions('BOOK I.\nCANTO I.\nContents.\nBOOK II.\nCANTO I.\nPreface.\nBOOK I.\nCANTO I.\nOne.\nBOOK II.\nCANTO I.\nTwo.');
    expect(divisions.map((division) => division.body)).toEqual(['One.', 'Two.']);
  });

  it('recognizes abbreviated canto headings without treating stanza numbers as headings', () => {
    const divisions = detectDivisions('BOOK I.\nCant. IIII.\n\ni\n\nVerse.\n\nii\n\nMore verse.');
    expect(divisions).toEqual([{ title: 'Book I — Canto IIII', body: 'i\n\nVerse.\n\nii\n\nMore verse.' }]);
  });

  it('splits on headings and drops pre-first-heading front matter', () => {
    const text = [
      'Translator preface and table of contents.',
      '',
      'BOOK I.',
      '',
      'THE GODS IN COUNCIL.',
      '',
      'Tell me, O Muse.',
      '',
      'BOOK II.',
      '',
      'Now when the child of morning appeared.',
    ].join('\n');
    const divisions = detectDivisions(text);
    expect(divisions.map((d) => d.title)).toEqual(['Book I', 'Book II']);
    expect(divisions[0].body).toContain('THE GODS IN COUNCIL.');
    expect(divisions[0].body).toContain('Tell me, O Muse.');
    expect(divisions[0].body).not.toContain('Translator preface');
    expect(divisions[1].body).toBe('Now when the child of morning appeared.');
  });

  it('returns one undivided division when there are no headings', () => {
    const divisions = detectDivisions('Just one continuous run of prose.\n\nMore prose.');
    expect(divisions).toHaveLength(1);
    expect(divisions[0].title).toBeNull();
    expect(divisions[0].body).toContain('one continuous run');
  });
});

describe('detectDivisions keeps every chapter that shares a heading', () => {
  it('keeps both chapters named for the same character, in order', () => {
    expect(detectDivisions('# Jo\n\nFirst Jo.\n\n# Ann\n\nAnn.\n\n# Jo\n\nSecond Jo.')).toEqual([
      { title: 'Jo', body: 'First Jo.' },
      { title: 'Ann', body: 'Ann.' },
      { title: 'Jo', body: 'Second Jo.' },
    ]);
  });

  it('keeps chapters whose numbers restart in each volume', () => {
    const volume = (n: number) => `VOLUME ${n}\n\nCHAPTER I.\n\nFirst of ${n}.\n\nCHAPTER II.\n\nSecond of ${n}.`;
    const bodies = detectDivisions([1, 2, 3].map(volume).join('\n\n')).map((division) => division.body).join('\n');
    for (const n of [1, 2, 3]) {
      expect(bodies).toContain(`First of ${n}.`);
      expect(bodies).toContain(`Second of ${n}.`);
    }
  });

  it('keeps the chapter names when an unwritten first chapter shares its number with a later part', () => {
    const text = 'Chapter One\n\nChapter Two\n\nRain fell.\n\nChapter One\n\nSun rose.\n\nChapter Two\n\nSnow came.';
    expect(detectDivisions(text)).toEqual([
      { title: 'Chapter Two', body: 'Rain fell.' },
      { title: 'Chapter One', body: 'Sun rose.' },
      { title: 'Chapter Two', body: 'Snow came.' },
    ]);
  });

  it('keeps a written chapter under its own name when the chapters before it are empty', () => {
    const text = '# Anna\n\n# Ben\n\n# Cass\n\nShe ran\n\n# Anna\n\nAnna slept.\n\n# Ben\n\nBen woke.\n\n# Cass\n\nCass hid.';
    expect(detectDivisions(text)[0]).toEqual({ title: 'Cass', body: 'She ran' });
  });

  it('keeps a one-line chapter even when its later namesake opens with the same line', () => {
    const text = '# Jo\n\nThe clock ticked.\n\n# Ann\n\nAnn slept.\n\n# Jo\n\nThe clock ticked.\n\nThen it stopped.';
    expect(detectDivisions(text).map((division) => division.title)).toEqual(['Jo', 'Ann', 'Jo']);
  });

  it('keeps a one-line chapter whose later namesake is empty, though another chapter opens with that line', () => {
    expect(detectDivisions('# Jo\n\nRun!\n\n# Ann\n\n# Jo\n\n# Ann\n\nRun!\n\nThey were coming.')).toEqual([
      { title: 'Jo', body: 'Run!' },
      { title: 'Ann', body: 'Run!\n\nThey were coming.' },
    ]);
  });

  it.each(['It was raining.', 'She ran'])('keeps a written third chapter after two empty ones when the numbers restart: %s', (line) => {
    const start = `Chapter 1\n\nChapter 2\n\nChapter 3\n\n${line}\n\nChapter 1\n\nSun rose.\n\nChapter 2\n\nSnow came.\n\nChapter 3`;
    expect(detectDivisions(start)[0]).toEqual({ title: 'Chapter 3', body: line });
    expect(detectDivisions(`${start}\n\nWind blew.`)[0]).toEqual({ title: 'Chapter 3', body: line });
  });

  it('keeps a written book whose empty namesake has chapters that open with its lines', () => {
    const text = 'BOOK I\n\nRun!\n\nHide!\n\nBOOK I\n\nChapter 1\n\nRun!\n\nChapter 2\n\nHide!\n\nThey were coming.';
    expect(detectDivisions(text)[0]).toEqual({ title: 'Book I', body: 'Run!\n\nHide!' });
  });

  it('never drops the last written chapter of a heading, whatever the file looks like', () => {
    const lines = ['BOOK I', 'BOOK II', 'CHAPTER I.', 'CHAPTER II.', 'CHAPTER III.', '# Jo', '# Ann', 'CONTENTS', 'PREFACE', 'Run!', 'THE HARBOR.', 'She ran', 'The boats were out.', '12', '---'];
    let seed = 7;
    const next = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    for (let run = 0; run < 3000; run += 1) {
      // A mark in every other prose line tells apart chapters that would read the same.
      const text = Array.from({ length: 4 + next(16) }, (_, i) => {
        const line = lines[next(lines.length)];
        return isDivisionHeading(line) || next(2) === 0 ? line : `${line} m${i}`;
      }).join('\n\n');
      const kept = detectDivisions(text);
      const written = new Map<string, string>();
      const path: Array<{ level: number; title: string }> = [];
      for (const part of text.split(/\n\n(?=BOOK|CHAPTER|# )/)) {
        const [heading, ...body] = part.split('\n\n');
        if (!isDivisionHeading(heading)) continue;
        const level = /^#/.test(heading) ? 1 : /^BOOK/.test(heading) ? 2 : 3;
        while (path.length > 0 && path[path.length - 1].level >= level) path.pop();
        path.push({ level, title: normalizeHeading(heading) });
        if (body.length > 0) written.set(path.map(({ title }) => title).join(' — '), body.join('\n\n'));
      }
      for (const [title, body] of written) expect(kept).toContainEqual({ title, body });
    }
  });

  it('reads a very long run of tabs or dots quickly', () => {
    const run = `a${'\t'.repeat(30000)}b\n${'. '.repeat(30000)}c`;
    const started = performance.now();
    detectDivisions(`${run}\n\nChapter One\n\n${run}\n\nChapter Two\n\n${run}\n\nChapter One\n\nRain.\n\nChapter Two\n\nSun.`);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('a contents list', () => {
  const text = [
    'CHAPTER I.', 'THE HARBOR.', 'The boats were out.',
    'CHAPTER II.', 'THE STORM.', 'The boats came back.',
    'CHAPTER III.', 'THE CALM.', 'Nobody spoke.',
  ];
  const lists = [
    ['bare headings', ['CHAPTER I.', 'CHAPTER II.', 'CHAPTER III.']],
    ['chapter titles', ['CHAPTER I.', 'THE HARBOR.', 'CHAPTER II.', 'THE STORM.', 'CHAPTER III.', 'THE CALM.']],
    ['titles that wrap', ['CHAPTER I.', 'THE\nHARBOR.', 'CHAPTER II.', 'THE STORM.', 'CHAPTER III.', 'THE CALM.']],
    ['page numbers', ['CHAPTER I.', '1', 'CHAPTER II.', '20', 'CHAPTER III.', '41']],
    ['titles on the heading line', ['CHAPTER I. THE HARBOR.', 'CHAPTER II. THE STORM.', 'CHAPTER III. THE CALM.']],
  ] as const;

  it.each(lists)('of %s is dropped, with or without a preface after it', (_name, list) => {
    for (const preface of [[], ['PREFACE', 'I wrote this at sea.']]) {
      const scenes = ingestSingleFile('tale.txt', ['A TALE', 'By A. Writer', 'CONTENTS', ...list, ...preface, ...text].join('\n\n')).chapters[0].scenes;
      expect(scenes.map((scene) => [scene.title, scene.rawText])).toEqual([
        ['Chapter I', 'THE HARBOR.\n\nThe boats were out.'],
        ['Chapter II', 'THE STORM.\n\nThe boats came back.'],
        ['Chapter III', 'THE CALM.\n\nNobody spoke.'],
      ]);
    }
  });

  it('of two chapters is dropped when it is labelled', () => {
    const list = ['CONTENTS', 'CHAPTER I.', 'THE HARBOR.', 'CHAPTER II.', 'THE STORM.', 'PREFACE', 'I wrote this at sea.'];
    expect(detectDivisions([...list, ...text.slice(0, 6)].join('\n\n')).map((division) => division.title)).toEqual(['Chapter I', 'Chapter II']);
  });

  it('that names a part and lists its chapters under it is dropped, along with the book title repeated above it', () => {
    const divisions = detectDivisions([
      'A TALE', 'By A. Writer', 'CONTENTS', 'A TALE.',
      'PART I.', 'CHAPTER I. THE HARBOR.', 'CHAPTER II. THE STORM.', 'A TALE.',
      'PART I.', '(Being the first half of the story.)', ...text.slice(0, 6),
    ].join('\n\n'));
    expect(divisions.map((division) => division.title)).toEqual(['Part I', 'Part I — Chapter I', 'Part I — Chapter II']);
    expect(divisions[0].body).toBe('(Being the first half of the story.)');
  });
});

describe('htmlToText', () => {
  it('preserves Gutenberg verse lines and stanza boundaries with inline markup', () => {
    const html = '<div class="poetry"><div class="stanza">\n' +
      '<div class="verse indent0">A <i>knight</i> rides.</div>\n' +
      '<div class="verse indent2">His shield is bright.</div>\n</div>\n' +
      '<div class="stanza"><div class="verse indent0">Another stanza.</div></div></div>';
    expect(htmlToText(html)).toBe('A knight rides.\nHis shield is bright.\n\nAnother stanza.');
  });

  it('preserves older Gutenberg span-based verse lines', () => {
    expect(htmlToText('<div class="stanza"><span class="i0">One.</span><span class="i2">Two.</span></div>'))
      .toBe('One.\nTwo.');
  });

  it('strips tags, decodes entities, and preserves paragraphs', () => {
    const html = '<p>The gods&mdash;in council.</p><p>Tell me, O Muse&rsquo;s son.</p>';
    const text = htmlToText(html);
    expect(text).toContain('The gods—in council.');
    expect(text).toContain('Tell me, O Muse’s son.');
    expect(text.split(/\n{2,}/).length).toBe(2);
  });
});

describe('trimGutenbergBoilerplate', () => {
  it('keeps only the text between the START and END markers', () => {
    const raw = 'LICENSE HEADER\n*** START OF THE PROJECT GUTENBERG EBOOK THE ODYSSEY ***\nReal text.\n*** END OF THE PROJECT GUTENBERG EBOOK THE ODYSSEY ***\nLICENSE FOOTER';
    expect(trimGutenbergBoilerplate(raw)).toBe('Real text.');
  });
});

describe('extractPlainText + ingestSingleFile', () => {
  it('routes .html through the stripper and .txt through unchanged', () => {
    expect(extractPlainText('book.txt', 'Plain <b>not a tag here')).toBe('Plain <b>not a tag here');
    expect(extractPlainText('book.html', '<p>Hi &amp; bye</p>')).toContain('Hi & bye');
  });

  it('builds a model with one scene per division', () => {
    const model = ingestSingleFile('odyssey.txt', 'BOOK I.\n\nArg.\n\nProse.\n\nBOOK II.\n\nMore.');
    const scenes = model.chapters[0].scenes;
    expect(scenes.map((s) => s.title)).toEqual(['Book I', 'Book II']);
    expect(scenes.map((s) => s.sourceRef)).toEqual(['odyssey.txt#1', 'odyssey.txt#2']);
    expect(scenes[0].rawText).toContain('Arg.');
  });
});
