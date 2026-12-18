import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const deps = process.env.GROCERY_COVERAGE_DEPS
  ? createRequire(pathToFileURL(join(process.env.GROCERY_COVERAGE_DEPS, 'package.json')))
  : require;
const { tokenizer } = deps('acorn');
const { mergeProcessCovs } = deps('@bcoe/v8-coverage');
const { createFileCoverage } = deps('istanbul-lib-coverage');
const convertCoverage = deps('v8-to-istanbul');
const appRoot = fileURLToPath(new URL('../', import.meta.url));
const testsDir = fileURLToPath(new URL('./', import.meta.url));
const target = Number(process.argv[2] ?? '0');
if (!Number.isFinite(target) || target < 0 || target > 100) throw new Error('Expected a line coverage threshold from 0 to 100.');

const scratch = mkdtempSync(join(tmpdir(), 'grocery-line-coverage-'));
try {
  const browserPath = join(scratch, 'browser-coverage.json');
  const tests = readdirSync(testsDir).filter(name => name.endsWith('.test.mjs')).map(name => join(testsDir, name));
  const result = spawnSync(process.execPath, ['--test', ...tests], {
    env: { ...process.env, NODE_V8_COVERAGE: scratch, GROCERY_BROWSER_COVERAGE_PATH: browserPath },
    stdio: 'inherit',
  });
  if (result.status !== 0) throw result.error ?? new Error('A test failed; coverage is not valid.');
  const { pageUrl, coverage } = JSON.parse(readFileSync(browserPath));
  const html = readFileSync(join(appRoot, 'index.html'), 'utf8');
  const inline = html.match(/<script type="module">([^]*?)<\/script>/)?.[1];
  if (!inline || !coverage.some(script => script.url === pageUrl && script.source === inline)) throw new Error('Missing browser coverage for the inline app module.');
  const moduleNames = readdirSync(join(appRoot, 'src')).filter(name => name.endsWith('.js')).map(name => `src/${name}`);
  const names = ['index.html inline module', 'setup-wizard.mjs', ...moduleNames];
  const urlFor = name => pathToFileURL(join(appRoot, name)).href;
  const sources = new Map(names.map(name => [name, name === names[0] ? inline : readFileSync(join(appRoot, name), 'utf8')]));
  const allowed = new Set(names.map(urlFor));
  const browserRuns = coverage.flatMap(script => {
    if (!script.url.startsWith(new URL('./', pageUrl).href)) return [];
    const name = script.url === pageUrl ? names[0] : script.url.slice(new URL('./', pageUrl).href.length);
    if (!sources.has(name) || script.source !== sources.get(name)) return [];
    return [{ result: [{ scriptId: '0', url: urlFor(name), functions: script.functions }] }];
  });
  const nodeRuns = readdirSync(scratch).filter(name => name.startsWith('coverage-')).map(name => ({
    result: JSON.parse(readFileSync(join(scratch, basename(name)))).result.filter(script => allowed.has(script.url)),
  }));
  const merged = new Map(mergeProcessCovs([...nodeRuns, ...browserRuns]).result.map(script => [script.url, script.functions]));
  let total = 0, covered = 0;
  console.log('\nGrocery executable JavaScript line coverage (browser + Node; tests and external SDK excluded)');
  for (const [name, source] of sources) {
    const convert = convertCoverage(join(appRoot, name), 0, { source });
    await convert.load();
    convert.applyCoverage(merged.get(urlFor(name)) ?? [{ functionName: '', isBlockCoverage: true,
      ranges: [{ startOffset: 0, endOffset: source.length, count: 0 }] }]);
    const rawLines = createFileCoverage(Object.values(convert.toIstanbul())[0]).getLineCoverage();
    const codeLines = new Set();
    for (const token of tokenizer(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true })) {
      for (let line = token.loc.start.line; line <= token.loc.end.line; line++) codeLines.add(line);
    }
    const lineCoverage = Object.fromEntries([...codeLines].map(line => [line, rawLines[line] ?? 0]));
    const lines = Object.values(lineCoverage);
    if (process.env.GROCERY_COVERAGE_DETAILS) {
      const missed = Object.entries(lineCoverage).filter(([, count]) => !count).map(([line]) => Number(line));
      console.log('UNCOVERED ' + name + ': ' + missed.join(','));
    }
    const hits = lines.filter(value => value > 0).length;
    total += lines.length;
    covered += hits;
    console.log(`${String(lines.length ? (100 * hits / lines.length).toFixed(1) : 'n/a').padStart(5)}%  ${hits}/${lines.length}  ${name}`);
  }
  if (!total || !covered) throw new Error('No executable lines were measured.');
  const score = 100 * covered / total;
  console.log(`${score.toFixed(2)}% total (${covered}/${total} lines)`);
  if (score < target) { console.error(`Coverage is below the requested ${target}% threshold.`); process.exitCode = 1; }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
