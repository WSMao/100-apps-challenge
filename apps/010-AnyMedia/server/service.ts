import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequestHandler } from './requestHandler.ts';

export interface ServiceOptions {
  port?: number;
  ytDlpPath?: string;
  ffmpegPath?: string;
  lookupTimeoutMs?: number;
  staticDir?: string;
  relayAllowsAddress?: (address: string) => boolean;
}

export interface RunningService {
  address: AddressInfo;
  url: string;
  close(): Promise<void>;
}

export async function startService(options: ServiceOptions = {}): Promise<RunningService> {
  const server = createServer(
    createRequestHandler({
      ytDlpPath: options.ytDlpPath ?? 'yt-dlp',
      ffmpegPath: options.ffmpegPath,
      lookupTimeoutMs: options.lookupTimeoutMs,
      staticDir: options.staticDir,
      relayAllowsAddress: options.relayAllowsAddress,
    }),
  );
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    address,
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
