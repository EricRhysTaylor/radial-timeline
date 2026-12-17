import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile
from package_sample_vault import EDITION_STAMP_PATH, build, edition_stamp, public_inquiry_files, safe_relative, select_files, write_zip
from vault_qa import is_world_when, validate_inquiry, validate_source, validate_wiki_links


class PackagingBoundaries(unittest.TestCase):
    def test_a_world_calendar_when_is_allowed_only_in_a_world_zone_the_contract_lists(self):
        config = {'world_zones': {'The Otherworld': ['Aeaea', 'House of Hades']}}
        scene = lambda when, zone: {'When': when, 'Time zone': zone}
        self.assertTrue(is_world_when(scene('Myth Year 2, Poppy 10, 20:00', 'The Otherworld / House of Hades'), config))
        self.assertTrue(is_world_when(scene('Myth Year 1, Poppy 3', 'The Otherworld / Aeaea'), config))
        self.assertFalse(is_world_when(scene('Myth Year 2, Poppy 10, 20:00', 'The Otherworld / Ogygia'), config))
        self.assertFalse(is_world_when(scene('Myth Year 2, Poppy 10, 20:00', 'Mars / Aeaea'), config))
        self.assertFalse(is_world_when(scene('Myth Year 2, Poppy 10, 20:00', 'Europe/Rome'), config))
        self.assertFalse(is_world_when(scene('1185-09-01 08:00', 'The Otherworld / Aeaea'), config))
        self.assertFalse(is_world_when(scene('soon', 'The Otherworld / Aeaea'), config))
        self.assertFalse(is_world_when(scene('Myth Year 2, Poppy 10, 20:00', 'The Otherworld / Aeaea'), {}))

    def test_story_map_details_travel_with_map_and_its_scenes(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            canvas = 'Radial Timeline/Story Maps/Book - Subplot Map.canvas'
            sidecar = canvas + '.storymap.json'
            scene = 'Book/1.md'
            for path in (canvas, scene):
                (root / path).parent.mkdir(parents=True, exist_ok=True)
            node = {'id': 'a', 'type': 'file', 'file': scene}
            (root / canvas).write_text(json.dumps({'nodes': [node], 'edges': []}))
            (root / scene).write_text('Scene')
            (root / sidecar).write_text(json.dumps({'schemaVersion': 1, 'bookFolder': 'Book', 'provenance': {'version': 1, 'scenes': [{'path': scene}], 'generated': {'nodes': [node], 'edges': []}}}))
            with self.assertRaisesRegex(ValueError, 'details are not packaged'):
                select_files(root, {'include_files': [canvas, scene]})
            self.assertEqual(len(select_files(root, {'include_files': [canvas, sidecar, scene]})), 3)
            with self.assertRaisesRegex(ValueError, 'no packaged Canvas'):
                select_files(root, {'include_files': [sidecar, scene]})

    def test_story_map_references_must_be_included_and_base_is_parsed(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            map_path = 'Radial Timeline/Story Maps/Book - Subplot Map.canvas'
            base_path = 'Radial Timeline/Timetables/Book.base'
            scene_path = 'Book/1.md'
            for path in (map_path, base_path, scene_path):
                (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / map_path).write_text(json.dumps({'nodes': [{'type': 'file', 'file': scene_path}], 'edges': []}))
            (root / base_path).write_text('views:\n  - type: table\n')
            (root / scene_path).write_text('Scene')
            self.assertEqual(len(select_files(root, {'include_files': [map_path, base_path, scene_path]})), 3)
            with self.assertRaisesRegex(ValueError, 'reference is not packaged'):
                select_files(root, {'include_files': [map_path, base_path]})
            (root / base_path).write_text('- not a Base mapping')
            with self.assertRaisesRegex(ValueError, 'Invalid Base'):
                select_files(root, {'include_files': [map_path, base_path, scene_path]})

    def test_public_inquiry_removes_only_excluded_log_links(self):
        path = 'Radial Timeline/Inquiry/Briefing/IB-260101-1000.md'
        result = {'summary': 'Original model words', 'findings': [{'evidenceQuote': 'Exact source words'}]}
        artifact = {'schemaVersion': 1, 'sessions': [{'logPath': 'Radial Timeline/Logs/Inquiry/private.md', 'briefPath': path, 'result': result}]}
        files = {'Radial Timeline/Inquiry/Sessions/sessions.json': json.dumps(artifact).encode(), path: b'Original model words\n[[private|View full Inquiry Log \xe2\x86\x92]]\n', 'Book/1.md': b'Manuscript'}
        public = public_inquiry_files(files)
        saved = json.loads(public['Radial Timeline/Inquiry/Sessions/sessions.json'])
        self.assertNotIn('logPath', saved['sessions'][0])
        self.assertEqual(saved['sessions'][0]['result'], result)
        self.assertEqual(public[path], b'Original model words\n')
        self.assertEqual(public['Book/1.md'], files['Book/1.md'])
        self.assertIn('logPath', json.loads(files['Radial Timeline/Inquiry/Sessions/sessions.json'])['sessions'][0])

    def test_html_source_is_allowed_only_by_the_reviewed_layout(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); (root / 'source.html').write_text('<p>Source</p>')
            config = {'include_files': ['source.html']}
            with self.assertRaises(ValueError): select_files(root, config)
            self.assertIn('source.html', select_files(root, {**config, 'source_layout': 'gutenberg-odyssey-html'}))
            self.assertIn('source.html', select_files(root, {**config, 'source_layout': 'gutenberg-holmes-html'}))

    def test_collection_export_keeps_exact_reviewed_runs_without_mutating_results(self):
        path = 'Radial Timeline/Inquiry/Briefing/current.md'
        result = {'runId': 'reviewed', 'summary': 'Original model words'}
        artifact = {'vault': {'displayName': 'Last selected book'}, 'sessions': [
            {'result': {'runId': 'obsolete'}, 'briefPath': 'old.md'},
            {'result': result, 'briefPath': path, 'logPath': 'private.md'}]}
        files = {'Radial Timeline/Inquiry/Sessions/sessions.json': json.dumps(artifact).encode(), path: b'Brief'}
        config = {'inquiry_run_ids': ['reviewed'], 'inquiry_vault': {'displayName': 'Collection', 'bookFolder': 'Book A'}}
        public = public_inquiry_files(files, config)
        saved = json.loads(public['Radial Timeline/Inquiry/Sessions/sessions.json'])
        self.assertEqual(len(saved['sessions']), 1)
        self.assertEqual(saved['sessions'][0]['result'], result)
        self.assertEqual(saved['vault'], config['inquiry_vault'])
        self.assertEqual(len(json.loads(files['Radial Timeline/Inquiry/Sessions/sessions.json'])['sessions']), 2)
        with self.assertRaisesRegex(ValueError, 'missing or duplicated'):
            public_inquiry_files(files, {**config, 'inquiry_run_ids': ['missing']})
        artifact['sessions'].append(artifact['sessions'][1])
        files['Radial Timeline/Inquiry/Sessions/sessions.json'] = json.dumps(artifact).encode()
        with self.assertRaisesRegex(ValueError, 'missing or duplicated'):
            public_inquiry_files(files, config)

    def test_webp_portraits_are_allowed_only_as_real_webp_images(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); (root / 'Portraits').mkdir()
            webp = b'RIFF' + (24).to_bytes(4, 'little') + b'WEBPVP8 ' + bytes(12)
            (root / 'Portraits/Elizabeth.webp').write_bytes(webp)
            self.assertEqual(select_files(root, {'include_files': ['Portraits/Elizabeth.webp']}), {'Portraits/Elizabeth.webp': webp})
            (root / 'Portraits/Fake.webp').write_bytes(b'<svg onload="x"></svg>')
            with self.assertRaisesRegex(ValueError, 'Not a WebP image'):
                select_files(root, {'include_files': ['Portraits/Fake.webp']})

    def test_wiki_links_resolve_to_one_note_or_packaged_image(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); (root / 'Characters/Portraits').mkdir(parents=True)
            (root / 'Characters/Portraits/Mr. Darcy.webp').write_bytes(b'RIFF')
            (root / 'Pemberley.md').write_text('A place.')
            note = root / 'Characters/Mr. Darcy.md'
            note.write_text('---\nImage: "[[Mr. Darcy.webp]]"\n---\nOwns [[Pemberley]].')
            self.assertEqual(validate_wiki_links(root), 2)
            note.write_text('---\nImage: "[[Mr. Bingley.webp]]"\n---\n')
            with self.assertRaisesRegex(ValueError, 'Broken/ambiguous link'):
                validate_wiki_links(root)
            # An image link never resolves to a note that happens to share the name.
            (root / 'Mr. Bingley.webp.md').write_text('Not an image.')
            with self.assertRaisesRegex(ValueError, 'Broken/ambiguous link'):
                validate_wiki_links(root)

    def test_holmes_source_checks_each_chapter_and_epilogue_without_captions(self):
        source = '<div class="chapter"><h2>CHAPTER I.</h2><p>A &amp; B.</p><p class="caption">Illustration caption.</p></div><div class="chapter"><h2>EPILOGUE</h2><p>The end.</p></div>'
        scenes = [(Path('1 Chapter.md'), {'ID': 'one', 'Act': 1}, 'Heading\n## Chapter Body\nA & B.'),
                  (Path('2 Epilogue.md'), {'ID': 'two', 'Act': 3}, 'Heading\n## Chapter Body\nThe end.')]
        config = {'source_layout': 'gutenberg-holmes-html', 'scene_count': 2, 'scene_acts': {'one': 1, 'two': 3}}
        self.assertEqual(validate_source(scenes, source, config), 2)
        with self.assertRaisesRegex(ValueError, 'coverage'): validate_source(scenes[:-1], source, config)
        scenes[1] = (scenes[1][0], scenes[1][1], 'Heading\n## Chapter Body\nChanged prose.')
        with self.assertRaisesRegex(ValueError, 'differs from source'): validate_source(scenes, source, config)
        scenes[1] = (scenes[1][0], {'ID': 'two', 'Act': 2}, 'Heading\n## Chapter Body\nThe end.')
        with self.assertRaisesRegex(ValueError, 'Incorrect Holmes act'): validate_source(scenes, source, config)

    def test_collection_inquiry_rejects_cross_book_citations_and_incomplete_corpora(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); rows = []; sessions = []
            for book, sid in [('Book A', 'a'), ('Book B', 'b')]:
                scene = root / book / '1 Chapter.md'
                brief = f'Radial Timeline/Inquiry/Briefing/{sid}.md'
                (root / brief).parent.mkdir(parents=True, exist_ok=True); (root / brief).write_text('Saved briefing')
                path = str(scene.relative_to(root)); body = '## Chapter Body\nThe author’s words.'
                rows.append((scene, {'ID': sid}, body))
                result = {'questionId': 'setup-core', 'scope': 'book', 'aiStatus': 'success',
                          'findings': [{'refId': sid, 'evidenceQuote': "The author's words."}],
                          'evidenceDocumentMeta': [{'sceneId': sid, 'path': path, 'title': scene.stem}],
                          'corpusManifestSnapshot': [{'sceneId': sid, 'path': path, 'mode': 'full'}]}
                sessions.append({'activeBookId': book, 'status': 'saved', 'briefPath': brief, 'result': result})
            artifact = {'schemaVersion': 1, 'vault': {'bookFolder': 'Book A'}, 'sessions': sessions}
            config = {'source_layout': 'gutenberg-holmes-html', 'book_folder': 'Book A', 'books': [{'book_folder': 'Book A'}, {'book_folder': 'Book B'}], 'inquiry_session_count': 2, 'inquiry_questions': ['setup-core'], 'require_quoted_inquiry': True}
            sidecar = root / 'Radial Timeline/Inquiry/Sessions/sessions.json'; sidecar.parent.mkdir(parents=True)
            def check():
                sidecar.write_text(json.dumps(artifact))
                return validate_inquiry(root, config, rows)
            self.assertEqual(check(), (2, 2))
            result = sessions[0]['result']; result['findings'][0]['refId'] = 'b'
            with self.assertRaisesRegex(ValueError, 'selected book'): check()
            result['findings'][0]['refId'] = 'a'; result['findings'][0]['evidenceQuote'] = 'Fabricated quote.'
            with self.assertRaisesRegex(ValueError, 'quote differs'): check()
            result['findings'][0]['evidenceQuote'] = "The author's words."
            result['findings'][0]['supportingRefs'] = [{'refId': 'b', 'quote': "The author's words."}]
            with self.assertRaisesRegex(ValueError, 'another book'): check()
            del result['findings'][0]['supportingRefs']; result['corpusManifestSnapshot'] = []
            with self.assertRaisesRegex(ValueError, 'coverage is incomplete'): check()
            result['corpusManifestSnapshot'] = [{'sceneId': 'a', 'path': 'Book A/1 Chapter.md', 'mode': 'summary'}]
            with self.assertRaisesRegex(ValueError, 'not full'): check()
            result['corpusManifestSnapshot'][0]['mode'] = 'full'; sessions[1]['activeBookId'] = 'Book A'
            with self.assertRaisesRegex(ValueError, 'per-book Inquiry questions'): check()

    def test_odyssey_source_checks_all_books_and_acts(self):
        source = ''.join(f'<h2><a id="chap{n:02}"></a>BOOK I</h2><p>Book {n}: A &amp; B.</p></div><!--end chapter-->' for n in range(1, 25))
        scenes = [(Path(f'{n} Scene.md'), {'Book': n, 'Act': 1 if n <= 9 else 2 if n <= 16 else 3}, f'Book {n}: A & B.') for n in range(1, 25)]
        config = {'source_layout': 'gutenberg-odyssey-html'}
        self.assertEqual(validate_source(scenes, source, config), 24)
        with self.assertRaises(ValueError): validate_source(scenes[:-1], source, config)
        changed = [*scenes]; changed[10] = (changed[10][0], changed[10][1], 'Changed prose')
        with self.assertRaises(ValueError): validate_source(changed, source, config)
        scenes[10][1]['Act'] = 1
        with self.assertRaises(ValueError): validate_source(scenes, source, config)

    def test_unmatched_source_layout_blocks_instead_of_skipping(self):
        # The legacy helper found no CHAPTER headings in the Odyssey HTML and silently skipped alignment.
        source = '<h2><a id="chap01"></a>BOOK I</h2><p>Book 1.</p></div><!--end chapter-->'
        scenes = [(Path('1 Scene.md'), {'Book': 1, 'Act': 1}, 'Book 1.')]
        with self.assertRaisesRegex(ValueError, 'coverage unavailable'): validate_source(scenes, source, {'scene_count': 1})
        with self.assertRaisesRegex(ValueError, 'Unsupported source layout'):
            validate_source(scenes, source, {'source_layout': 'gutenberg-unreviewed-html', 'scene_count': 1})

    def test_inquiry_blocks_unverified_unknown_and_recovered_without_quotes(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); scene = root / 'Odyssey/1 Scene.md'
            sidecar = root / 'Radial Timeline/Inquiry/Sessions/sessions.json'
            sidecar.parent.mkdir(parents=True)
            brief_path = 'Radial Timeline/Inquiry/Briefing/IB-260101-1000.md'
            brief = root / brief_path; brief.parent.mkdir(parents=True); brief.write_text('Saved briefing')
            result = {'aiStatus': 'success', 'scope': 'book', 'findings': [{'refId': 'ody_scn_001'}], 'evidenceDocumentMeta': [{'sceneId': 'ody_scn_001', 'path': 'Odyssey/1 Scene.md', 'title': '1 Scene'}]}
            artifact = {'schemaVersion': 1, 'vault': {'bookFolder': 'Odyssey'}, 'sessions': [{'activeBookId': 'Odyssey', 'briefPath': brief_path, 'result': result}]}
            config = {'book_folder': 'Odyssey', 'inquiry_session_count': 1, 'require_quoted_inquiry': True}
            rows = [(scene, {'ID': 'ody_scn_001'}, 'Original prose')]
            def check():
                sidecar.write_text(json.dumps(artifact))
                return validate_inquiry(root, config, rows)
            with self.assertRaisesRegex(ValueError, 'quoted evidence'): check()
            result['findings'][0]['evidenceQuote'] = 'Original prose'
            self.assertEqual(check(), (1, 1))
            result['unverifiedFindings'] = [{'rawRefId': 'missing'}]
            with self.assertRaisesRegex(ValueError, 'need review'): check()
            del result['unverifiedFindings']; result['findings'][0]['refId'] = 'missing'
            with self.assertRaisesRegex(ValueError, 'Unknown Inquiry finding'): check()
            result['findings'][0]['refId'] = 'ody_scn_001'
            config['inquiry_questions'] = ['setup-core']
            with self.assertRaisesRegex(ValueError, 'questions'): check()
            result['questionId'] = 'setup-core'
            self.assertEqual(check(), (1, 1))
            artifact['sessions'][0]['briefPath'] = '../missing.md'
            with self.assertRaisesRegex(ValueError, 'briefing is missing'): check()

    def test_unsafe_paths(self):
        for path in ['../secret.md', '/secret.md', '.obsidian/data.json', 'a/../b.md', 'a\\b.md', 'a//b.md']:
            with self.subTest(path=path), self.assertRaises(ValueError):
                safe_relative(path)

    def test_inclusion_and_credentials(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / 'good.md').write_text('Public book')
            (root / 'private.json').write_text('Private settings')
            config = {'include_files': ['good.md']}
            self.assertEqual(select_files(root, config), {'good.md': b'Public book'})
            for included in [['missing.md'], ['good.md', 'good.md']]:
                with self.assertRaises(ValueError):
                    select_files(root, {'include_files': included})
            (root / 'link.md').symlink_to(root / 'good.md')
            with self.assertRaises(ValueError):
                select_files(root, {'include_files': ['link.md']})
            (root / 'good.md').write_text('sk-ant-api03-' + 'x' * 32)
            with self.assertRaises(ValueError):
                select_files(root, config)

    def test_reproducible_zip(self):
        with tempfile.TemporaryDirectory() as temp:
            a, b = Path(temp) / 'a.zip', Path(temp) / 'b.zip'
            write_zip(a, 'Book', {'b.md': b'b', 'a.md': b'a'})
            write_zip(b, 'Book', {'a.md': b'a', 'b.md': b'b'})
            self.assertEqual(a.read_bytes(), b.read_bytes())

    def test_failed_qa_emits_nothing_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); source = root / 'source'; source.mkdir()
            (source / 'a.md').write_text('Chapter')
            config = {'display_name': 'Book', 'sample_id': 'book', 'edition': '2026-10-30', 'include_files': ['a.md']}
            output = root / 'output'
            with patch('package_sample_vault.validate', side_effect=ValueError('Incomplete Inquiry')):
                with self.assertRaises(ValueError): build(source, output, config)
            self.assertFalse(output.exists())
            with self.assertRaises(ValueError): build(source, output, {**config, 'sample_id': '../escape'})
            output.mkdir(); (output / 'keep').write_text('Keep')
            with self.assertRaises(ValueError): build(source, output, config)
            self.assertEqual((output / 'keep').read_text(), 'Keep')

    def test_edition_stamp_ships_inside_the_zip_and_names_the_dated_path(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); source = root / 'source'; source.mkdir()
            (source / 'a.md').write_text('Chapter')
            config = {'display_name': 'Book', 'sample_id': 'book', 'edition': '2026-10-30', 'include_files': ['a.md']}
            with patch('package_sample_vault.validate', return_value={}):
                manifest = build(source, root / 'output', config)
            with zipfile.ZipFile(root / 'output' / 'book-demo-vault.zip') as archive:
                stamp = json.loads(archive.read(f'Book/{EDITION_STAMP_PATH}'))
            self.assertEqual(stamp, {'schemaVersion': 1, 'sampleId': 'book', 'edition': '2026-10-30'})
            self.assertEqual(manifest['edition'], '2026-10-30')
            self.assertEqual(manifest['object_path'], 'book/2026-10-30/book-demo-vault.zip')
            self.assertIn(EDITION_STAMP_PATH, manifest['files'])
            self.assertNotIn(EDITION_STAMP_PATH, manifest['source_files'])
            self.assertFalse((source / 'Radial Timeline').exists())

    def test_edition_must_be_a_release_date_the_packager_writes(self):
        config = {'sample_id': 'book', 'include_files': ['a.md']}
        for edition in ['2026-10-30', '2026-10-30.2', '2026-10-30.10']:
            self.assertEqual(json.loads(edition_stamp({**config, 'edition': edition}))['edition'], edition)
        for edition in [None, '', '2026-10', '2026-02-30', '20261030', '30-10-2026', 20261030, '2026-10-30.1', '2026-10-30.02', '2026-02-30.2']:
            with self.subTest(edition=edition), self.assertRaisesRegex(ValueError, 'edition date'):
                edition_stamp({**config, 'edition': edition})
        with self.assertRaisesRegex(ValueError, 'written by the packager'):
            edition_stamp({**config, 'edition': '2026-10-30', 'include_files': ['a.md', EDITION_STAMP_PATH]})
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); source = root / 'source'; source.mkdir(); (source / 'a.md').write_text('Chapter')
            with self.assertRaisesRegex(ValueError, 'edition date'):
                build(source, root / 'output', {**config, 'display_name': 'Book'})
            self.assertFalse((root / 'output').exists())


if __name__ == '__main__':
    unittest.main()
