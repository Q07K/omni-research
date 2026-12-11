import { date, list, object, text, urlKey } from './research-data.mjs';
import { findingId } from './research-findings.mjs';
import { readEntities } from './research-entities.mjs';

const SOURCE_RELATIONS = new Set(['cites', 'reprints', 'revises', 'archives']);
const REVIEW_MODES = new Set(['audit', 'update']);
const today = () => new Date().toISOString().slice(0, 10);

function unique(items, key) {
  return [...new Map(items.map((item) => [key(item), item])).values()];
}

export function readEvidence(value, bundle, { inspected, previous, prior } = {}) {
  const input = object(value, 'evidence');
  const sources = new Set(bundle.sources.map(({ id }) => id));
  const sourceRef = (id, field) => {
    if (!sources.has(id)) throw new Error(field + ' refers to unknown source ' + id);
    return id;
  };
  const observed = (id) => {
    if (inspected && !inspected.has(id)) throw new Error('Evidence requires a source inspected in this run: ' + id);
    return id;
  };
  const observations = list(input.observations ?? [], 'evidence.observations').map((entry) => {
    const item = object(entry, 'source observation');
    const observed_on = date(item.observed_on, 'observation date');
    const captured_on = item.captured_on === undefined ? undefined : date(item.captured_on, 'archive capture date');
    if (captured_on > observed_on) throw new Error('Archive capture date must be on or before the observation date');
    return {
      source_id: observed(sourceRef(item.source_id, 'Observation')),
      locator: text(item.locator, 'observation locator'),
      quote: text(item.quote, 'observation quote'),
      observed_on, ...(captured_on ? { captured_on } : {}),
    };
  });
  const relations = list(input.source_relations ?? [], 'evidence.source_relations').map((entry) => {
    const item = object(entry, 'source relation');
    const from_source_id = observed(sourceRef(item.from_source_id, 'Source relationship'));
    const to_source_id = sourceRef(item.to_source_id, 'Source relationship');
    if (!SOURCE_RELATIONS.has(item.relation) || from_source_id === to_source_id) throw new Error('Invalid source relationship');
    return {
      from_source_id, to_source_id, relation: item.relation,
      locator: text(item.locator, 'relationship locator'), quote: text(item.quote, 'relationship quote'),
    };
  });
  if (inspected && input.reuse !== undefined) throw new Error('Reuse provenance is set by start');
  const reuse = list(input.reuse ?? [], 'evidence.reuse').map((entry) => {
    const item = object(entry, 'reuse provenance');
    const findingRef = (value, maximum = Infinity) => {
      if (!/^F[1-9]\d*$/.test(value) || Number(value.slice(1)) > maximum) throw new Error('Invalid reuse finding ID');
      return value;
    };
    return {
      research_id: identifier(item.research_id, 'reuse research ID'), question: text(item.question, 'reused question'),
      from_finding_id: findingRef(item.from_finding_id), finding_id: findingRef(item.finding_id, bundle.findings.length),
    };
  });
  const combined = {
    observations: unique([...(previous?.observations ?? []), ...observations], JSON.stringify),
    source_relations: unique([...(previous?.source_relations ?? []), ...relations], JSON.stringify),
    reuse: unique([...(previous?.reuse ?? []), ...reuse], JSON.stringify),
  };
  return {
    ...Object.fromEntries(Object.entries(combined).filter(([, entries]) => entries.length)),
    ...readEntities(input, bundle, { inspected, prior, previous }),
  };
}

function identifier(value, label) {
  const id = text(value, label);
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error(label + ' must be a SHA-256 identifier');
  return id;
}

export function reviewWindow(value) {
  const request = object(value, 'review request');
  if (!REVIEW_MODES.has(request.mode)) throw new Error('Review mode must be audit or update');
  const since = date(request.since, 'review since');
  const through = date(request.through, 'review through');
  if (since > through) throw new Error('Review through date must be on or after since');
  return { mode: request.mode, since, through };
}

export function readReview(value) {
  const result = { ...reviewWindow(value), baseline_id: identifier(value.baseline_id, 'review baseline') };
  if (value.coverage !== undefined) {
    if (!['complete', 'partial'].includes(value.coverage)) throw new Error('Invalid review coverage');
    result.coverage = value.coverage;
  }
  return result;
}

