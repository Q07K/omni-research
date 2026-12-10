import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { list, object, text, webUrl } from '../plugins/omni-research/skills/omni-research/scripts/research-data.mjs';

const cases = JSON.parse(readFileSync(new URL('research-evaluation-cases.json', import.meta.url), 'utf8'));
const RESULTS = ['found', 'partial', 'missing'];

function caseFor(id) {
  if (!Object.hasOwn(cases, id)) throw new Error(`Unknown evaluation case ${id}`);
  return cases[id];
}

function count(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${field} must be a nonnegative integer`);
  return value;
}

function assessment(path) {
  const run = object(JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')), path);
  const conditions = object(run.conditions, 'conditions');
  for (const field of ['case_id', 'model', 'tools', 'run_date']) text(conditions[field], `conditions.${field}`);
  const evaluationCase = caseFor(conditions.case_id);
  const usage = object(run.usage, 'usage');
  const searches = count(usage.searches, 'usage.searches');
  if (searches > count(conditions.max_searches, 'conditions.max_searches')) throw new Error('Observed searches exceed the search budget');
  const elapsedMs = usage.elapsed_ms == null ? null : count(usage.elapsed_ms, 'usage.elapsed_ms');
  const tokens = usage.tokens == null ? null : count(usage.tokens, 'usage.tokens');
  if (conditions.max_elapsed_ms !== undefined && (elapsedMs === null || elapsedMs > count(conditions.max_elapsed_ms, 'conditions.max_elapsed_ms'))) {
    throw new Error('Elapsed time is missing or exceeds the time budget');
  }

  const checks = object(run.checks, 'checks');
  if (Object.keys(checks).length !== evaluationCase.checks.length) throw new Error('Score every rubric item once');
  const counts = {
    core: { found: 0, partial: 0, missing: 0 },
    indirect: { found: 0, partial: 0, missing: 0 },
  };
  const reviewed = {};
  for (const { id, kind } of evaluationCase.checks) {
    const result = object(checks[id], `checks.${id}`);
    if (!RESULTS.includes(result.status)) throw new Error(`checks.${id}.status must be found, partial, or missing`);
    const urls = list(result.urls, `checks.${id}.urls`).map((url) => webUrl(url, 'evidence URL').href);
    if (result.status !== 'missing' && !urls.length) throw new Error(`checks.${id} requires an evidence URL`);
    reviewed[id] = { status: result.status, note: text(result.note, `checks.${id}.note`), urls };
    counts[kind][result.status]++;
  }
  return {
    arm: text(run.arm, 'arm'), artifact: text(run.artifact, 'artifact'), conditions,
    usage: { searches, elapsed_ms: elapsedMs, tokens }, checks: reviewed, counts,
  };
}

function main([command, ...args]) {
  if (command === 'prompt' && args.length === 2) {
    const { question, as_of: asOf } = caseFor(args[0]);
    const maxSearches = count(Number(args[1]), 'max-searches');
    console.log(`${question}\n\n조사 기준일은 ${asOf}입니다. 공개 웹 검색어는 최대 ${maxSearches}개를 사용하세요. 직접 확인한 근거 URL과 미확인 사항을 결과에 포함해 주세요.`);
    return;
  }
  if (command === 'compare' && args.length === 2) {
    const [baseline, candidate] = args.map(assessment);
    if (!isDeepStrictEqual(baseline.conditions, candidate.conditions)) throw new Error('Both runs must use the same conditions');
    if (baseline.arm === candidate.arm) throw new Error('Use distinct names for the two evaluation arms');
    console.log(JSON.stringify({
      baseline, candidate,
      delta: {
        core_found: candidate.counts.core.found - baseline.counts.core.found,
        indirect_found: candidate.counts.indirect.found - baseline.counts.indirect.found,
      },
    }, null, 2));
    return;
  }
  throw new Error('Usage: research-evaluation.mjs prompt <case-id> <max-searches> | compare <baseline.json> <candidate.json>');
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
