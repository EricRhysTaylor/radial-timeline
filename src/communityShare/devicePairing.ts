import type { App } from 'obsidian';
import { getSecret } from '../ai/credentials/secretStorage';
import type { CommunityShareConnectionSettings } from '../types/settings';
import { COMMUNITY_UUID_RE } from './communityShareSettings';

export const CONNECTION_SECRET_ID = 'rt.community-share.connection-secret';
const DEVICE_PAIRING_STORAGE = `${CONNECTION_SECRET_ID}.device-pairing`;
const DEVICE_KEY_PREFIX = CONNECTION_SECRET_ID.replace('.connection-secret', '.device').replace(/\./g, '-');

export interface DevicePairing {
    connectionId: string;
    checkedIn: boolean;
}

export function devicePairing(app: App): DevicePairing | null {
    const stored: unknown = app.loadLocalStorage?.(DEVICE_PAIRING_STORAGE);
    if (!stored || typeof stored !== 'object') return null;
    const { connectionId, checkedIn } = stored as Partial<DevicePairing>;
    return typeof connectionId === 'string' && COMMUNITY_UUID_RE.test(connectionId) && typeof checkedIn === 'boolean'
        ? { connectionId, checkedIn }
        : null;
}

export function saveDevicePairing(app: App, pairing: DevicePairing): void {
    app.saveLocalStorage(DEVICE_PAIRING_STORAGE, pairing);
}

export function clearDevicePairing(app: App, connectionId: string | undefined): void {
    if (devicePairing(app)?.connectionId === connectionId && connectionId) {
        app.saveLocalStorage(DEVICE_PAIRING_STORAGE, null);
    }
}

export function devicePairingSecretId(connectionId: string): string {
    // Obsidian accepts at most 64 characters in a secret ID. Use the short
    // environment-specific prefix so the full connection UUID fits.
    return `${DEVICE_KEY_PREFIX}-${connectionId.toLowerCase()}`;
}

/** Use this vault's device key once the same connection arrives with its book settings. */
export function communityConnectionKeyId(app: App, connection: CommunityShareConnectionSettings): string | undefined {
    const paired = devicePairing(app);
    return paired && paired.connectionId === connection.connectionId
        ? devicePairingSecretId(paired.connectionId)
        : connection.secretId;
}

export async function readCommunityConnectionKey(app: App, connection: CommunityShareConnectionSettings): Promise<{ id: string; secret: string } | null> {
    if (!connection.connectionId || !connection.secretId) return null;
    const id = communityConnectionKeyId(app, connection);
    if (!id) return null;
    const secret = await getSecret(app, id);
    return secret ? { id, secret } : null;
}
