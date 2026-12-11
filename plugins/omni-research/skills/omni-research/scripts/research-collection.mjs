import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { date, list, object, text, urlKey } from './research-data.mjs';
import { findingId, wordingKey } from './research-findings.mjs';
import { lastReviewed, makeReviewPlan, monitoringDate, readReview } from './research-review.mjs';

export function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function collectResearch(root, readBundle) {
  const files = [];
  const visit = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') visit(join(path, entry.name));
      if (entry.isFile() && entry.name === 'research.json') files.push(join(path, entry.name));
    }
  };
  const target = resolve(root);
  const directory = statSync(target).isDirectory();
  if (directory) visit(target);
  else files.push(target);
  const entries = [];
  const skipped = [];
  for (const path of files.sort()) {
    try {
      const bundle = readBundle(path);
      entries.push({ id: fingerprint(bundle), path, bundle });
    } catch (error) {
      skipped.push({ path, error: error.message });
    }
  }
  return { root: directory ? target : dirname(target), entries, skipped };
}

export function lookupResearch(collection, query) {
  const terms = wordingKey(text(query, 'lookup query')).split(' ');
  const matches = [];
  for (const { id, path, bundle } of collection.entries) {
    const sourceById = new Map(bundle.sources.map((source) => [source.id, source]));
    const findings = bundle.findings.flatMap((entry, index) => {
      const sourceText = entry.source_ids.map((sourceId) => {
        const { title, url } = sourceById.get(sourceId);
        return title + ' ' + url;
      });
      const searchable = wordingKey([bundle.question, entry.text, ...sourceText].join(' '));
      return terms.every((term) => searchable.includes(term)) ? [{ id: findingId(index), ...entry }] : [];
    });
    if (findings.length) {
      const sourceIds = new Set(findings.flatMap(({ source_ids }) => source_ids));
      matches.push({ research_id: id, path, question: bundle.question, findings, sources: bundle.sources.filter(({ id }) => sourceIds.has(id)) });
    }
  }
  return { matches, skipped: collection.skipped };
}

export function lookupTopics(collection, query) {
  const normalized = wordingKey(text(query, 'topic'));
  const terms = normalized.split(' ');
  const topics = new Map();
  for (const { id, path, bundle } of collection.entries) {
    const question = wordingKey(bundle.question);
    const context = wordingKey(bundle.question + ' ' + bundle.scope);
    if (!terms.every((term) => context.includes(term))) continue;
    const entry = {
      research_id: id, path, question: bundle.question, reviewed_on: lastReviewed(bundle) ?? null,
      last_run_at: bundle.exploration?.runs.at(-1)?.started_at ?? null,
      relevance: question === normalized ? 2 : terms.every((term) => question.includes(term)) ? 1 : 0,
    };
    const key = bundle.exploration?.runs[0]?.id ?? question;
    const previous = topics.get(key);
    if (!previous || [previous.reviewed_on, previous.last_run_at].join(' ') <= [entry.reviewed_on, entry.last_run_at].join(' ')) topics.set(key, entry);
  }
  const matches = [...topics.values()].sort((a, b) =>
    b.relevance - a.relevance || (b.reviewed_on ?? '').localeCompare(a.reviewed_on ?? '') || a.path.localeCompare(b.path));
  return { matches, skipped: collection.skipped };
}

function claimKey(entry) {
  return JSON.stringify([wordingKey(entry.text), [...entry.source_ids].sort()]);
}

