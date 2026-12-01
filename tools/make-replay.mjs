// Optional development tooling. The static viewer and its tests do not invoke it.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const driver = fileURLToPath(new URL('./replay-browser.py', import.meta.url));
const run = spawnSync('python3', [driver, ...process.argv.slice(2)], { stdio: 'inherit' });
if (run.error) console.error(run.error.message);
process.exitCode = run.status ?? 1;
