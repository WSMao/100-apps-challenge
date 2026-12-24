import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { defaultOutputDir } from './config.ts';
import { createRequestHandler } from './requestHandler.ts';

export interface ServiceOptions {
  port?: number;
  ytDlpPath?: string;
  ffmpegPath?: string;
  lookupTimeoutMs?: number;
  staticDir?: string;
  outputDir?: string;
  /** Where history and settings are kept. Without it they last only as long as the service. */
  dataDir?: string;
  relayAllowsAddress?: (address: string) => boolean;
  /** The command that opens files. macOS's `open`, unless a test says otherwise. */
  openerPath?: string;
  /** The command that asks for a folder. macOS's `osascript`, unless a test says otherwise. */
  pickerPath?: string;
}

export interface RunningService {
  address: AddressInfo;
  url: string;
  close(): Promise<void>;
}

export async function startService(options: ServiceOptions = {}): Promise<RunningService> {
  const handle = createRequestHandler({
    ytDlpPath: options.ytDlpPath ?? 'yt-dlp',
    ffmpegPath: options.ffmpegPath,
    lookupTimeoutMs: options.lookupTimeoutMs,
    staticDir: options.staticDir,
    relayAllowsAddress: options.relayAllowsAddress,
    outputDir: options.outputDir ?? defaultOutputDir,
    dataDir: options.dataDir,
    openerPath: options.openerPath,
    pickerPath: options.pickerPath,
  });
  const server = createServer(handle);
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    address,
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      });
      await handle.stop();
    },
  };
}