export function seedResearch(plan, planPath, readBundle) {
  const sources = new Map();
  const findings = new Map();
  const timeline = new Map();
  const conflicts = new Map();
  const observations = [];
  const source_relations = [];
  const entities = new Map();
  const entity_relations = [];
  const reuse = [];
  for (const entry of list(plan.reuse, 'reuse')) {
    const selection = object(entry, 'reuse selection');
    const bundle = readBundle(resolve(dirname(planPath), text(selection.path, 'reuse path')));
    const research_id = fingerprint(bundle);
    const sourceById = new Map(bundle.sources.map((source) => [source.id, source]));
    const importedIds = new Map();
    const importedFindings = new Map();
    const selected = new Set(list(selection.finding_ids, 'reused finding IDs'));
    for (const from_finding_id of selected) {
      const from = typeof from_finding_id === 'string' && /^F[1-9]\d*$/.test(from_finding_id)
        ? bundle.findings[Number(from_finding_id.slice(1)) - 1] : undefined;
      if (!from) throw new Error('Unknown selected finding ' + from_finding_id);
      const source_ids = from.source_ids.map((id) => {
        const source = sourceById.get(id);
        const canonical = urlKey(source.url);
        if (!sources.has(canonical)) sources.set(canonical, { ...source, id: 'S' + (sources.size + 1) });
        const imported = sources.get(canonical).id;
        importedIds.set(id, imported);
        return imported;
      });
      const finding = { text: from.text, source_ids: [...new Set(source_ids)] };
      const key = claimKey(finding);
      if (!findings.has(key)) findings.set(key, { id: findingId(findings.size), finding });
      const finding_id = findings.get(key).id;
      importedFindings.set(from_finding_id, finding_id);
      reuse.push({ research_id, question: bundle.question, from_finding_id, finding_id });
    }
    const preserved = [...(bundle.evidence?.observations ?? [])];
    for (const { rounds } of bundle.exploration?.runs ?? []) {
      for (const { findings, recorded_at } of rounds) {
        for (const finding of findings.filter(({ id }) => selected.has(id))) {
          preserved.push(...(finding.excerpts ?? []).map((entry) => ({ ...entry, observed_on: recorded_at.slice(0, 10) })));
        }
      }
    }
    for (const observation of preserved) {
      const source_id = importedIds.get(observation.source_id);
      if (source_id) observations.push({ ...observation, source_id });
    }
    for (const relation of bundle.evidence?.source_relations ?? []) {
      const from_source_id = importedIds.get(relation.from_source_id);
      const to_source_id = importedIds.get(relation.to_source_id);
      if (from_source_id && to_source_id && from_source_id !== to_source_id) {
        source_relations.push({ ...relation, from_source_id, to_source_id });
      }
    }
    const importedEntities = new Map();
    for (const entity of bundle.evidence?.entities ?? []) {
      const finding_ids = entity.finding_ids.map((id) => importedFindings.get(id)).filter(Boolean);
      const source_ids = entity.source_ids.map((id) => importedIds.get(id)).filter(Boolean);
      if (!finding_ids.length || !source_ids.length) continue;
      const key = entityKey(entity);
      const item = entities.get(key) ?? {
        ...entity, id: 'E' + (entities.size + 1), source_ids: [], finding_ids: [],
      };
      item.source_ids = [...new Set([...item.source_ids, ...source_ids])];
      item.finding_ids = [...new Set([...item.finding_ids, ...finding_ids])];
      entities.set(key, item);
      importedEntities.set(entity.id, item.id);
    }
    for (const relation of bundle.evidence?.entity_relations ?? []) {
      const from_entity_id = importedEntities.get(relation.from_entity_id);
      const to_entity_id = importedEntities.get(relation.to_entity_id);
      if (!from_entity_id || !to_entity_id || from_entity_id === to_entity_id) continue;
      if (!relation.source_ids.every((id) => importedIds.has(id))) continue;
      entity_relations.push({
        ...relation, from_entity_id, to_entity_id,
        source_ids: [...new Set(relation.source_ids.map((id) => importedIds.get(id)))],
      });
    }
    for (const [target, items] of [[timeline, bundle.timeline], [conflicts, bundle.conflicts]]) {
      for (const item of items) {
        if (!item.source_ids.every((id) => importedIds.has(id))) continue;
        const event = { ...item, source_ids: [...new Set(item.source_ids.map((id) => importedIds.get(id)))] };
        target.set(JSON.stringify([event.date, claimKey(event)]), event);
      }
    }
  }
  if (!findings.size) throw new Error('Select at least one finding to reuse');
  return {
    evidence: { reuse, observations, source_relations, entities: [...entities.values()], entity_relations },
    research: {
      question: text(plan.question, 'question'), scope: text(plan.scope, 'scope'),
      summary: 'Evidence selected for reuse.', stop_reason: 'Selected evidence imported.',
      sources: [...sources.values()], findings: [...findings.values()].map(({ finding }) => finding),
      timeline: [...timeline.values()], conflicts: [...conflicts.values()], gaps: [],
    },
  };
}

