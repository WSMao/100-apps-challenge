import { loadConfig } from './config.ts';
import { startService } from './service.ts';

const service = await startService(loadConfig());
console.log(`AnyMedia 已啟動：${service.url}`);

// Closing stops running downloads and clears away their partial files.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.once(signal, () => void service.close().finally(() => process.exit()));
}
