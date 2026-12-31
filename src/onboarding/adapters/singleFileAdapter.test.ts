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

  it('splits on headings and drops a title page before the first one', () => {
    const text = [
      'THE ODYSSEY',
      '',
      'Translated by Samuel Butler',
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
    expect(divisions[0].body).not.toContain('Samuel Butler');
    expect(divisions[1].body).toBe('Now when the child of morning appeared.');
  });

  it('returns one undivided division when there are no headings', () => {
    const divisions = detectDivisions('Just one continuous run of prose.\n\nMore prose.');
    expect(divisions).toHaveLength(1);
    expect(divisions[0].title).toBeNull();
    expect(divisions[0].body).toContain('one continuous run');
  });
});

describe('detectDivisions keeps the prose before the first heading', () => {
  const titles = (text: string) => detectDivisions(text).map((division) => division.title);

  it('makes an opening its own first scene', () => {
    expect(detectDivisions('It was a dark night and she left home.\n\nChapter One\n\nRain.\n\nChapter Two\n\nSun.')).toEqual([
      { title: 'Opening', body: 'It was a dark night and she left home.' },
      { title: 'Chapter One', body: 'Rain.' },
      { title: 'Chapter Two', body: 'Sun.' },
    ]);
  });

  it('keeps the prose under a title page, without the title page', () => {
    const opening = 'My Novel\n\nby Ann Author\n\nPrologue\n\nBy morning she was gone.';
    expect(detectDivisions(`${opening}\n\nChapter One\n\nRain.`)[0]).toEqual({ title: 'Opening', body: 'Prologue\n\nBy morning she was gone.' });
  });

  it.each([
    ['a US address', 'Ann Author\n12 Rose Lane\nPortland, OR 97201\nann@example.com\n(555) 010-0199\n\nAbout 90,000 words\n\nMY NOVEL\nby Ann Author'],
    ['a UK address', 'Ann Author\n\nFlat 4, 12 High Street\n\nLeeds LS1 4AP\n\n+44 20 7946 0958'],
    ['a German address', 'Anna Autorin\nHauptstraße 5\n10115 Berlin'],
    ['an Australian address', 'Ann Author\n12 Rose Lane\nCarlton VIC 3053'],
    ['a Dutch address', 'Anna Auteur\nKerkstraat 5\n1012 AB Amsterdam'],
    ['an agent', 'Ann Author\n\nRepresented by Jane Doe at Doe Literary.\n\nEmail: jane@example.com'],
    ['a pitch above the email address', 'My Novel\n\nA complete novel of ninety thousand words about a woman who leaves home and never comes back.\n\nann@example.com | 555-0199'],
  ])('never carries the contact details of a title page into the opening: %s', (_name, page) => {
    expect(detectDivisions(`${page}\n\nIt was dark and she left home.\n\nChapter One\n\nRain.`)).toEqual([
      { title: 'Opening', body: 'It was dark and she left home.' },
      { title: 'Chapter One', body: 'Rain.' },
    ]);
  });

  it.each([
    ['a place', '221 Baker Street\n\nThe fog had not lifted.'],
    ['a date', '2026-12-30\n\nStill raining.'],
    ['a phone number in a sentence', 'She dialed 555-0199 and let it ring until dark.'],
  ])('keeps an opening that starts with %s', (_name, opening) => {
    expect(detectDivisions(`${opening}\n\nChapter One\n\nRain.`)[0]).toEqual({ title: 'Opening', body: opening });
  });

  it('keeps an opening that has no closing punctuation, and long unpunctuated verse', () => {
    expect(titles('It was a dark night and she left home\n\nChapter One\n\nRain.')).toEqual(['Opening', 'Chapter One']);
    const verse = Array.from({ length: 14 }, () => 'Slow River Under Stone').join('\n');
    expect(titles(`${verse}\n\nChapter One\n\nRain.`)).toEqual(['Opening', 'Chapter One']);
    expect(titles('Run.\n\nRun.\n\nChapter One\n\nRain.')).toEqual(['Opening', 'Chapter One']);
  });

  it('keeps a short opening line that a later chapter repeats further in', () => {
    expect(titles('The clock ticked.\n\nChapter One\n\nRain.\n\nMore.\n\nEven more.\n\nThe clock ticked.')).toEqual(['Opening', 'Chapter One']);
  });

  it.each([
    ['Chinese', '那天夜里下着大雨，她离开了家，再也没有回来。\n\n村里的人都说她疯了。'],
    ['Japanese', '「行かないで」\n\n彼女は家を出た。'],
    ['Thai', 'คืนนั้นฝนตกหนักและเธอออกจากบ้าน'],
    ['Arabic', 'أين أنت؟'],
    ['Hindi', 'वह चली गई।'],
    ['Russian', 'Она ушла'],
    ['German', 'Der Hund frisst Fleisch und Brot mit Freude im Garten'],
    ['French', '« Où vas-tu ? »'],
    ['verse', 'the river keeps\nits own counsel\nwe drown\nin what we call it'],
    ['a text exchange', 'Where are you\n\nHome\n\nStay there'],
    ['a diary entry', 'June 4, 1944\n\nStill raining'],
    ['italics', '*She was gone.*'],
    ['a dash', 'And then –'],
    ['a sentence naming Project Gutenberg', 'I found the first of these letters on Project Gutenberg in the winter my mother died.'],
    ['a sentence naming a notice', 'The sign on the gate said All Rights Reserved, which made no sense to Tom.'],
  ])('keeps a short opening: %s', (_name, opening) => {
    expect(detectDivisions(`${opening}\n\nChapter One\n\nRain.`)[0]).toEqual({ title: 'Opening', body: opening });
  });

  it('leaves out note properties but not the opening under them', () => {
    const properties = '---\ntitle: My Novel\nsynopsis: She leaves home. He follows.\ntags:\n  - draft\n---\n';
    expect(titles(`${properties}\n# One\n\nRain.`)).toEqual(['One']);
    expect(detectDivisions(`${properties}\nShe left.\n\n# One\n\nRain.`)[0]).toEqual({ title: 'Opening', body: 'She left.' });
    expect(titles('---\nShe left.\n---\n\n# One\n\nRain.')).toEqual(['Opening', 'One']);
  });

  it.each([
    ['a comment', '---\nprivate: family notes\n#draft\ntitle: Stories\n---'],
    ['a comment that looks like a heading', '---\nprivate: family notes\n# draft\ntitle: Stories\n---'],
    ['a comment first', '---\n# draft\nprivate: family notes\n---'],
    ['a list and a multiline value', '---\ntags:\n- family\nprivate: |\n  family notes\n\n  more\nlinks: [\n  a\n]\n---'],
    ['a quoted value that wraps', '---\nprivate: "family notes\nthat wrap"\n---'],
    ['a byte order mark and Windows line ends', '\uFEFF---\r\nprivate: family notes\r\n---\r'],
  ])('never carries note properties into a scene: %s', (_name, properties) => {
    expect(detectDivisions(`${properties}\n\nShe left.\n\n# One\n\nRain.`)).toEqual([
      { title: 'Opening', body: 'She left.' },
      { title: 'One', body: 'Rain.' },
    ]);
  });

  it('leaves note properties out of a file without headings, but not prose between two breaks', () => {
    expect(detectDivisions('---\nprivate: family notes\n---\n\nThis is my story.')).toEqual([{ title: null, body: 'This is my story.' }]);
    const letter = '---\nDear Tom:\nI am leaving.\n---\n\nHe read it twice.';
    expect(detectDivisions(letter)).toEqual([{ title: null, body: letter }]);
    expect(titles('---\nDear Tom:\n\n# One\n\n    Rain.\n\n---\n\n# Two\n\nSun.')).toContain('One');
  });

  it('reads a very long run of tabs or dots quickly', () => {
    const started = performance.now();
    titles(`a${'\t'.repeat(30000)}b\n${'. '.repeat(30000)}c\n\nChapter One\n\nRain.`);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('drops a manuscript title page and a contents list with page numbers', () => {
    const text = [
      'Ann Author', '12 High Street', 'ann@example.com', 'About 90,000 words', '', 'MY NOVEL', '', 'by Ann Author', '',
      '© 2026 Ann Author. All rights reserved.', '', 'Contents', '',
      'Chapter One\t1', 'Chapter Two ........ 14', 'Chapter 3. The Long Way Home. 29', '',
      'Chapter One', '', 'Rain.', '', 'Chapter Two', '', 'Sun.', '', 'Chapter 3', '', 'The Long Way Home.', '', 'Snow.',
    ].join('\n');
    expect(titles(text)).toEqual(['Chapter One', 'Chapter Two', 'Chapter 3']);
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
});

const LICENSE = [
  'Updated editions will replace the previous one—the old editions will', 'be renamed.', '', 'Section 1. General Terms of Use.', '',
  'This website includes information about Project Gutenberg™,', 'including how to subscribe to our email newsletter to hear about new eBooks.',
].join('\n');

describe('a Project Gutenberg file', () => {
  const file = (contents: string[], beforeText: string[] = []) => [
    'The Project Gutenberg eBook of A Tale', '', 'This eBook is for the use of anyone anywhere.', '',
    '*** START OF THE PROJECT GUTENBERG EBOOK A TALE ***', '',
    'Produced by A. Volunteer and the Online Distributed Proofreading Team at https://www.pgdp.net', '',
    '[Illustration: The harbor.]', '', 'A TALE', '', 'By A. Writer', '', 'CONTENTS', '',
    ...contents, '', ...beforeText, '',
    'CHAPTER I.', '', 'THE HARBOR.', '', 'The boats were out.', '',
    'CHAPTER II.', '', 'THE STORM.', '', 'The boats came back.', '',
    'CHAPTER III.', '', 'THE CALM.', '', 'Nobody spoke.', '',
    '*** END OF THE PROJECT GUTENBERG EBOOK A TALE ***', '', LICENSE,
  ].join('\n');
  const contents = [
    ['bare headings', ['CHAPTER I.', 'CHAPTER II.', 'CHAPTER III.']],
    ['chapter titles', ['CHAPTER I.', 'THE HARBOR.', 'CHAPTER II.', 'THE STORM.', 'CHAPTER III.', 'THE CALM.']],
    ['titles that wrap', ['CHAPTER I.', 'THE', 'HARBOR.', 'CHAPTER II.', 'THE STORM.', 'CHAPTER III.', 'THE CALM.']],
    ['page numbers', ['CHAPTER I.', '1', 'CHAPTER II.', '20', 'CHAPTER III.', '41']],
    ['titles on the heading line', ['CHAPTER I. THE HARBOR.', 'CHAPTER II. THE STORM.', 'CHAPTER III. THE CALM.']],
  ] as const;

  it.each(contents)('drops the license, title page and a contents list of %s', (_name, entries) => {
    const scenes = ingestSingleFile('tale.txt', file([...entries])).chapters[0].scenes;
    expect(scenes.map((scene) => scene.title)).toEqual(['Chapter I', 'Chapter II', 'Chapter III']);
    expect(scenes.map((scene) => scene.rawText)).toEqual([
      'THE HARBOR.\n\nThe boats were out.', 'THE STORM.\n\nThe boats came back.', 'THE CALM.\n\nNobody spoke.',
    ]);
  });

  it.each(contents)('keeps a preface that follows a contents list of %s, not as a chapter', (_name, entries) => {
    const divisions = detectDivisions(trimGutenbergBoilerplate(file([...entries], ['PREFACE', '', 'I wrote this at sea.'])));
    expect(divisions.map((division) => division.title)).toEqual(['Opening', 'Chapter I', 'Chapter II', 'Chapter III']);
    expect(divisions[0].body).toContain('PREFACE\n\nI wrote this at sea.');
    expect(divisions.map((division) => division.body).join('\n')).not.toContain('General Terms');
  });
});

describe('a labelled contents list of two chapters', () => {
  it('is dropped, and the preface after it is kept as the opening', () => {
    const text = 'CONTENTS\n\nCHAPTER I.\nTHE HARBOR.\nCHAPTER II.\nTHE STORM.\n\nPREFACE\n\nI wrote this at sea.\n\n'
      + 'CHAPTER I.\n\nTHE HARBOR.\n\nThe boats were out.\n\nCHAPTER II.\n\nTHE STORM.\n\nThe boats came back.';
    const divisions = detectDivisions(text);
    expect(divisions.map((division) => division.title)).toEqual(['Opening', 'Chapter I', 'Chapter II']);
    expect(divisions[0].body).toContain('PREFACE\n\nI wrote this at sea.');
  });
});

describe('a labelled contents list under a book heading', () => {
  it('is dropped, and the introduction after it is not named for the last canto', () => {
    const text = 'THE QUEEN\n\nBOOK I\n\nCONTENTS\n\nCanto I\nCanto II\nCanto III\n\nINTRODUCTION\n\nThis poem is long.\n\n'
      + 'CANTO I\n\nA knight rides.\n\nCANTO II\n\nHe rests.\n\nCANTO III\n\nHe wins.';
    const opening = detectDivisions(text).find((division) => division.body.includes('This poem is long.'));
    expect(opening?.title).toBe('Opening');
  });
});

describe('a contents list that names a part and lists its chapters under it', () => {
  it('is dropped, along with the book title repeated above it', () => {
    const text = [
      'A TALE', '', 'By A. Writer', '', 'CONTENTS', '', 'A TALE.', '',
      'PART I.', '', 'CHAPTER I. THE HARBOR.', '', 'CHAPTER II. THE STORM.', '', 'A TALE.', '',
      'PART I.', '', '(Being the first half of the story.)', '',
      'CHAPTER I.', '', 'THE HARBOR.', '', 'The boats were out.', '', 'CHAPTER II.', '', 'THE STORM.', '', 'The boats came back.',
    ].join('\n');
    expect(detectDivisions(text).map((division) => division.title)).toEqual(['Part I', 'Part I — Chapter I', 'Part I — Chapter II']);
    expect(detectDivisions(text)[0].body).toBe('(Being the first half of the story.)');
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
  it('cuts nothing at a marker with chapters on its far side', () => {
    const excerpt = '*** START OF THE PROJECT GUTENBERG EBOOK A TALE ***\n\nCHAPTER I.\n\nSource.\n\n*** END OF THE PROJECT GUTENBERG EBOOK A TALE ***';
    const text = extractPlainText('mine.txt', `CHAPTER 1\n\nMine one.\n\n${excerpt}\n\nCHAPTER 3\n\nMine three.`);
    expect(text).toContain('Mine one.');
    expect(text).toContain('Mine three.');
    expect(extractPlainText('two.txt', `${excerpt}\n\n${excerpt.replace('Source.', 'Second book.')}`)).toContain('Second book.');
  });

  const quoted = '*** START OF THE PROJECT GUTENBERG EBOOK A TALE ***\n\nThe boats were out.\n\n*** END OF THE PROJECT GUTENBERG EBOOK A TALE ***';
  it.each([
    ['without headings', `I found this in a drawer.\n\n${quoted}\n\nThen I put it back.`],
    ['in the last chapter', `CHAPTER 1\n\nI found this.\n\n${quoted}\n\nThen I put it back.`],
    ['between chapters whose headings are not recognized', `Chapter Thirteen: Home\n\nMine.\n\n${quoted}\n\nChapter Fourteen: Away\n\nMine too.`],
    ['with only the END marker', `CHAPTER 1\n\nRain.\n\n${quoted.slice(quoted.indexOf('*** END'))}\n\nAn epilogue.`],
    ['under a first line that names Project Gutenberg', `The Project Gutenberg eBook of A Tale was my first.\n\nI was nine.\n\n${quoted}`],
  ])('leaves a manuscript that quotes a Gutenberg book as it is: %s', (_name, text) => {
    expect(extractPlainText('mine.txt', text)).toBe(text);
    expect(extractPlainText('mine.md', text)).toBe(text);
  });

  it('keeps both books and the prose after a license when one text file holds two', () => {
    const book = (prose: string) => `The Project Gutenberg eBook of A Tale\n\nThis eBook is for the use of anyone anywhere.\n\nTitle: A Tale\n\nCompiler: A. Reader\n\n${quoted.replace('The boats were out.', prose)}\n\n${LICENSE}`;
    const text = extractPlainText('two.txt', `${book('Chapter Thirteen: One.')}\n\nMy own note.\n\n${book('Chapter Fourteen: Two.')}`);
    for (const kept of ['Chapter Thirteen: One.', 'My own note.', 'Chapter Fourteen: Two.']) expect(text).toContain(kept);
    expect(text).not.toContain('General Terms');
  });

  it('drops the credit under the marker, never a heading that follows it', () => {
    const start = '*** START OF THE PROJECT GUTENBERG EBOOK A TALE ***\n\nProduced by A. Volunteer\n';
    expect(trimGutenbergBoilerplate(`${start}CHAPTER I.\n\nThe boats.`)).toBe('CHAPTER I.\n\nThe boats.');
  });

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