function entityKey(entity) {
  return fingerprint(['entity', entity.kind, entity.canonical_url ? urlKey(entity.canonical_url) : wordingKey(entity.name)]);
}

export function buildGraph(collection) {
  const sources = new Map();
  const claims = new Map();
  const events = new Map();
  const entities = new Map();
  const gaps = new Map();
  const relationships = new Map();
  const observations = new Map();
  const investigations = [];
  const registerSource = (url) => {
    const canonical = urlKey(url);
    const id = fingerprint(['source', canonical]);
    if (!sources.has(id)) sources.set(id, { id, url: canonical, records: [] });
    return sources.get(id);
  };
  const link = (from, to, relation, provenance) => {
    if (from === to) return;
    const id = fingerprint([from, to, relation]);
    const item = relationships.get(id) ?? { id, from, to, relation, evidence: [] };
    if (!item.evidence.some((entry) => JSON.stringify(entry) === JSON.stringify(provenance))) item.evidence.push(provenance);
    relationships.set(id, item);
  };
  const allClaimIds = new Map();
  const pendingReuse = [];
  for (const { id: research_id, bundle } of collection.entries) {
    if (allClaimIds.has(research_id)) continue;
    const reviewed_on = lastReviewed(bundle) ?? null;
    investigations.push({ id: research_id, question: bundle.question, gaps: bundle.gaps, reviewed_on });
    for (const gap of bundle.gaps) {
      const id = fingerprint(['gap', wordingKey(gap)]);
      const entry = gaps.get(id) ?? { id, text: gap, records: [] };
      entry.records.push({ research_id, reviewed_on });
      gaps.set(id, entry);
    }
    const sourceIds = new Map();
    for (const entry of bundle.sources) {
      const source = registerSource(entry.url);
      source.records.push({ research_id, ...entry });
      sourceIds.set(entry.id, source.id);
      if (entry.origin_url) link(source.id, registerSource(entry.origin_url).id, 'declares_origin', { research_id, source_id: entry.id });
    }
    const claimIds = new Map();
    allClaimIds.set(research_id, claimIds);
    for (const [index, entry] of bundle.findings.entries()) {
      const finding_id = findingId(index);
      const source_ids = [...new Set(entry.source_ids.map((id) => sourceIds.get(id)))];
      const id = fingerprint(['claim', claimKey({ ...entry, source_ids })]);
      const item = claims.get(id) ?? { id, text: entry.text, source_ids, records: [] };
      const record = { research_id, finding_id };
      item.records.push(record);
      claims.set(id, item);
      claimIds.set(finding_id, id);
      source_ids.forEach((source_id) => link(id, source_id, 'supported_by', record));
    }
    for (const entry of bundle.timeline) {
      const source_ids = [...new Set(entry.source_ids.map((id) => sourceIds.get(id)))];
      const id = fingerprint(['event', entry.date, claimKey({ ...entry, source_ids })]);
      const event = events.get(id) ?? { id, date: entry.date, text: entry.text, source_ids, research_ids: [] };
      if (!event.research_ids.includes(research_id)) event.research_ids.push(research_id);
      events.set(id, event);
      source_ids.forEach((source_id) => link(id, source_id, 'reported_by', { research_id }));
    }
    const recordObservation = (entry) => {
      const observation = { ...entry, source_id: sourceIds.get(entry.source_id), research_id };
      observations.set(fingerprint(observation), observation);
    };
    for (const { rounds } of bundle.exploration?.runs ?? []) {
      for (const { findings, recorded_at } of rounds) {
        for (const finding of findings) {
          for (const excerpt of finding.excerpts ?? []) recordObservation({ ...excerpt, observed_on: recorded_at.slice(0, 10) });
          if (!finding.id) continue;
          for (const other of finding.related_finding_ids) {
            link(claimIds.get(finding.id), claimIds.get(other), finding.relation, { research_id, finding_id: finding.id, recorded_at });
          }
        }
      }
    }
    for (const observation of bundle.evidence?.observations ?? []) recordObservation(observation);
    for (const relation of bundle.evidence?.source_relations ?? []) {
      link(sourceIds.get(relation.from_source_id), sourceIds.get(relation.to_source_id), relation.relation,
        { research_id, locator: relation.locator, quote: relation.quote });
    }
    const entityIds = new Map();
    for (const entity of bundle.evidence?.entities ?? []) {
      const id = entityKey(entity);
      const item = entities.get(id) ?? { id, kind: entity.kind, name: entity.name, canonical_url: entity.canonical_url, records: [] };
      const provenance = { research_id, entity_id: entity.id };
      item.records.push(provenance);
      entities.set(id, item);
      entityIds.set(entity.id, id);
      for (const source of entity.source_ids) link(id, sourceIds.get(source), 'documented_by', provenance);
      for (const finding of entity.finding_ids) link(id, claimIds.get(finding), 'appears_in', provenance);
    }
    for (const relation of bundle.evidence?.entity_relations ?? []) {
      const { from_entity_id, to_entity_id, source_ids, ...datesAndReason } = relation;
      link(entityIds.get(from_entity_id), entityIds.get(to_entity_id), relation.relation, {
        research_id, ...datesAndReason, source_ids: source_ids.map((id) => sourceIds.get(id)),
      });
    }
    for (const record of bundle.evidence?.reuse ?? []) pendingReuse.push({ research_id, record });
  }
  for (const { research_id, record } of pendingReuse) {
    const from = allClaimIds.get(research_id).get(record.finding_id);
    const to = allClaimIds.get(record.research_id)?.get(record.from_finding_id);
    const provenance = { ...record, imported_into: research_id };
    if (to) link(from, to, 'reuses', provenance);
    claims.get(from).reused_from ??= [];
    claims.get(from).reused_from.push(provenance);
  }
  return {
    schema_version: 2, investigations, sources: [...sources.values()], claims: [...claims.values()], events: [...events.values()],
    entities: [...entities.values()], gaps: [...gaps.values()],
    relationships: [...relationships.values()], observations: [...observations.values()],
    skipped: collection.skipped.map(({ path, error }) => {
      const file = relative(collection.root, path);
      return { path: file, error: error.replaceAll(path, file) };
    }),
  };
}

