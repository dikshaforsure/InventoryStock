// Observation only. No application database, authentication adapter or enrollment capability.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const clock = ts.transpileModule(readFileSync(new URL('../client/lease.ts', import.meta.url), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const html = `<!doctype html><meta charset=utf-8><title>SpectoV clock qualification</title>
<h1>Clock-only qualification</h1><p>Candidate ${revision}</p>
<button>Start 120-second observation</button><button id="mark">Mark observation</button><pre></pre>
<script type=module>
import { liveBudget, sample } from '/clock.js';
const screen = document.querySelector('pre');
const key = 'spectov-clock-probe';
let check, start, lastState;
const record = (event, detail) => {
  const entries = JSON.parse(localStorage.getItem(key) || '[]');
  entries.push({ candidate: '${revision}', event, sample: sample(), detail });
  localStorage.setItem(key, JSON.stringify(entries));
  screen.textContent = JSON.stringify(entries, null, 2);
};
record('new execution, locked');
document.querySelector('button').onclick = async () => {
  start = sample();
  const grant = await (await fetch('/observation', {cache:'no-store'})).json();
  check = liveBudget(start, grant);
  lastState = check(sample());
  record('observation', { start, grant, live: lastState });
};
function observe(event) {
  const now = sample();
  const live = check?.(now) ?? false;
  if (event !== 'tick' || live !== lastState) record(event, { live, elapsed: start && now.ticks - start.ticks });
  lastState = live;
}
document.querySelector('#mark').onclick = () => observe('operator mark');
setInterval(() => observe('tick'), 500);
for (const event of ['pagehide','freeze']) addEventListener(event, () => { check = undefined; observe(event); }, true);
for (const event of ['pageshow','visibilitychange','focus']) addEventListener(event, () => observe(event), true);
</script>`;
createServer((req,res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.url === '/observation') {
    const issued = Date.now();
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({ issued, serverNow: issued, expires: issued + 120000, qualified: true }));
  } else if (req.url === '/clock.js') {
    res.setHeader('Content-Type','text/javascript');
    res.end(clock);
  } else if (req.url === '/') {
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end(html);
  } else { res.writeHead(404).end(); }
}).listen(4185,'127.0.0.1', () => console.log('Clock-only probe at http://127.0.0.1:4185/'));
