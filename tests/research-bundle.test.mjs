import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

const koreanLabels = {
  title: '조사 보고서', question: '질문', scope: '범위', summary: '요약',
  findings: '확인한 사실', timeline: '사건 순서', conflicts: '상충하는 근거',
  gaps: '남은 질문', stop_reason: '종료 이유', sources: '출처',
  empty: '기록 없음.', primary: '원출처', independent: '독립 출처', other: '기타',
  published: '발행', accessed: '확인',
};

test('renders an initial report in the supplied language with validated citations', (t) => {
  const root = workspace(t);
  const draft = writeDraft(root, 'korean.json', {
    question: '표준은 어떻게 바뀌었나요?',
    scope: '공개된 표준 문서',
    summary: '첫 초안이 나왔습니다.',
    sources: [{ ...original.sources[0], title: '첫 초안', published_on: '2023-01' }],
    findings: [{ text: '위원회가 초안을 공개했습니다.', source_ids: ['S1'] }],
    timeline: [], conflicts: [], gaps: [], stop_reason: '공개된 초안을 확인했습니다.',
    report: { labels: koreanLabels },
  });
  const output = join(root, 'initial');
  const saved = run('save', draft, output);
  assert.equal(saved.status, 0, saved.stderr);
  const report = readFileSync(join(output, 'report.md'), 'utf8');
  assert.match(report, /^# 조사 보고서\n/);
  assert.match(report, /## 요약\n\n첫 초안이 나왔습니다\./);
  assert.match(report, /## 상충하는 근거\n\n- 기록 없음\./);
  assert.match(report, /위원회가 초안을 공개했습니다\. \[S1\]\(<https:\/\/example\.org\/draft>\)/);
  assert.match(report, /첫 초안 \(원출처, 발행 2023-01, 확인 2026-12-10\)/);
});

test('renders a different-language continuation while preserving the original and citation metadata', (t) => {
  const root = workspace(t);
  const initial = join(root, 'initial');
  const saved = run('save', writeDraft(root, 'english.json', original), initial);
  assert.equal(saved.status, 0, saved.stderr);
  const originalPath = join(initial, 'research.json');
  const originalContent = readFileSync(originalPath, 'utf8');
  const update = {
    scope: '공개된 표준 문서',
    summary: '최종 표준과 초안을 대조했습니다.',
    sources: [], findings: [], timeline: [], conflicts: [], gaps: [],
    stop_reason: '초안의 발행일을 확인했습니다.',
    report: {
      labels: koreanLabels,
      question: '표준은 어떻게 바뀌었나요?',
      previous: {
        source_titles: ['첫 초안'], findings: ['위원회가 초안을 공개했습니다.'],
        timeline: ['첫 초안 발행'], conflicts: [],
      },
    },
  };
  const malformedUpdate = {
    ...update, report: { ...update.report, previous: { ...update.report.previous, timeline: [] } },
  };
  const invalid = join(root, 'invalid');
  const rejected = run('continue', originalPath, writeDraft(root, 'bad.json', malformedUpdate), invalid);
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /report\.previous\.timeline.*1/);
  assert.equal(existsSync(invalid), false);

  const resumed = join(root, 'resumed');
  const continued = run('continue', originalPath, writeDraft(root, 'translated.json', update), resumed);
  assert.equal(continued.status, 0, continued.stderr);
  const report = readFileSync(join(resumed, 'report.md'), 'utf8');
  assert.match(report, /\*\*질문\*\* 표준은 어떻게 바뀌었나요\?/);
  assert.match(report, /\*\*2023-01\*\* 첫 초안 발행 \[S1\]\(<https:\/\/example\.org\/draft>\)/);
  assert.doesNotMatch(report, /First draft|The group published a draft|How did a standard develop/);

  const read = run('read', join(resumed, 'research.json'));
  assert.equal(read.status, 0, read.stderr);
  const result = JSON.parse(read.stdout);
  assert.equal(result.question, original.question);
  assert.equal(result.findings[0].text, '위원회가 초안을 공개했습니다.');
  assert.deepEqual(result.findings[0].source_ids, original.findings[0].source_ids);
  assert.equal(result.timeline[0].date, original.timeline[0].date);
  assert.deepEqual(result.sources[0], { ...original.sources[0], title: '첫 초안' });
  assert.equal(readFileSync(originalPath, 'utf8'), originalContent);
});

function jsonResult(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

const plan = {
  question: original.question,
  scope: original.scope,
  leads: [
    { question: 'What changed?', priority: 'normal', reason: 'Compare documents.' },
    { question: 'Who produced the first draft?', priority: 'high', reason: 'Establish the origin.' },
  ],
};

const firstRound = {
  number: 1, lead_id: 'L2', queries: ['standard draft minutes'], visited_source_ids: ['S1'],
  sources: original.sources, findings: original.findings, outcome: 'resolved', reason: 'Located the first draft.',
  leads: [{ question: 'What did the committee vote on?', priority: 'high', reason: 'The draft cites a vote.', discovered_from: ['S1'] }],
};

test('checkpoints a prioritized discovery, publishes its trace and continues without dropping open leads', (t) => {
  const root = workspace(t);
  const checkpoint = join(root, 'checkpoint');
  const started = jsonResult('start', writeDraft(root, 'plan.json', { ...plan, limits: { max_rounds: 1 } }), checkpoint);
  assert.equal(started.decision.next_lead_id, 'L2');
  const early = run('finish', checkpoint, writeDraft(root, 'early.json', { summary: 'Premature.' }), join(root, 'early'));
  assert.match(early.stderr, /frontier.*next lead/i);

  const roundFile = writeDraft(root, 'round.json', firstRound);
  jsonResult('record', checkpoint, roundFile);
  const resumed = jsonResult('frontier', checkpoint);
  assert.equal(resumed.decision.stop_kind, 'round_budget');
  const { discovered_at: discoveredAt, ...child } = resumed.leads[2];
  assert.match(discoveredAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(child, {
    id: 'L3', question: firstRound.leads[0].question, priority: 'high', reason: firstRound.leads[0].reason,
    parent_lead_id: 'L2', discovered_from: ['S1'], depth: 1, status: 'pending',
  });
  assert.equal(resumed.usage.new_findings, 1);
  assert.equal(resumed.usage.searches, 1);
  assert.deepEqual(resumed.coverage, { pending: 2, resolved: 1, blocked: 0, excluded: 0 });
  assert.notEqual(run('record', checkpoint, roundFile).status, 0);

  const saved = jsonResult('finish', checkpoint, writeDraft(root, 'summary.json', { summary: original.summary }), join(root, 'result'));
  const parentContent = readFileSync(saved.research, 'utf8');
  const bundle = jsonResult('read', saved.research);
  assert.equal(bundle.schema_version, 2);
  assert.equal(bundle.exploration.runs[0].id, started.run_id);
  assert.deepEqual(bundle.exploration.runs[0].rounds[0].queries, firstRound.queries);
  assert.deepEqual(bundle.gaps, [plan.leads[0].question, firstRound.leads[0].question]);
  assert.match(readFileSync(saved.report, 'utf8'), /What did the committee vote on\?/);

  const continued = join(root, 'continued');
  const second = jsonResult('start', writeDraft(root, 'continue.json', { limits: { max_rounds: 1 } }), continued, saved.research);
  assert.equal(second.decision.next_lead_id, 'L3');
  assert.deepEqual(second.prior_searches, firstRound.queries);
  jsonResult('record', continued, writeDraft(root, 'second-round.json', {
    number: 1, lead_id: 'L3', queries: [], visited_source_ids: ['S1'], sources: [], findings: [], leads: [],
    outcome: 'resolved', reason: 'The linked draft confirms the committee vote.',
  }));
  const next = jsonResult('finish', continued, writeDraft(root, 'next.json', { summary: 'The vote was confirmed.' }), join(root, 'next'));
  const updated = jsonResult('read', next.research);
  assert.equal(updated.exploration.runs[1].parent_run_id, started.run_id);
  assert.equal(updated.exploration.runs[1].usage.reused_sources, 1);
  assert.deepEqual(updated.gaps, [plan.leads[0].question]);
  assert.deepEqual(updated.sources, bundle.sources);
  assert.equal(readFileSync(saved.research, 'utf8'), parentContent);
});

test('rejects duplicate sources and searches, reserves the budget and protects high-priority leads from low gain stops', (t) => {
  const root = workspace(t);
  const checkpoint = join(root, 'checkpoint');
  jsonResult('start', writeDraft(root, 'plan.json', { ...plan, limits: { max_searches: 2, low_gain_rounds: 1 } }), checkpoint);
  jsonResult('record', checkpoint, writeDraft(root, 'first.json', firstRound));
  const next = {
    number: 2, lead_id: 'L3', queries: ['committee vote'], visited_source_ids: ['S1'], sources: [], findings: [], leads: [],
    outcome: 'pending', reason: 'The draft points to separate meeting minutes.',
  };
  const reject = (name, round, pattern) => {
    const result = run('record', checkpoint, writeDraft(root, `${name}.json`, round));
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, pattern);
    assert.equal(jsonResult('frontier', checkpoint).decision.next_lead_id, 'L3');
  };
  reject('wrong-lead', { ...next, lead_id: 'L1' }, /next lead.*L3/i);
  reject('too-many', { ...next, queries: ['committee minutes', 'committee agenda'] }, /search budget/i);
  reject('duplicate-search', { ...next, queries: [' STANDARD   DRAFT MINUTES '] }, /already recorded/i);
  reject('duplicate-url', {
    ...next, sources: [{ ...original.sources[0], id: 'S2', url: 'https://EXAMPLE.ORG:443/draft?utm_source=test#section' }],
  }, /already recorded.*S1/i);
  reject('unsupported-child', {
    ...next, leads: [{ ...firstRound.leads[0], question: 'Another trail?', discovered_from: ['S9'] }],
  }, /must cite.*inspected source/i);

  const after = jsonResult('record', checkpoint, writeDraft(root, 'valid.json', next));
  assert.equal(after.usage.low_gain_streak, 1);
  assert.equal(after.decision.next_lead_id, 'L3');
  assert.equal(after.decision.remaining_searches, 0);
  const stopped = jsonResult('record', checkpoint, writeDraft(root, 'blocked.json', {
    ...next, number: 3, queries: [], visited_source_ids: [], attempted_urls: ['https://example.org/minutes'],
    outcome: 'blocked', reason: 'The committee minutes are inaccessible.',
  }));
  assert.equal(stopped.decision.stop_kind, 'low_gain');
  assert.equal(stopped.leads[2].status, 'blocked');
});

test('upgrades a released-format save by carrying its gaps and preserves localized report citations', (t) => {
  const root = workspace(t);
  const originalFile = writeDraft(root, 'legacy.json', { ...original, schema_version: 1, plugin_version: '0.1.0' });
  const content = readFileSync(originalFile, 'utf8');
  const checkpoint = join(root, 'checkpoint');
  const started = jsonResult('start', writeDraft(root, 'follow-up.json', {}), checkpoint, originalFile);
  assert.equal(started.leads[0].question, original.gaps[0]);
  const saved = jsonResult('finish', checkpoint, writeDraft(root, 'summary.json', {
    summary: '시간 한도에 도달했습니다.', user_limit: '사용자가 정한 시간 한도',
    report: { labels: koreanLabels, question: '표준은 어떻게 바뀌었나요?', previous: { findings: ['위원회가 초안을 공개했습니다.'] } },
  }), join(root, 'result'));
  const result = jsonResult('read', saved.research);
  assert.equal(result.exploration.runs[0].decision.stop_kind, 'user_limit');
  assert.deepEqual(result.gaps, original.gaps);
  assert.deepEqual(result.findings, original.findings);
  assert.match(readFileSync(saved.report, 'utf8'), /위원회가 초안을 공개했습니다\. \[S1\]/);
  assert.equal(readFileSync(originalFile, 'utf8'), content);
});

test('commits only one competing round and leaves depth-limited leads available for a later run', async (t) => {
  const root = workspace(t);
  const checkpoint = join(root, 'checkpoint');
  jsonResult('start', writeDraft(root, 'plan.json', { ...plan, leads: [plan.leads[1]], limits: { max_depth: 0 } }), checkpoint);
  const round = { ...firstRound, lead_id: 'L1' };
  const competingFiles = [
    writeDraft(root, 'first.json', round),
    writeDraft(root, 'second.json', { ...round, queries: ['alternative draft minutes'] }),
  ];
  const statuses = await Promise.all(competingFiles.map((file) => new Promise((resolve) => {
    execFile(process.execPath, [script, 'record', checkpoint, file], (error, stdout) => {
      resolve(error ? null : JSON.parse(stdout));
    });
  })));
  const successes = statuses.filter(Boolean);
  assert.equal(successes.length, 1);
  const state = jsonResult('frontier', checkpoint);
  assert.deepEqual(state, successes[0]);
  assert.equal(state.decision.stop_kind, 'depth_limit');

  const saved = jsonResult('finish', checkpoint, writeDraft(root, 'summary.json', { summary: original.summary }), join(root, 'result'));
  const bundle = jsonResult('read', saved.research);
  const tampered = { ...bundle, gaps: [] };
  assert.match(run('read', writeDraft(root, 'tampered.json', tampered)).stderr, /does not match its exploration history/);
  const next = join(root, 'next');
  const continued = jsonResult('start', writeDraft(root, 'next.json', { limits: { max_depth: 1, max_searches: 0 } }), next, saved.research);
  assert.equal(continued.decision.next_lead_id, 'L2');
  assert.equal(continued.decision.remaining_searches, 0);
  const limited = jsonResult('finish', next, writeDraft(root, 'limit.json', {
    summary: original.summary, search_limit: 'Locating the minutes requires another query.',
  }), join(root, 'limited'));
  const retained = jsonResult('read', limited.research);
  assert.equal(retained.exploration.runs[1].decision.stop_kind, 'search_budget');
  assert.deepEqual(retained.gaps, bundle.gaps);
});

test('preserves an access failure even without evidence and lets a later run reopen the blocked lead', (t) => {
  const root = workspace(t);
  const checkpoint = join(root, 'blocked');
  jsonResult('start', writeDraft(root, 'plan.json', { ...plan, leads: [plan.leads[1]] }), checkpoint);
  const blocked = jsonResult('record', checkpoint, writeDraft(root, 'blocked.json', {
    number: 1, lead_id: 'L1', queries: [], visited_source_ids: [], attempted_urls: [original.sources[0].url],
    sources: [], findings: [], leads: [], outcome: 'blocked', reason: 'The document could not be opened.',
  }));
  assert.equal(blocked.decision.stop_kind, 'blocked');
  const partial = jsonResult('finish', checkpoint, writeDraft(root, 'partial.json', { summary: 'No evidence could be inspected.' }), join(root, 'partial'));
  const saved = jsonResult('read', partial.research);
  assert.deepEqual(saved.sources, []);
  assert.deepEqual(saved.findings, []);
  assert.deepEqual(saved.gaps, [plan.leads[1].question]);

  const next = join(root, 'retry');
  const resumed = jsonResult('start', writeDraft(root, 'retry.json', { reopen_lead_ids: ['L1'] }), next, partial.research);
  assert.equal(resumed.decision.next_lead_id, 'L1');
  jsonResult('record', next, writeDraft(root, 'available.json', { ...firstRound, lead_id: 'L1', leads: [] }));
  const finished = jsonResult('finish', next, writeDraft(root, 'finished.json', { summary: original.summary }), join(root, 'finished'));
  const recovered = jsonResult('read', finished.research);
  assert.deepEqual(recovered.findings, original.findings);
  assert.deepEqual(recovered.gaps, []);
  assert.equal(recovered.exploration.runs[0].decision.stop_kind, 'blocked');
  assert.equal(recovered.exploration.runs[1].decision.stop_kind, 'frontier_exhausted');
});