export function lastReviewed(bundle) {
  return bundle.review?.through ?? [
    ...bundle.sources.map(({ accessed_on }) => accessed_on),
    ...(bundle.evidence?.observations ?? []).map(({ observed_on }) => observed_on),
    ...(bundle.exploration?.runs ?? []).map(({ started_at, rounds }) => (rounds.at(-1)?.recorded_at ?? started_at).slice(0, 10)),
  ].sort().at(-1);
}

export function makeReviewPlan(mode, bundle, from = lastReviewed(bundle), to = today()) {
  if (!from) throw new Error('Provide a baseline date for a saved investigation without dates');
  const review = reviewWindow({ mode, since: from, through: to });
  const window = 'Through ' + to + ', ';
  const leads = mode === 'update' ? [
    ['new_publications', 'What was published after ' + from + ' and through ' + to + '?', 'Locate new evidence and distinguish older material found late.'],
    ['source_revisions', window + 'what changed in the important sources already cited?', 'Compare dated versions or excerpts and record unavailable comparisons.'],
    ['claim_impact', window + 'which earlier findings did evidence challenge, refine, or strengthen?', 'Identify the affected findings and the basis for each assessment.'],
  ] : [
    ['coverage', 'What relevant primary records or perspectives were missed?', 'Look for gaps in the saved investigation independently of its original searches.'],
    ['independence', 'Which conclusions rest on one underlying record or weak citations?', 'Trace copies and citations back to their origin and seek independent support.'],
    ['counterevidence', 'What evidence could qualify or contradict the saved conclusions?', 'Inspect plausible alternatives and test the strongest earlier claims.'],
  ];
  return {
    review, scope: bundle.scope, dimensions: leads.map(([dimension]) => dimension),
    leads: leads.map(([dimension, question, reason]) => ({ dimension, question, reason, priority: 'high' })),
  };
}

function dateBounds(input) {
  const start = input + (input.length === 4 ? '-01-01' : input.length === 7 ? '-01' : '');
  if (input.length === 10) return [start, start];
  const end = new Date(start + 'T00:00:00Z');
  if (input.length === 4) end.setUTCFullYear(end.getUTCFullYear() + 1);
  else end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(end.getUTCDate() - 1);
  return [start, end.toISOString().slice(0, 10)];
}

function publicationClass(published, { since, through }) {
  if (!published) return 'date_uncertain';
  const [first, last] = dateBounds(published);
  if (last <= since) return 'previously_unseen';
  if (first > through) return 'outside_window';
  if (first > since && last <= through) return 'published_in_window';
  return 'date_uncertain';
}

function excerpts(runs) {
  return runs.flatMap(({ rounds }) => rounds.flatMap(({ recorded_at, findings }) =>
    findings.flatMap((finding) => (finding.excerpts ?? []).map((entry) => ({
      ...entry, observed_on: recorded_at.slice(0, 10),
    })))));
}

function locatorKeys(bundle) {
  const urls = new Map(bundle.sources.map(({ id, url }) => [id, urlKey(url)]));
  return (item, sourceId = item.source_id) =>
    JSON.stringify([urls.get(sourceId), item.locator.normalize('NFKC').trim().toLowerCase()]);
}

function observationsByLocator(bundle, explicit, runs) {
  const key = locatorKeys(bundle);
  const byKey = new Map();
  for (const items of [excerpts(runs), explicit]) {
    const ordered = [...items].sort((a, b) => a.observed_on.localeCompare(b.observed_on));
    for (const item of ordered) byKey.set(key(item), item);
  }
  return byKey;
}

