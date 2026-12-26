/** `npm run contract` — write spec/mcp-tools.json from src/contracts/spec.ts. `--check` only compares. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { contract } from '../src/contracts/spec.ts';
const file = 'spec/mcp-tools.json', text = `${JSON.stringify(contract, null, 1)}\n`, now = existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '';
if (process.argv.includes('--check')) { if (now !== text) { console.error(`${file} is out of date. Run npm run contract.`); process.exit(1); } console.log(`${file}: ${contract.tools.length} tools, in step with its source`); }
else { writeFileSync(file, text); const size = (f: (t: any) => unknown) => Math.round(contract.tools.reduce((n, t) => n + JSON.stringify(f(t)).length, 0) / 1024); console.log(`${contract.tools.length} tools: inputs ${size((t) => [t.name, t.description, t.inputSchema])} KB, outputs ${size((t) => t.outputSchema)} KB`); }
