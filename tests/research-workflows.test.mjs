import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../plugins/omni-research/skills/omni-research/scripts/research-bundle.mjs', import.meta.url));

function run(...args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

function command(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'omni-workflows-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function write(root, name, value) {
  const file = join(root, name);
  writeFileSync(file, JSON.stringify(value));
  return file;
}

function read(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function source(id, title, path, published_on, accessed_on = '2026-02-10') {
  return { id, title, url: `https://example.org/${path}`, kind: 'primary', published_on, accessed_on };
}

function lead(question, dimension) {
  return { question, priority: 'high', reason: 'Could change the answer.', dimension };
}

function round(number, lead_id, query, sources = [], findings = []) {
  return {
    number, lead_id, queries: [query], sources, visited_source_ids: sources.map(({ id }) => id),
    findings, leads: [], outcome: 'pending', reason: 'A documented search attempt.',
  };
}

const question = 'When does the revised standard apply?';
const scope = 'Public versions and implementation notes';
const initialSource = source('S1', 'Official adoption schedule', 'standard', '2026-01-10', '2026-02-01');
const initialFinding = { text: 'The standard applies in April.', source_ids: ['S1'] };

test('updates a saved investigation with new publications, older discoveries and a revised passage at the same URL', (t) => {
  const root = workspace(t);
  const first = join(root, 'first');
  const baseline = join(root, 'baseline');
  const draft = write(root, 'first-plan.json', { question, scope, leads: [lead('Read the published schedule.')] });
  command('start', draft, first);
  const originalRound = round(1, 'L1', 'published standard', [initialSource], [{
    ...initialFinding, relation: 'new',
    excerpts: [{ source_id: 'S1', locator: 'Effective date', quote: 'Effective April 1.' }],
  }]);
  command('record', first, write(root, 'first-round.json', originalRound));
  const saved = command('finish', first, write(root, 'first-final.json', {
    summary: initialFinding.text, user_limit: 'End first investigation.',
    evidence: { observations: [{ source_id: 'S1', locator: 'Effective date', quote: 'Effective April 1.', observed_on: '2026-02-01' }] },
  }), baseline).research;
  const before = readFileSync(saved, 'utf8');

  const plan = command('review-plan', 'update', saved, '2026-02-01', '2026-02-10');
  assert.ok(plan.leads.length >= 2);
  assert.ok(command('review-plan', 'audit', saved).leads.length >= 2);
  const checkpoint = join(root, 'update-checkpoint');
  const start = command('start', write(root, 'review-plan.json', plan), checkpoint, saved);
  const newer = source('S2', 'New implementation note', 'implementation', '2026-02-05');
  const older = source('S3', 'Overlooked consultation', 'consultation', '2025');
  const undated = source('S4', 'Undated account', 'account');
  const next = round(start.next_round, start.decision.next_lead_id, 'standard implementation update', [newer, older, undated], [{
    text: 'The effective date moved to May.', source_ids: ['S1', 'S2'], relation: 'contradicts',
    related_finding_ids: ['F1'],
  }]);
  next.visited_source_ids.push('S1');
  next.route_attempts = [{ route: 'web', target: 'standard implementation update', status: 'found' }];
  command('record', checkpoint, write(root, 'review-round.json', next));

  const output = join(root, 'update');
  const finishDraft = write(root, 'review-final.json', {
    summary: 'A revision moves the effective date to May.', user_limit: 'Completed this review.',
    evidence: {
      observations: [{ source_id: 'S1', locator: 'Effective date', quote: 'Effective May 1.', observed_on: '2026-02-10' }],
      source_relations: [{ from_source_id: 'S2', to_source_id: 'S1', relation: 'cites', locator: 'Schedule', quote: 'See the official schedule.' }],
    },
  });
  const preview = command('review-preview', checkpoint, finishDraft);
  assert.equal(existsSync(output), false);
  const result = command('finish', checkpoint, finishDraft, output);
  const review = read(result.review);
  assert.deepEqual(review, preview);
  assert.deepEqual(review.new_sources.map(({ source_id, classification }) => [source_id, classification]), [
    ['S2', 'published_in_window'], ['S3', 'previously_unseen'], ['S4', 'date_uncertain'],
  ]);
  assert.equal(review.source_comparisons[0].classification, 'changed_excerpt');
  assert.equal(review.source_comparisons[0].before.quote, 'Effective April 1.');
  assert.equal(review.source_comparisons[0].after.quote, 'Effective May 1.');
  assert.deepEqual(review.claim_changes[0].previous_finding_ids, ['F1']);
  assert.equal(review.route_attempts[0].status, 'found');
  assert.equal(review.material_change, true);
  assert.match(readFileSync(result.report, 'utf8'), /https:\/\/example\.org\/implementation/);
  assert.equal(command('read', result.research).review.mode, 'update');
  assert.equal(readFileSync(saved, 'utf8'), before);

  const watch = write(root, 'watch.json', { baseline: saved, output_root: root, interval_days: 7 });
  const recent = command('monitor-plan', watch, '2026-02-14');
  assert.equal(recent.due, false);
  assert.equal(recent.next_on, '2026-02-17');
  const due = command('monitor-plan', watch, '2026-02-18');
  assert.equal(due.due, true);
  assert.equal(due.baseline, result.research);
  assert.equal(due.plan.review.since, '2026-02-10');
  command('start', write(root, 'monitor-next.json', due.plan), due.checkpoint, due.baseline);
  const retry = command('monitor-plan', watch, '2026-02-19');
  assert.equal(retry.checkpoint, due.checkpoint);
  assert.equal(retry.plan.review.through, '2026-02-18');

  const exported = command('export', root, join(root, 'review-graph'));
  const graph = read(exported.graph);
  assert.ok(graph.relationships.some(({ relation }) => relation === 'contradicts'));
  assert.ok(graph.relationships.some(({ relation }) => relation === 'cites'));
  assert.ok(graph.observations.some(({ quote }) => quote === 'Effective May 1.'));
});

test('audits common origins and preserves missing coverage and failed source routes', (t) => {
  const root = workspace(t);
  const previous = command('save', write(root, 'prior.json', {
    question, scope, summary: initialFinding.text,
    sources: [initialSource],
    findings: [initialFinding], timeline: [], conflicts: [], gaps: ['Which committee approved the change?'],
    stop_reason: 'Investigate the committee next.',
  }), join(root, 'prior')).research;
  const plan = command('review-plan', 'audit', previous, '2026-02-01', '2026-02-10');
  const checkpoint = join(root, 'audit-checkpoint');
  const start = command('start', write(root, 'audit-plan.json', plan), checkpoint, previous);
  const copy = { ...source('S2', 'Reprinted schedule', 'copy', '2026-01-22'), kind: 'other' };
  const draft = round(start.next_round, start.decision.next_lead_id, 'wayback: schedule approval', [copy], [{
    text: 'The April date is specified in the same schedule.', source_ids: ['S1', 'S2'],
    relation: 'refines', related_finding_ids: ['F1'],
  }]);
  draft.visited_source_ids.push('S1');
  draft.route_attempts = [{ route: 'wayback', target: 'schedule approval', status: 'unavailable' }];
  command('record', checkpoint, write(root, 'audit-round.json', draft));
  const invalid = run('finish', checkpoint, write(root, 'unseen.json', {
    summary: 'Review', user_limit: 'End audit.',
    evidence: { observations: [{ source_id: 'S8', locator: 'Schedule', quote: 'In April', observed_on: '2026-02-10' }] },
  }), join(root, 'invalid'));
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /unknown source S8/);
  const saved = command('finish', checkpoint, write(root, 'audit-final.json', {
    summary: 'The reprint points to the same schedule.', user_limit: 'End audit.',
    evidence: { source_relations: [{ from_source_id: 'S2', to_source_id: 'S1', relation: 'reprints', locator: 'Byline', quote: 'Reprinted from the official schedule.' }] },
  }), join(root, 'audit'));
  const review = read(saved.review);
  assert.deepEqual(review.evidence_origins[1].origins, [initialSource.url]);
  assert.ok(review.gaps_after.includes(review.gaps_before[0]));
  assert.equal(review.route_attempts[0].status, 'unavailable');
  const continuation = command('start', write(root, 'continued-plan.json', { leads: [lead('Review the board vote.')] }),
    join(root, 'continued'), saved.research);
  assert.equal(continuation.next_finding_id, 'F3');
});

test('uses a dated archive to establish a missing old passage in a legacy investigation', (t) => {
  const root = workspace(t);
  const previous = command('save', write(root, 'legacy.json', {
    question, scope, summary: initialFinding.text, sources: [initialSource], findings: [initialFinding],
    timeline: [], conflicts: [], gaps: [], stop_reason: 'Published date recorded.',
  }), join(root, 'legacy')).research;
  const plan = command('review-plan', 'update', previous, '2026-02-01', '2026-02-10');
  const checkpoint = join(root, 'checkpoint');
  const start = command('start', write(root, 'plan.json', plan), checkpoint, previous);
  const archived = {
    ...source('S2', 'Archived schedule', 'archive'),
    url: 'https://web.archive.org/web/20260129120000/https://example.org/standard',
  };
  const update = round(start.next_round, start.decision.next_lead_id, 'wayback: official schedule', [archived]);
  update.visited_source_ids.push('S1');
  command('record', checkpoint, write(root, 'round.json', update));
  const result = command('finish', checkpoint, write(root, 'finish.json', {
    summary: 'The current and archived schedules differ.', user_limit: 'Checked the known schedule.',
    evidence: {
      source_relations: [{
        from_source_id: 'S2', to_source_id: 'S1', relation: 'archives', locator: 'Archive header', quote: 'Captured on January 29.',
      }],
      observations: [
        { source_id: 'S2', locator: 'Effective date', quote: 'Effective April 1.', observed_on: '2026-02-10', captured_on: '2026-01-29' },
        { source_id: 'S1', locator: 'Effective date', quote: 'Effective May 1.', observed_on: '2026-02-10' },
      ],
    },
  }), join(root, 'updated'));
  const review = read(result.review);
  const [comparison] = review.source_comparisons;
  assert.equal(review.new_sources[0].classification, 'archive_capture');
  assert.equal(comparison.classification, 'changed_excerpt');
  assert.equal(comparison.before.source_id, 'S2');
  assert.equal(comparison.before.captured_on, '2026-01-29');
  assert.equal(comparison.after.source_id, 'S1');
});

test('commits two parallel branches in one checkpoint and replays their reserved budgets', (t) => {
  const root = workspace(t);
  const checkpoint = join(root, 'checkpoint');
  const draft = write(root, 'plan.json', {
    question, scope, dimensions: ['schedule', 'commentary'],
    leads: [lead('What does the governing document say?', 'schedule'), lead('What do independent accounts say?', 'commentary')],
    limits: { max_rounds: 2, max_searches: 2 },
  });
  command('start', draft, checkpoint);
  const work = command('batch', checkpoint);
  assert.deepEqual(work.slots.map(({ number, lead_id, max_searches }) => [number, lead_id, max_searches]), [[1, 'L1', 1], [2, 'L2', 1]]);
  const first = round(1, 'L1', 'governing document');
  const second = round(2, 'L2', 'independent accounts');
  const rejected = run('record-batch', checkpoint, write(root, 'invalid.json', [first, { ...second, queries: ['one', 'two'] }]));
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /search budget/);
  assert.equal(command('frontier', checkpoint).next_round, 1);
  assert.equal(command('record-batch', checkpoint, write(root, 'batch.json', [first, second])).usage.searches, 2);
  assert.equal(command('frontier', checkpoint, '--full').round_history.length, 2);
  const saved = command('finish', checkpoint, write(root, 'finish.json', { summary: 'Searched two independent paths.' }), join(root, 'output'));
  assert.equal(command('read', saved.research).exploration.runs[0].rounds.length, 2);
  assert.notEqual(run('record-batch', checkpoint, write(root, 'repeat.json', [first, second])).status, 0);
});