export function traceGraph(graph, query) {
  const terms = wordingKey(text(query, 'trace query')).split(' ');
  const nodes = [...graph.entities, ...graph.claims, ...graph.events, ...graph.sources];
  const roots = nodes.filter((item) => {
    const searchable = wordingKey([item.id, item.name, item.text, item.url].filter(Boolean).join(' '));
    return terms.every((term) => searchable.includes(term));
  }).slice(0, 12);
  const selected = new Set(roots.map(({ id }) => id));
  let frontier = new Set(selected);
  for (let depth = 0; depth < 4 && frontier.size && selected.size < 64; depth++) {
    const next = new Set();
    for (const edge of graph.relationships) {
      const supported = edge.relation === 'supported_by' || edge.relation === 'reported_by' || edge.relation === 'documented_by';
      const neighbor = frontier.has(edge.from) ? edge.to : !supported && frontier.has(edge.to) ? edge.from : null;
      if (neighbor && !selected.has(neighbor) && selected.size < 64) {
        selected.add(neighbor);
        next.add(neighbor);
      }
      if (frontier.has(edge.from) || frontier.has(edge.to)) {
        for (const item of edge.evidence) {
          for (const source of item.source_ids ?? []) {
            if (!selected.has(source) && selected.size < 64) {
              selected.add(source);
              next.add(source);
            }
          }
        }
      }
    }
    frontier = next;
  }
  return {
    roots: roots.map(({ id }) => id),
    ...Object.fromEntries(['entities', 'claims', 'events', 'sources'].map((field) => [field, graph[field].filter(({ id }) => selected.has(id))])),
    relationships: graph.relationships.filter(({ from, to }) => selected.has(from) && selected.has(to)),
    observations: graph.observations.filter(({ source_id }) => selected.has(source_id)), skipped: graph.skipped,
  };
}

