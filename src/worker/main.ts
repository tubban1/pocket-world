import { runWorker } from '../game/jobs.ts';
import { readConfig } from '../server/config.ts';
import { logger, openService } from '../server/service.ts';

const cfg = readConfig(), s = openService(cfg), stop = new AbortController();
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => stop.abort());
logger({ level: 'info', msg: 'worker_started', release: cfg.release });
logger({ level: 'info', msg: 'worker_stopped', ...(await runWorker(s.app, { worker: `worker-${process.pid}`, provider: s.provider, contracts: s.contracts, signal: stop.signal })) });
await s.app.db.end();
