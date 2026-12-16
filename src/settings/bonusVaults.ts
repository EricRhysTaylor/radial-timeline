import { getEmbeddedAssetDataUri } from '../utils/embeddedAssets';
import type { SampleBookDefinition } from '../utils/sampleVault';
import { t } from '../i18n';

export interface DemoArchive {
    /** Direct archive transfer for Obsidian's downloader. */
    url: string;
    /** Counted browser link for the separate-vault ZIP action. */
    downloadUrl: string;
    sha256: string;
    bytes: number;
    root: string;
    /**
     * Edition stamped inside this ZIP (see demoVaults/demoEdition.ts), the same
     * as its dated object path. Set it only for an archive that carries the
     * stamp: older vaults are offered this edition on the Welcome screen.
     */
    edition?: string;
}

/** Curated demo library. Only published collections have an active action. */
export interface BonusVaultDef {
    id: string;
    title: string;
    author: string;
    countLabel: string;
    status: 'available' | 'coming-soon';
    thumb?: string;
    pageUrl?: string;
    description?: string;
    books?: readonly SampleBookDefinition[];
    archive?: DemoArchive;
}

export const BONUS_VAULTS: readonly BonusVaultDef[] = [
    {
        id: 'pride-and-prejudice',
        title: 'Pride & Prejudice',
        author: 'Austen',
        get countLabel() { return t('ui.bonusVaults.prideCountLabel'); },
        status: 'available',
        get thumb() { return getEmbeddedAssetDataUri('demo-vaults/pride-and-prejudice.jpg'); },
        pageUrl: 'https://community.radialtimeline.com/go/rt-settings-classic-pride',
        get description() { return t('ui.bonusVaults.prideDescription'); },
        // Austen's narrator stays close to Elizabeth: third person.
        books: [{ title: 'Pride & Prejudice', sourceFolder: 'Pride & Prejudice', narrationMode: 'third', homeTimeZone: 'Europe/London' }],
        archive: {
            url: 'https://gjffqdfjcjdmqxuqlzsj.supabase.co/storage/v1/object/public/demo-vault/pride-and-prejudice/2026-12-16/pride-and-prejudice-demo-vault.zip',
            downloadUrl: 'https://community.radialtimeline.com/go/rt-welcome-demo-download',
            sha256: '8d20deeb70ce0e06474f37ef18d2567e4df7fa92071302c7772d899cdbf84c14',
            bytes: 21068831,
            root: 'Pride & Prejudice Demo Vault',
            edition: '2026-12-16'
        }
    },
    {
        id: 'odyssey',
        title: 'The Odyssey',
        author: 'Homer',
        get countLabel() { return t('ui.bonusVaults.odysseyCountLabel'); },
        status: 'available',
        get thumb() { return getEmbeddedAssetDataUri('demo-vaults/odyssey.jpg'); },
        pageUrl: 'https://community.radialtimeline.com/go/rt-settings-classic-odyssey',
        get description() { return t('ui.bonusVaults.odysseyDescription'); },
        // Homer's narrator sees everything; the scenes Odysseus tells himself (Books 9 to 12) say first.
        books: [{ title: 'The Odyssey', sourceFolder: 'The Odyssey', narrationMode: 'omni', homeTimeZone: 'Europe/Athens' }],
        archive: {
            url: 'https://gjffqdfjcjdmqxuqlzsj.supabase.co/storage/v1/object/public/demo-vault/odyssey/2026-12-16/odyssey-demo-vault.zip',
            downloadUrl: 'https://community.radialtimeline.com/go/rt-welcome-odyssey-download',
            sha256: 'd94369db7ed7203510044dc31876d063f212ede1c29ba8d4530cc1def3f564ec',
            bytes: 1107874,
            root: 'Obsidian Vault Odyssey Demo',
            edition: '2026-12-16'
        }
    },
    {
        id: 'sherlock-holmes',
        title: 'Sherlock Holmes',
        author: 'Doyle',
        get countLabel() { return t('ui.bonusVaults.sherlockCountLabel'); },
        status: 'available',
        get thumb() { return getEmbeddedAssetDataUri('demo-vaults/sherlock-holmes.jpg'); },
        pageUrl: 'https://community.radialtimeline.com/go/rt-settings-classic-sherlock',
        get description() { return t('ui.bonusVaults.sherlockDescription'); },
        // Watson narrates in the first person; the scenes of the American flashbacks say omniscient.
        books: [
            { title: 'A Study in Scarlet', sourceFolder: '01 A Study in Scarlet', narrationMode: 'first', homeTimeZone: 'Europe/London' },
            { title: 'The Sign of the Four', sourceFolder: '02 The Sign of the Four', narrationMode: 'first', homeTimeZone: 'Europe/London' },
            { title: 'The Hound of the Baskervilles', sourceFolder: '03 The Hound of the Baskervilles', narrationMode: 'first', homeTimeZone: 'Europe/London' },
            { title: 'The Valley of Fear', sourceFolder: '04 The Valley of Fear', narrationMode: 'first', homeTimeZone: 'Europe/London' }
        ],
        archive: {
            url: 'https://gjffqdfjcjdmqxuqlzsj.supabase.co/storage/v1/object/public/demo-vault/sherlock-holmes/2026-12-16.2/sherlock-holmes-demo-vault.zip',
            downloadUrl: 'https://community.radialtimeline.com/go/rt-welcome-sherlock-download',
            sha256: 'b11bf87c76d443902468fcf6ab6d98964ecb8b012dd4a203ed0208deea88a050',
            bytes: 5588798,
            root: 'Obsidian Vault Sherlock Holmes Demo',
            edition: '2026-12-16.2'
        }
    },
    {
        id: 'faerie-queene',
        title: 'The Faerie Queene',
        author: 'Spenser',
        get countLabel() { return t('ui.bonusVaults.inPreparation'); },
        status: 'coming-soon',
        get thumb() { return getEmbeddedAssetDataUri('demo-vaults/mystery-vault-gray.webp'); },
        get description() { return t('ui.bonusVaults.secretDescription'); }
    }
];
