import { loadConfig } from './config.ts';
import { startService } from './service.ts';

const service = await startService(loadConfig());
console.log(`AnyMedia 已啟動：${service.url}`);