function compareSources(previous, bundle, observed, lastRun, since) {
  const before = observationsByLocator(previous, previous.evidence?.observations ?? [], previous.exploration?.runs ?? []);
  const after = observationsByLocator(bundle, observed, [lastRun]);
  const inheritedIds = new Set(previous.sources.map(({ id }) => id));
  const archiveOrigins = new Map((bundle.evidence?.source_relations ?? [])
    .filter(({ relation }) => relation === 'archives').map(({ from_source_id, to_source_id }) => [from_source_id, to_source_id]));
  const keyFor = locatorKeys(bundle);
  const relevantCaptures = (bundle.evidence?.observations ?? []).filter(({ captured_on }) => captured_on && captured_on <= since);
  for (const snapshot of relevantCaptures.sort((a, b) => a.captured_on.localeCompare(b.captured_on))) {
    const origin = archiveOrigins.get(snapshot.source_id);
    if (!inheritedIds.has(origin)) continue;
    const key = keyFor(snapshot, origin);
    const old = before.get(key);
    if (!old || (old.captured_on ?? old.observed_on) < snapshot.captured_on) before.set(key, snapshot);
  }
  const normalize = (quote) => quote.normalize('NFC').replace(/\s+/g, ' ');
  return [...after].filter(([, entry]) => inheritedIds.has(entry.source_id) && !entry.captured_on).map(([key, current]) => {
    const old = before.get(key);
    const classification = !old || (old.captured_on ?? old.observed_on) > current.observed_on ? 'no_comparable_excerpt'
      : normalize(old.quote) === normalize(current.quote) ? 'same_excerpt' : 'changed_excerpt';
    return { source_id: current.source_id, classification, before: old ?? null, after: current };
  });
}

function auditOrigins(bundle) {
  const sourceById = new Map(bundle.sources.map((source) => [source.id, source]));
  const reprints = new Map((bundle.evidence?.source_relations ?? [])
    .filter(({ relation }) => relation === 'reprints').map(({ from_source_id, to_source_id }) => [from_source_id, to_source_id]));
  return bundle.findings.map((finding, index) => {
    const origins = new Set();
    const unverified_source_ids = [];
    for (const id of finding.source_ids) {
      const source = sourceById.get(id);
      let origin = source;
      const seen = new Set();
      while (reprints.has(origin.id) && !seen.has(origin.id)) {
        seen.add(origin.id);
        origin = sourceById.get(reprints.get(origin.id));
      }
      const url = seen.has(origin.id) ? null : origin.origin_url ?? (origin.kind === 'primary' ? origin.url : null);
      if (url) origins.add(urlKey(url));
      else unverified_source_ids.push(id);
    }
    return { finding_id: findingId(index), origins: [...origins], unverified_source_ids };
  });
}

export function compareResearch(previous, bundle, request, evidence) {
  const lastRun = bundle.exploration.runs.at(-1);
  const knownUrls = new Set(previous.sources.map(({ url }) => urlKey(url)));
  const source_relations = evidence.source_relations ?? [];
  const archives = new Set(source_relations.filter(({ relation }) => relation === 'archives').map(({ from_source_id }) => from_source_id));
  const new_sources = bundle.sources.filter(({ url }) => !knownUrls.has(urlKey(url))).map((source) => ({
    source_id: source.id, title: source.title, url: source.url, published_on: source.published_on ?? null,
    classification: archives.has(source.id) ? 'archive_capture' : publicationClass(source.published_on, request),
  }));
  const source_comparisons = compareSources(previous, bundle, evidence.observations ?? [], lastRun, request.since);
  const assessments = new Map(lastRun.rounds.flatMap(({ findings }) => findings.filter(({ id }) => id).map((item) => [item.id, item])));
  const previousIds = new Set(previous.findings.map((_, index) => findingId(index)));
  const claim_changes = bundle.findings.slice(previous.findings.length).map((entry, index) => {
    const id = findingId(previous.findings.length + index);
    const assessment = assessments.get(id);
    return {
      finding_id: id, ...entry, relation: assessment?.relation ?? 'new',
      previous_finding_ids: (assessment?.related_finding_ids ?? []).filter((related) => previousIds.has(related)),
    };
  });
  return {
    ...request, new_sources, source_comparisons, source_relations, claim_changes,
    gaps_before: previous.gaps, gaps_after: bundle.gaps,
    route_attempts: lastRun.rounds.flatMap((round) => round.route_attempts ?? []),
    ...(request.mode === 'audit' ? { evidence_origins: auditOrigins(bundle) } : {}),
    material_change: source_comparisons.some(({ classification }) => classification === 'changed_excerpt') ||
      source_relations.some(({ relation }) => relation === 'revises') ||
      claim_changes.some(({ relation, previous_finding_ids, source_ids }) =>
        (['contradicts', 'refines'].includes(relation) && previous_finding_ids.length > 0) ||
        source_ids.some((id) => new_sources.some((source) => source.source_id === id && source.classification === 'published_in_window'))),
  };
}

export function monitoringDate(from, interval) {
  const next = new Date(from + 'T00:00:00Z');
  next.setUTCDate(next.getUTCDate() + interval);
  return next.toISOString().slice(0, 10);
}