test('finds evidence across investigations, imports selected findings and exports stable source relationships', (t) => {
  const root = workspace(t);
  function legacy(folder, input) {
    return command('save', write(root, `${folder}.json`, {
      question, scope, summary: input.findings[0].text, timeline: [], conflicts: [], gaps: [],
      stop_reason: 'Finished', ...input,
    }), join(root, folder)).research;
  }
  const first = legacy('adoption', { sources: [initialSource], findings: [initialFinding] });
  const second = legacy('enforcement', {
    question: 'How is the revised standard enforced?',
    sources: [{ ...initialSource, id: 'S7', url: initialSource.url + '?utm_source=mail' }],
    findings: [{ text: 'The revised standard is enforced by the board.', source_ids: ['S7'] }],
  });
  const matches = command('lookup', root, 'enforced board');
  assert.equal(matches.matches.length, 1);
  assert.equal(matches.matches[0].path, second);
  const checkpoint = join(root, 'reused');
  command('start', write(root, 'seed-plan.json', {
    question: 'Is the April date enforceable?', scope, leads: [lead('Check enforcement.')],
    reuse: [{ path: first, finding_ids: ['F1'] }, { path: second, finding_ids: ['F1'] }],
  }), checkpoint);
  const seeded = command('frontier', checkpoint, '--full');
  assert.equal(seeded.sources.length, 1);
  assert.deepEqual(seeded.findings.map(({ source_ids }) => source_ids), [['S1'], ['S1']]);
  const result = command('finish', checkpoint, write(root, 'seed-final.json', {
    summary: 'Reused the published date and enforcement evidence.', user_limit: 'No new searches requested.',
  }), join(root, 'combined'));
  assert.equal(command('read', result.research).evidence.reuse.length, 2);
  const exported = command('export', root, join(root, 'export'));
  const graph = read(exported.graph);
  assert.equal(graph.sources.length, 1);
  assert.equal(graph.claims.length, 2);
  assert.equal(graph.relationships.filter(({ relation }) => relation === 'supported_by').length, 2);
  assert.ok(existsSync(join(root, 'export', 'claims.jsonl')));
});

