import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('research-evaluation.mjs', import.meta.url));

test('compares reviewed findings under matched conditions and keeps the scoring rubric out of the prompt', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'omni-evaluation-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const conditions = { case_id: 'redis-valkey', model: 'same-model', tools: 'public search', run_date: '2026-12-10', max_searches: 6 };
  const observed = { status: 'found', note: 'Checked against primary source.', urls: ['https://example.org/source'] };
  const missing = { status: 'missing', note: 'No cited finding.', urls: [] };
  const checks = { 'redis-license': observed, 'valkey-origin': observed, governance: missing, 'redis8-agpl': missing };
  const baseline = { arm: 'plain-codex', conditions, artifact: 'baseline.md', usage: { searches: 5, tokens: null }, checks };
  const candidate = { ...baseline, arm: 'omni', artifact: 'omni.md', checks: { ...checks, 'redis8-agpl': observed } };
  const save = (file, value) => {
    const path = join(dir, file);
    writeFileSync(path, JSON.stringify(value));
    return path;
  };

  const prompt = run('prompt', conditions.case_id, '6');
  assert.equal(prompt.status, 0, prompt.stderr);
  assert.match(prompt.stdout, /2025-06-30/);
  assert.doesNotMatch(prompt.stdout, /AGPL|7\.2\.4|7\.4/);

  const baselineFile = save('baseline.json', baseline);
  const compare = (value) => run('compare', baselineFile, save('candidate.json', value));
  const result = compare(candidate);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).delta, { core_found: 0, indirect_found: 1 });
  assert.match(compare({ ...candidate, conditions: { ...conditions, max_searches: 7 } }).stderr, /same conditions/i);
  assert.match(compare({ ...candidate, usage: { searches: 7 } }).stderr, /search budget/i);
  assert.match(compare({ ...candidate, checks: { ...checks, 'redis8-agpl': { ...observed, urls: [] } } }).stderr, /evidence URL/i);
});
