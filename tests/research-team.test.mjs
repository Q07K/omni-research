import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { assignments, runTeam, teamDrafts } from '../plugins/omni-research/skills/omni-research/scripts/research-team.mjs';
import { applyBatch, frontierStatus, parallelWork, restoreRun, startRun } from '../plugins/omni-research/skills/omni-research/scripts/research-frontier.mjs';

const plan = {
  question: 'When did the standard launch?', scope: 'Public records',
  dimensions: ['minutes', 'rollout'], limits: { max_rounds: 5, max_searches: 6 },
};
function setup(t) {
  const path = mkdtempSync(join(tmpdir(), 'omni-team-test-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  const { state } = startRun(plan);
  const jobs = assignments(state, plan.question, parallelWork(state).slots);
  return { state, path, jobs };
}
const claim = {
  url: 'https://example.org/minutes', title: 'Vote', kind: 'primary', locator: 'p. 3',
  quote: 'Adopted in June', text: 'The vote took place in June.',
};
function worker({ number }) {
  const findings = number === 1 ? [claim] : [
    { ...claim, url: claim.url + '?utm_source=web' },
    { ...claim, url: 'https://example.net/schedule', text: 'Deployment in May.', quote: 'May rollout' },
  ];
  return { queries: ['shared query'], findings, answered: true, next_question: null, reason: 'Dated record.' };
}
const link = { kind: 'conflict', left: '1.1', right: '2.2', reason: 'Dates disagree.', question: 'Was the rollout a pilot?' };
const review = ({ digest }) => ({ digest, summary: 'Check what the dates measure.', links: [link] });

test('independent workers overlap, normalize source and claim IDs, charge both searches and replay a conflict', async (t) => {
  const { state, jobs, path } = setup(t);
  const calls = [];
  const packet = await runTeam(path, state.run.id, jobs, undefined, undefined, async (job) => {
    calls.push(job.task);
    assert.equal(job.findings, undefined);
    await new Promise((done) => setImmediate(done));
    assert.equal(calls.length, 2);
    return worker(job);
  });
  const drafts = teamDrafts(state, jobs, packet, review(packet));
  const rounds = applyBatch(state, drafts.map((draft) => ({ ...draft, recorded_at: state.run.started_at })));
  assert.equal(state.sources.length, 2);
  assert.equal(state.findings.length, 2);
  assert.equal(rounds[1].findings[0].relation, 'duplicate');
  assert.deepEqual(rounds[1].visited_source_ids, ['S1', 'S2']);
  assert.equal(state.usage.searches, 2);
  assert.equal(rounds[1].team.links[0].right.finding_id, 'F2');
  assert.equal(state.leads.at(-1).question, link.question);
  const restored = restoreRun(null, state.run, rounds);
  assert.equal(frontierStatus(restored, plan.question).discovery.probe, 'counterevidence');
  rounds[1].team.links[0].right.source_id = 'S1';
  assert.throws(() => restoreRun(null, state.run, rounds), /Invalid team citation/);
});

test('worker failures retain completed output and prevent partial writes and stale merges', async (t) => {
  const { state, jobs, path } = setup(t);
  await assert.rejects(runTeam(path, state.run.id, jobs, 'model', 'low', async (job) => {
    if (job.number === 1) throw new Error('offline');
    return worker(job);
  }), /offline/);
  const packet = await runTeam(path, state.run.id, jobs, 'model', 'low', (job) => {
    assert.equal(job.number, 1);
    return worker(job);
  });
  assert.equal(state.usage.rounds, 0);
  assert.throws(() => teamDrafts(state, jobs, packet, { ...review(packet), digest: 'other' }), /Stale/);
  assert.throws(() => teamDrafts(state, jobs, packet, { ...review(packet), links: [{...link, left: '2.1'}] }), /different workers/);
  await assert.rejects(runTeam(path, state.run.id, jobs, 'other', 'low', worker), /cache/);
});

test('excess observed searches cannot be omitted or rerun as a fresh allocation', async (t) => {
  const { state, jobs, path } = setup(t);
  const request = (job) => ({ ...worker(job), queries: ['a', 'b', 'c'] });
  await assert.rejects(runTeam(path, state.run.id, jobs, null, null, request), /exceeded/);
  await assert.rejects(runTeam(path, state.run.id, jobs, null, null, worker), /exceeded/);
  assert.equal(state.sources.length, 0);
});
