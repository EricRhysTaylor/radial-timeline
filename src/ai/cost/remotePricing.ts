import { parsePricingFile, type ProviderPricingTable } from './providerPricing';
import { loadRemoteDataFile, type RemoteDataFileOptions, type RemoteDataFileResult } from '../registry/remoteDataFile';

export type RemotePricingOptions = Omit<RemoteDataFileOptions<ProviderPricingTable>, 'label' | 'parse'>;
export type RemotePricingLoadResult = RemoteDataFileResult<ProviderPricingTable>;

function parseRemotePayload(payload: unknown): ProviderPricingTable | null {
    const { table } = parsePricingFile(payload);
    return Object.keys(table).length > 0 ? table : null;
}

export function loadRemotePricing(options: RemotePricingOptions): Promise<RemotePricingLoadResult> {
    return loadRemoteDataFile({ ...options, label: 'pricing', parse: parseRemotePayload });
}