test('queries scholarly metadata and archive snapshots without treating candidates or network errors as evidence', async () => {
  const { discover } = await import('../plugins/omni-research/skills/omni-research/scripts/research-discovery.mjs');
  const seen = [];
  const provider = async (url) => {
    seen.push(url);
    if (url.hostname === 'api.crossref.org') {
      return Response.json({ message: { items: [{ DOI: '10.1234/example', title: ['A paper'] }] } });
    }
    return Response.json({ archived_snapshots: { closest: {
      available: true, status: '200', timestamp: '20260201120000',
      url: 'http://web.archive.org/web/20260201120000/https://example.org/standard',
    } } });
  };
  const literature = await discover('crossref', 'standard adoption', undefined, provider);
  assert.equal(seen[0].searchParams.get('query.bibliographic'), 'standard adoption');
  assert.equal(literature.candidates[0].url, 'https://doi.org/10.1234/example');
  const archive = await discover('wayback', initialSource.url, '2026-02-01', provider);
  assert.equal(seen[1].searchParams.get('timestamp'), '20260201');
  assert.equal(archive.candidates[0].captured_on, '2026-02-01');
  assert.match(archive.candidates[0].url, /^https:\/\/web\.archive\.org\/web\//);
  const failed = await discover('wayback', initialSource.url, undefined, async () => { throw new Error('offline'); });
  assert.equal(failed.status, 'unavailable');
  assert.deepEqual(failed.candidates, []);
  const absent = await discover('wayback', initialSource.url, undefined,
    async () => Response.json({ archived_snapshots: {} }));
  assert.equal(absent.status, 'no_results');
});
