import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const pluginRoot = new URL('../plugins/omni-research/', import.meta.url);
const script = fileURLToPath(new URL('skills/omni-research/scripts/research-bundle.mjs', pluginRoot));
const plugin = JSON.parse(readFileSync(new URL('plugin.json', pluginRoot), 'utf8'));

function run(...args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'omni-research-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function writeDraft(root, name, data) {
  const file = join(root, name);
  writeFileSync(file, JSON.stringify(data));
  return file;
}

const original = {
  question: 'How did a standard develop?',
  scope: 'Public documentation through December 2026',
  summary: 'A working group released the first draft.',
  sources: [{ id: 'S1', url: 'https://example.org/draft', title: 'First draft', kind: 'primary', accessed_on: '2026-12-10' }],
  findings: [{ text: 'The group published a draft.', source_ids: ['S1'] }],
  timeline: [{ date: '2023-01', text: 'First draft', source_ids: ['S1'] }],
  conflicts: [],
  gaps: ['What changed before publication?'],
  stop_reason: 'Initial time budget reached',
};

test('saves a cited report and resumes from disk with independent format and producer versions', (t) => {
  const root = workspace(t);
  const initial = join(root, 'initial');
  const resumed = join(root, 'resumed');
  const originalDraft = writeDraft(root, 'original.json', original);
  const saved = run('save', originalDraft, initial);
  assert.equal(saved.status, 0, saved.stderr);
  const originalFile = join(initial, 'research.json');
  const bundle = JSON.parse(readFileSync(originalFile, 'utf8'));
  assert.equal(bundle.schema_version, 1);
  assert.equal(bundle.plugin_version, plugin.version);
  const savedReport = readFileSync(join(initial, 'report.md'), 'utf8');
  assert.match(savedReport, /https:\/\/example\.org\/draft/);
  assert.match(savedReport, /What changed before publication\?/);

  // A bundle produced by a different plugin version is still readable under schema 1.
  bundle.plugin_version = '0.0.9';
  writeFileSync(originalFile, JSON.stringify(bundle));
  const read = run('read', originalFile);
  assert.equal(read.status, 0, read.stderr);
  assert.deepEqual(JSON.parse(read.stdout).gaps, original.gaps);
  const next = writeDraft(root, 'follow-up.json', {
    summary: 'The final version changed one requirement.',
    sources: [{ id: 'S2', url: 'https://example.org/final', title: 'Final standard', kind: 'primary', accessed_on: '2026-12-10' }],
    findings: [{ text: 'One requirement changed between documents.', source_ids: ['S1', 'S2'] }],
    timeline: [{ date: '2024', text: 'Final publication', source_ids: ['S2'] }],
    conflicts: [],
    gaps: [],
    stop_reason: 'Matched the draft to the publication',
  });
  const continued = run('continue', originalFile, next, resumed);
  assert.equal(continued.status, 0, continued.stderr);
  const result = JSON.parse(readFileSync(join(resumed, 'research.json'), 'utf8'));
  assert.equal(result.question, original.question);
  assert.equal(result.plugin_version, plugin.version);
  assert.deepEqual(result.findings[1].source_ids, ['S1', 'S2']);
  assert.deepEqual(result.sources.map((source) => source.id), ['S1', 'S2']);
  assert.equal(JSON.parse(readFileSync(originalFile, 'utf8')).plugin_version, '0.0.9');
});

test('rejects an unsupported format, dangling sources and overwriting a saved result', (t) => {
  const root = workspace(t);
  const invalidFormat = writeDraft(root, 'future.json', { ...original, schema_version: 7, plugin_version: plugin.version });
  const unsupported = run('read', invalidFormat);
  assert.notEqual(unsupported.status, 0);
  assert.match(unsupported.stderr, /schema_version.*7/);

  const invalidCitation = writeDraft(root, 'broken.json', { ...original, findings: [{ text: 'Claim', source_ids: ['S9'] }] });
  const missingSource = run('save', invalidCitation, join(root, 'broken'));
  assert.notEqual(missingSource.status, 0);
  assert.match(missingSource.stderr, /unknown source.*S9/);

  const draft = writeDraft(root, 'original.json', original);
  const output = join(root, 'saved');
  const first = run('save', draft, output);
  assert.equal(first.status, 0, first.stderr);
  const content = readFileSync(join(output, 'research.json'), 'utf8');
  const retry = run('save', draft, output);
  assert.notEqual(retry.status, 0);
  assert.match(retry.stderr, /already exists/);
  assert.equal(readFileSync(join(output, 'research.json'), 'utf8'), content);
});