function pendingMonitor(root, baseline, since, through, skipped) {
  if (!existsSync(root)) return null;
  const days = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}-checkpoint$/.test(entry.name))
    .map(({ name }) => name.slice(0, 10)).sort();
  for (const day of days) {
    if (day < since || day > through || existsSync(join(root, day, 'research.json'))) continue;
    const file = join(root, day + '-checkpoint', 'entry.json');
    try {
      const entry = JSON.parse(readFileSync(file, 'utf8'));
      if (!entry.review) continue;
      const request = readReview(entry.review);
      if (request.mode === 'update' && request.baseline_id === baseline && request.since === since && request.through === day) return day;
    } catch (error) {
      skipped.push({ path: file, error: error.message });
    }
  }
  return null;
}

function monitorDate(timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return [values.year, values.month, values.day].join('-');
}

export function planMonitoring(config, configPath, readBundle, now = monitorDate(config.time_zone)) {
  const root = dirname(configPath);
  const baseline = resolve(root, text(config.baseline, 'monitor baseline'));
  const output_root = resolve(root, text(config.output_root, 'monitor output root'));
  const interval = config.interval_days;
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 3650) {
    throw new Error('interval_days must be an integer from 1 to 3650');
  }
  const through = date(now, 'monitor date');
  const initial = readBundle(baseline);
  const initialId = fingerprint(initial);
  const collection = existsSync(output_root) ? collectResearch(output_root, readBundle) : { entries: [], skipped: [] };
  const children = new Map();
  for (const entry of collection.entries) {
    const review = entry.bundle.review;
    if (review?.mode !== 'update' || review.through > through) continue;
    if (!children.has(review.baseline_id)) children.set(review.baseline_id, []);
    children.get(review.baseline_id).push(entry);
  }
  const branch = [...children.get(initialId) ?? []];
  const seen = new Set([initialId]);
  let latest;
  for (const entry of branch) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    if (!latest || entry.bundle.review.through > latest.bundle.review.through) latest = entry;
    branch.push(...children.get(entry.id) ?? []);
  }
  const reference = latest?.bundle ?? initial;
  const lastCheck = latest?.bundle.review.through ?? config.since ?? lastReviewed(initial);
  if (!lastCheck) throw new Error('Provide since for a monitor baseline without dated evidence');
  const since = latest?.bundle.review.coverage === 'partial' ? latest.bundle.review.since : lastCheck;
  const next_on = monitoringDate(date(lastCheck, 'last monitor check'), interval);
  const due = through >= next_on;
  const day = due ? pendingMonitor(output_root, latest?.id ?? initialId, since, through, collection.skipped) ?? through : through;
  const plan = due ? makeReviewPlan('update', reference, since, day) : null;
  if (plan) plan.review.monitor = true;
  return {
    due, next_on, baseline: latest?.path ?? baseline, output_root, skipped: collection.skipped,
    ...(due ? {
      checkpoint: join(output_root, day + '-checkpoint'), output: join(output_root, day),
      plan: {
        ...plan,
        ...(config.budget !== undefined ? { budget: config.budget } : {}),
        ...(config.limits !== undefined ? { limits: config.limits } : {}),
      },
    } : {}),
  };
}
