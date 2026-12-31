import { afterEach, describe, expect, it, vi } from 'vitest';
import { claimVaultFolder, isAnotherFoldersVaultId, rememberVaultFolder } from './vaultFolders';
import { computerWithFolders, openFrom } from '../../tests/helpers/vaultFolders';

const ID_A = `rtv_${'a'.repeat(32)}`;
const ID_B = `rtv_${'b'.repeat(32)}`;
let mac: ReturnType<typeof computerWithFolders> | undefined;
const vault = (folder: string, vaultId?: string) => {
    const plugin = { app: {}, settings: { communityShare: { vaultId } } };
    openFrom(plugin, folder);
    return plugin as never;
};
afterEach(() => mac?.restore());

describe('which vault folder here has which ID', () => {
    it('a copied folder is told from the first one, whichever is opened next', () => {
        mac = computerWithFolders('/First', '/Copy');
        claimVaultFolder(vault('/First', ID_A));
        claimVaultFolder(vault('/Copy', ID_A));
        expect(isAnotherFoldersVaultId(vault('/Copy'), ID_A)).toBe(true);
        expect(isAnotherFoldersVaultId(vault('/First'), ID_A)).toBe(false);
        expect(mac.list()).toEqual({ version: 1, folders: { [ID_A]: '/First' } });
    });
    it('a moved vault keeps its ID', () => {
        mac = computerWithFolders('/First');
        claimVaultFolder(vault('/First', ID_A));
        mac.move('/First', '/Elsewhere');
        expect(isAnotherFoldersVaultId(vault('/Elsewhere'), ID_A)).toBe(false);
        claimVaultFolder(vault('/Elsewhere', ID_A));
        expect(mac.list()).toEqual({ version: 1, folders: { [ID_A]: '/Elsewhere' } });
    });
    it('a folder has one ID: taking another lets the first go', () => {
        mac = computerWithFolders('/First', '/Second');
        rememberVaultFolder(vault('/First'), ID_A);
        rememberVaultFolder(vault('/First'), ID_B);
        expect(isAnotherFoldersVaultId(vault('/Second'), ID_A)).toBe(false);
        expect(isAnotherFoldersVaultId(vault('/Second'), ID_B)).toBe(true);
    });
    it('a full storage stops nothing', () => {
        mac = computerWithFolders('/First');
        window.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        expect(() => claimVaultFolder(vault('/First', ID_A))).not.toThrow();
        expect(warned).toHaveBeenCalledOnce();
        warned.mockRestore();
    });
    it('a list that can\'t be read is started again, and no folder path claims nothing', () => {
        mac = computerWithFolders('/First');
        mac.write('not a list');
        expect(isAnotherFoldersVaultId(vault('/First'), ID_A)).toBe(false);
        claimVaultFolder(vault('/First', ID_A));
        expect(mac.list()).toEqual({ version: 1, folders: { [ID_A]: '/First' } });
        claimVaultFolder({ app: { vault: { adapter: {} } }, settings: { communityShare: { vaultId: ID_B } } } as never);
        expect(mac.list()).toEqual({ version: 1, folders: { [ID_A]: '/First' } });
    });
});
