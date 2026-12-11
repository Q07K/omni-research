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

function reviewQuality(value, searches, tokens) {
  const review = object(value, 'review');
  const claims = list(review.claims, 'review.claims').map((value, index) => {
    const claim = object(value, `review.claims[${index}]`);
    if (!['supported', 'contradicted', 'unsupported'].includes(claim.status) ||
        typeof claim.duplicate !== 'boolean' || typeof claim.primary !== 'boolean') {
      throw new Error('Each claim review requires a support status, duplicate flag, and primary source flag');
    }
    const urls = list(claim.urls, 'review claim URLs').map((url) => webUrl(url, 'evidence URL').href);
    if (claim.status !== 'unsupported' && !urls.length) throw new Error('A supported or contradicted claim needs an evidence URL');
    if (claim.primary && claim.status !== 'supported') throw new Error('Primary credit requires verified support');
    return { claim: text(claim.claim, 'claim'), status: claim.status, duplicate: claim.duplicate,
      primary: claim.primary, note: text(claim.note, 'claim review note'), urls };
  });
  const dimensions = [...new Set(list(review.dimensions, 'review.dimensions').map((value) => text(value, 'dimension')))];
  const avoidable = count(review.avoidable_queries, 'review.avoidable_queries');
  if (avoidable > searches) throw new Error('Avoidable queries cannot exceed observed queries');
  const stop = object(review.stop, 'review.stop');
  if (!['sound', 'partial', 'premature'].includes(stop.status)) throw new Error('Stop assessment must be sound, partial, or premature');
  const reuse = review.resume === undefined ? null : object(review.resume, 'review.resume');
  if (reuse && count(reuse.reused, 'review.resume.reused') > count(reuse.relevant, 'review.resume.relevant')) {
    throw new Error('Reused evidence cannot exceed relevant prior evidence');
  }
  const rate = (numerator, denominator) => denominator ? numerator / denominator : null;
  const supported = claims.filter(({ status }) => status === 'supported');
  const contradicted = claims.filter(({ status }) => status === 'contradicted').length;
  const duplicate = claims.filter(({ duplicate }) => duplicate).length;
  const distinct = supported.filter(({ duplicate }) => !duplicate);
  const primary = distinct.filter(({ primary }) => primary).length;
  const gaps = review.gaps === undefined ? null : list(review.gaps, 'review.gaps').map((value) => {
    const gap = object(value, 'review gap');
    if (typeof gap.valid !== 'boolean') throw new Error('Gap validity must be a boolean');
    return { question: text(gap.question, 'gap question'), valid: gap.valid, note: text(gap.note, 'gap review note') };
  });
  return {
    review: { claims, dimensions, avoidable_queries: avoidable, stop: { status: stop.status, note: text(stop.note, 'stop review note') }, resume: reuse, gaps },
    quality: {
      claims: claims.length, supported: supported.length, contradicted, unsupported: claims.length - supported.length - contradicted,
      duplicate, primary_supported: primary, distinct_supported: distinct.length,
      distinct_supported_per_query: rate(distinct.length, searches),
      distinct_supported_per_1000_tokens: rate(distinct.length * 1000, tokens),
      supported_rate: rate(supported.length, claims.length), contradicted_rate: rate(contradicted, claims.length),
      duplicate_rate: rate(duplicate, claims.length), primary_supported_rate: rate(primary, distinct.length),
      dimensions: dimensions.length, avoidable_query_rate: rate(avoidable, searches),
      stop: stop.status, reuse_rate: reuse ? rate(reuse.reused, reuse.relevant) : null,
      gap_precision: gaps ? rate(gaps.filter(({ valid }) => valid).length, gaps.length) : null,
    },
  };
}

function assessment(path) {
  const run = object(JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')), path);
  const conditions = object(run.conditions, 'conditions');
  for (const field of ['case_id', 'model', 'reasoning_effort', 'tools', 'run_date']) text(conditions[field], `conditions.${field}`);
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
    ...(run.review === undefined ? {} : reviewQuality(run.review, searches, tokens)),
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
    if (Boolean(baseline.review) !== Boolean(candidate.review)) throw new Error('Both arms must include a quality review when either does');
    const qualityDelta = candidate.quality && Object.fromEntries(Object.entries(candidate.quality)
      .filter(([metric, value]) => typeof value === 'number' && typeof baseline.quality[metric] === 'number')
      .map(([metric, value]) => [metric, value - baseline.quality[metric]]));
    console.log(JSON.stringify({
      baseline, candidate,
      delta: {
        core_found: candidate.counts.core.found - baseline.counts.core.found,
        indirect_found: candidate.counts.indirect.found - baseline.counts.indirect.found,
        ...(qualityDelta ? { quality: qualityDelta } : {}),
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
