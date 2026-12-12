import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { list, object, text, validateResearch } from './research-data.mjs';
import { applyBatch, applyRound, closeRun, explorationData, frontierStatus, loadSnapshot, parallelWork, readExploration, restoreRun, snapshotState, startRun } from './research-frontier.mjs';
import { buildGraph, collectResearch, fingerprint, lookupResearch, lookupTopics, planMonitoring, seedResearch, traceGraph } from './research-collection.mjs';
import { compareResearch, makeReviewPlan, readEvidence, readReview, reviewWindow } from './research-review.mjs';
import { channelPlan, discover, requiresExpandedRoute } from './research-discovery.mjs';
import { assignments, runTeam, teamDrafts } from './research-team.mjs';

const LEGACY_SCHEMA_VERSION = 1;
const FRONTIER_SCHEMA_VERSION = 2;
const SCHEMA_VERSION = 3;
const EVIDENCE_SCHEMA_VERSION = 4;
const EXPANDED_SCHEMA_VERSION = 5;
const DISCOVERY_SCHEMA_VERSION = 6;
const CHECKPOINT_VERSION = 2;
const DEFAULT_REPORT_LABELS = {
  title: 'Omni Research',
  question: 'Question',
  scope: 'Scope',
  summary: 'Summary',
  findings: 'Findings',
  timeline: 'Timeline',
  conflicts: 'Conflicting evidence',
  gaps: 'Open leads and coverage gaps',
  stop_reason: 'Stop reason',
  sources: 'Sources',
  empty: 'None recorded.',
  primary: 'primary',
  independent: 'independent',
  other: 'other',
  published: 'published',
  accessed: 'accessed',
};

function readJson(input) {
  try {
    return JSON.parse(readFileSync(input, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`Cannot read ${input}: ${error.message}`);
  }
}

function validateBundle(value) {
  const bundle = object(value, 'research bundle');
  if (![LEGACY_SCHEMA_VERSION, FRONTIER_SCHEMA_VERSION, SCHEMA_VERSION, EVIDENCE_SCHEMA_VERSION, EXPANDED_SCHEMA_VERSION, DISCOVERY_SCHEMA_VERSION].includes(bundle.schema_version)) {
    throw new Error(`Unsupported schema_version ${JSON.stringify(bundle.schema_version)}; expected 1–6`);
  }
  const result = {
    schema_version: bundle.schema_version,
    plugin_version: text(bundle.plugin_version, 'plugin_version'),
    ...validateResearch(bundle, { requireFindings: bundle.schema_version === LEGACY_SCHEMA_VERSION }),
  };
  if (bundle.schema_version !== LEGACY_SCHEMA_VERSION) {
    result.exploration = readExploration(result, bundle.exploration, {
      adaptive: bundle.schema_version >= SCHEMA_VERSION, extended: bundle.schema_version >= EVIDENCE_SCHEMA_VERSION,
      expanded: bundle.schema_version >= EXPANDED_SCHEMA_VERSION, discovery: bundle.schema_version >= DISCOVERY_SCHEMA_VERSION,
    });
  }
  if (bundle.schema_version >= EVIDENCE_SCHEMA_VERSION) {
    if (bundle.schema_version === EVIDENCE_SCHEMA_VERSION &&
        (bundle.evidence?.entities || bundle.evidence?.entity_relations || bundle.review?.coverage)) {
      throw new Error('Entities, dated relationships and monitor coverage require schema 5');
    }
    if (bundle.evidence !== undefined) result.evidence = readEvidence(bundle.evidence, result);
    if (bundle.review !== undefined) result.review = readReview(bundle.review);
  }
  return result;
}

function readBundle(input) {
  return validateBundle(readJson(input));
}

function pluginVersion() {
  const manifest = readJson(new URL('../../../plugin.json', import.meta.url));
  return text(manifest.version, 'manifest.version');
}

function translatedEntries(entries, translations, field, property) {
  if (translations === undefined) return entries;
  const values = list(translations, field);
  if (values.length !== entries.length) throw new Error(`${field} must contain ${entries.length} translations`);
  return entries.map((entry, index) => ({ ...entry, [property]: text(values[index], `${field}[${index}]`) }));
}

function extendResearch(previous, update, report) {
  const translations = report?.previous === undefined ? {} : object(report.previous, 'report.previous');
  const sources = translatedEntries(previous.sources, translations.source_titles, 'report.previous.source_titles', 'title');
  const findings = translatedEntries(previous.findings, translations.findings, 'report.previous.findings', 'text');
  const timeline = translatedEntries(previous.timeline, translations.timeline, 'report.previous.timeline', 'text');
  const conflicts = translatedEntries(previous.conflicts, translations.conflicts, 'report.previous.conflicts', 'text');
  return {
    question: previous.question,
    scope: update.scope ?? previous.scope,
    summary: update.summary,
    sources: [...sources, ...list(update.sources, 'sources')],
    findings: [...findings, ...list(update.findings, 'findings')],
    timeline: [...timeline, ...list(update.timeline, 'timeline')],
    conflicts: [...conflicts, ...list(update.conflicts, 'conflicts')],
    gaps: update.gaps,
    stop_reason: update.stop_reason,
  };
}

function renderReport(bundle, report) {
  let labels = DEFAULT_REPORT_LABELS;
  if (report?.labels !== undefined) {
    const supplied = object(report.labels, 'report.labels');
    labels = Object.fromEntries(Object.keys(DEFAULT_REPORT_LABELS).map((key) => {
      const label = text(supplied[key], `report.labels.${key}`);
      if (/[\r\n]/.test(label)) throw new Error(`report.labels.${key} must fit on one line`);
      return [key, label];
    }));
  }
  const question = report?.question === undefined ? bundle.question : text(report.question, 'report.question');
  const gaps = translatedEntries(bundle.gaps.map((gap) => ({ text: gap })), report?.gaps, 'report.gaps', 'text');
  const urls = new Map(bundle.sources.map(({ id, url }) => [id, url]));
  const cite = (ids) => ids.map((id) => `[${id}](<${urls.get(id)}>)`).join(' ');
  const withEvidence = ({ text: entry, source_ids: ids, date: eventDate }) =>
    `${eventDate ? `**${eventDate}** ` : ''}${entry} ${cite(ids)}`;
  const bullets = (values) => values.length ? values.map((value) => `- ${value}`).join('\n') : `- ${labels.empty}`;

  const checks = (bundle.exploration?.runs.at(-1)?.rounds ?? [])
    .filter(({ probe, resolution }) => probe && resolution)
    .map(({ probe, resolution }) => {
      const ids = resolution.finding_ids.flatMap((id) => bundle.findings[Number(id.slice(1)) - 1].source_ids);
      return `**${probe.question}** ${probe.impact} ${cite([...new Set(ids)])}`;
    });
  const sections = {
    summary: `## ${labels.summary}\n\n${bundle.summary}` + (checks.length ? '\n\n' + bullets(checks) : ''),
    findings: `## ${labels.findings}\n\n${bullets(bundle.findings.map(withEvidence))}`,
    timeline: `## ${labels.timeline}\n\n${bullets(bundle.timeline.map(withEvidence))}`,
    conflicts: `## ${labels.conflicts}\n\n${bullets(bundle.conflicts.map(withEvidence))}`,
    gaps: `## ${labels.gaps}\n\n${bullets(gaps.map((gap) => gap.text))}`,
    stop: `**${labels.stop_reason}** ${bundle.stop_reason}`,
    sources: `## ${labels.sources}\n\n${bullets(bundle.sources.map((entry) => {
      const publication = entry.published_on ? `, ${labels.published} ${entry.published_on}` : '';
      return `${cite([entry.id])} ${entry.title} (${labels[entry.kind]}${publication}, ${labels.accessed} ${entry.accessed_on})`;
    }))}`,
  };
  const layouts = {
    standard: ['summary', 'findings', 'timeline', 'conflicts', 'gaps', 'stop', 'sources'],
    brief: ['summary', 'findings', 'gaps', 'stop', 'sources'],
    timeline: ['summary', 'timeline', 'findings', 'conflicts', 'gaps', 'stop', 'sources'],
    evidence: ['summary', 'conflicts', 'findings', 'timeline', 'gaps', 'stop', 'sources'],
    research: ['summary', 'findings', 'conflicts', 'timeline', 'sources', 'gaps', 'stop'],
    product: ['summary', 'findings', 'gaps', 'conflicts', 'timeline', 'stop', 'sources'],
    strategy: ['summary', 'conflicts', 'findings', 'gaps', 'timeline', 'stop', 'sources'],
    newsroom: ['summary', 'timeline', 'conflicts', 'findings', 'sources', 'gaps', 'stop'],
  };
  const template = report?.template ?? 'standard';
  if (!Object.hasOwn(layouts, template)) throw new Error('Invalid report template');
  const render = (title, parts) => [`# ${title}`, `**${labels.question}** ${question}\n\n**${labels.scope}** ${bundle.scope}`,
    ...parts.map((key) => sections[key])].join('\n\n') + '\n';
  return {
    markdown: render(labels.title, layouts[template]),
    views: {
      'timeline.md': render(labels.timeline, ['timeline']),
      'contradictions.md': render(labels.conflicts, ['conflicts']),
      'unexplored-topics.md': render(labels.gaps, ['gaps', 'stop']),
    },
  };
}

function publishFiles(output, files, marker) {
  mkdirSync(dirname(output), { recursive: true });
  try {
    mkdirSync(output);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Output already exists: ${output}`);
    throw error;
  }

  const staged = join(output, marker + '.tmp');
  const written = [];
  try {
    for (const [name, content] of Object.entries(files)) {
      const path = name === marker ? staged : join(output, name);
      written.push(path);
      writeFileSync(path, content, { flag: 'wx' });
    }
    // The final marker makes the complete output visible to the reader.
    renameSync(staged, join(output, marker));
  } catch (error) {
    for (const file of written) {
      try {
        unlinkSync(file);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') console.error(cleanupError.message);
      }
    }
    try {
      rmdirSync(output);
    } catch (cleanupError) {
      console.error(cleanupError.message);
    }
    throw error;
  }
}

const json = (value) => JSON.stringify(value, null, 2) + '\n';

function publish(output, bundle, markdown, review, views) {
  const files = { 'report.md': markdown, 'research.json': json(bundle), ...views };
  if (review) files['review.json'] = json(review);
  publishFiles(output, files, 'research.json');
  const result = { report: join(output, 'report.md'), research: join(output, 'research.json') };
  if (review) result.review = join(output, 'review.json');
  if (views) result.views = Object.keys(views).map((file) => join(output, file));
  console.log(JSON.stringify(result));
}

function writeCheckpointEntry(path, value, previous = null) {
  if (existsSync(path)) throw new Error(`Checkpoint entry already exists: ${path}`);
  mkdirSync(dirname(path), { recursive: true });
  const staged = mkdtempSync(join(dirname(path), '.omni-staged-'));
  const entry = join(staged, 'entry.json');
  const inherited = join(staged, 'previous.json');
  try {
    writeFileSync(entry, JSON.stringify(value, null, 2) + '\n');
    if (previous) writeFileSync(inherited, JSON.stringify(previous) + '\n');
    // A committed entry is a nonempty directory, so another writer cannot replace it.
    renameSync(staged, path);
  } catch (error) {
    for (const file of [entry, inherited]) {
      if (existsSync(file)) unlinkSync(file);
    }
    rmdirSync(staged);
    if (existsSync(path)) throw new Error(`Checkpoint entry already exists: ${path}`);
    throw error;
  }
}

function writeSnapshot(path, input, state, entry, entries) {
  const staged = join(path, `.snapshot-${randomUUID()}.tmp`);
  try {
    const data = { checkpoint: fingerprint(input), round: fingerprint(entry), entries, state: snapshotState(state) };
    writeFileSync(staged, JSON.stringify({ data, checksum: fingerprint(data) }), { flag: 'wx' });
    renameSync(staged, join(path, 'latest.json'));
  } catch (error) {
    try {
      unlinkSync(staged);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') console.error(cleanupError.message);
    }
    // A committed round remains usable if caching fails.
    console.error(`Checkpoint snapshot unavailable: ${error.message}`);
  }
}

function readCheckpoint(path, { full = false } = {}) {
  const input = object(readJson(join(path, 'entry.json')), 'checkpoint');
  if (![1, CHECKPOINT_VERSION].includes(input.checkpoint_version)) throw new Error('Unsupported checkpoint version');
  const question = text(input.question, 'question');
  const entries = readdirSync(path).filter((name) => /^round-[1-9]\d*$/.test(name))
    .sort((left, right) => Number(left.slice(6)) - Number(right.slice(6)));
  const readEntry = (name) => readJson(join(path, name, 'entry.json'));
  const lastEntry = entries.length ? readEntry(entries.at(-1)) : null;
  const lastRound = lastEntry?.rounds?.at(-1) ?? lastEntry;
  if (!full && lastRound && input.run?.policy_version === 2 && existsSync(join(path, 'latest.json'))) {
    try {
      const { data, checksum } = readJson(join(path, 'latest.json'));
      if (fingerprint(data) === checksum && data.checkpoint === fingerprint(input) &&
          data.round === fingerprint(lastEntry) && data.state.usage.rounds === lastRound.number &&
          JSON.stringify(data.entries) === JSON.stringify(entries)) {
        return { input, question, lastRound, entries, state: loadSnapshot(data.state) };
      }
    } catch {
      // A cache may be discarded, so recover from the committed entries.
    }
  }
  let inherited = input.previous;
  if (input.checkpoint_version === CHECKPOINT_VERSION) {
    inherited = input.previous_hash === null ? null : readJson(join(path, 'previous.json'));
    if (inherited !== null && fingerprint(inherited) !== input.previous_hash) throw new Error('Checkpoint previous bundle does not match its fingerprint');
  }
  const previous = inherited === null ? null : validateBundle(inherited);
  const rounds = [];
  for (const [index, name] of entries.entries()) {
    if (name !== `round-${rounds.length + 1}`) throw new Error(`Missing checkpoint entry round-${rounds.length + 1}`);
    const entry = index === entries.length - 1 ? lastEntry : readEntry(name);
    if (entry.rounds) {
      if (entry.rounds.length < 2 || entry.rounds[0]?.batch_size !== entry.rounds.length) throw new Error('Invalid checkpoint batch');
      rounds.push(...entry.rounds);
    } else {
      if (entry.batch_size !== undefined) throw new Error('Incomplete checkpoint batch');
      rounds.push(entry);
    }
  }
  return { input, previous, question, lastRound, entries, state: restoreRun(previous, input.run, rounds) };
}

function finishCheckpoint(checkpoint, draft) {
  const { input, previous, question, state } = checkpoint;
  if (input.review && !state.usage.rounds) throw new Error('Record a research attempt before finishing the review');
  const report = draft.report === undefined ? undefined : object(draft.report, 'report');
  if (!previous && report?.previous !== undefined) throw new Error('report.previous is only supported on continuation');
  const additions = {
    question, scope: state.run.scope, summary: draft.summary,
    sources: state.sources.slice(previous?.sources.length ?? 0),
    findings: state.findings.slice(previous?.findings.length ?? 0),
    timeline: draft.timeline === undefined ? [] : draft.timeline,
    conflicts: draft.conflicts === undefined ? [] : draft.conflicts,
    ...closeRun(state, draft),
  };
  const validated = validateResearch(previous ? extendResearch(previous, additions) : additions, { requireFindings: false });
  const inherited = previous?.evidence ?? input.seed_evidence;
  const observed = readEvidence(draft.evidence ?? {}, validated, { inspected: state.inspected, prior: inherited });
  const evidence = readEvidence(observed, validated, { previous: inherited });
  const expanded = previous?.schema_version === EXPANDED_SCHEMA_VERSION || state.run.parallelism !== undefined || input.review?.monitor ||
    evidence.entities || evidence.entity_relations ||
    state.run.rounds.some(({ route_attempts }) => route_attempts?.some(({ route }) => requiresExpandedRoute(route)));
  const extended = expanded || Object.keys(evidence).length > 0 || input.review || previous?.schema_version === EVIDENCE_SCHEMA_VERSION ||
    state.run.rounds.some((round) => round.batch_size || round.route_attempts);
  if (extended && state.run.policy_version !== 2) throw new Error('Start a new run to record extended evidence');
  const schema_version = state.run.discovery || previous?.schema_version === DISCOVERY_SCHEMA_VERSION
    ? DISCOVERY_SCHEMA_VERSION : expanded ? EXPANDED_SCHEMA_VERSION : extended ? EVIDENCE_SCHEMA_VERSION
    : state.run.policy_version === 2 ? SCHEMA_VERSION : FRONTIER_SCHEMA_VERSION;
  const bundle = { schema_version, plugin_version: pluginVersion(), ...validated, exploration: explorationData(state) };
  if (Object.keys(evidence).length) bundle.evidence = evidence;
  let review;
  if (input.review) {
    bundle.review = readReview(input.review);
    if (input.review.monitor) {
      const open = new Set(state.leads.filter(({ status }) => status === 'pending' || status === 'blocked').map(({ question }) => question));
      bundle.review.coverage = state.run.roots.some(({ question }) => open.has(question)) ? 'partial' : 'complete';
    }
    if (!previous || fingerprint(previous) !== bundle.review.baseline_id) throw new Error('Review baseline does not match its checkpoint');
    review = compareResearch(previous, bundle, bundle.review, observed);
  }
  const display = previous && report?.previous !== undefined
    ? validateResearch(extendResearch(previous, additions, report), { requireFindings: false })
    : bundle;
  return { bundle, ...renderReport(display, report), review };
}

async function main([command, ...args]) {
  if (command === 'read' && args.length === 1) {
    console.log(JSON.stringify(readBundle(args[0]), null, 2));
    return;
  }
  if (command === 'start' && [2, 3].includes(args.length)) {
    const [planPath, path, previousPath] = args;
    const plan = object(readJson(planPath), 'research plan');
    const past = previousPath === undefined ? null : readBundle(previousPath);
    if (plan.reuse !== undefined && (past || plan.review)) throw new Error('Use selected evidence when starting a new investigation');
    const seed = plan.reuse === undefined ? null : seedResearch(plan, planPath, readBundle);
    const previous = seed ? validateBundle({
      schema_version: LEGACY_SCHEMA_VERSION, plugin_version: pluginVersion(), ...seed.research,
    }) : past;
    const { question, state } = startRun(plan, previous);
    const entry = {
      checkpoint_version: CHECKPOINT_VERSION, question, run: state.run, previous_hash: previous ? fingerprint(previous) : null,
    };
    if (seed) entry.seed_evidence = readEvidence(seed.evidence, previous);
    if (plan.review !== undefined) {
      if (!past) throw new Error('A review requires a saved investigation');
      entry.review = { ...reviewWindow(plan.review), baseline_id: fingerprint(past) };
      if (plan.review.monitor === true && entry.review.mode === 'update') entry.review.monitor = true;
    }
    writeCheckpointEntry(path, entry, previous);
    console.log(JSON.stringify(frontierStatus(state, question), null, 2));
    return;
  }
  if (command === 'frontier' && (args.length === 1 || (args.length === 2 && args[1] === '--full'))) {
    const full = args[1] === '--full';
    const { state, question, lastRound } = readCheckpoint(args[0], { full });
    console.log(JSON.stringify(frontierStatus(state, question, { full, lastRound }), null, 2));
    return;
  }
  if (command === 'batch' && args.length === 1) {
    console.log(JSON.stringify(parallelWork(readCheckpoint(args[0]).state), null, 2));
    return;
  }
  if (command === 'team-run' && args.length >= 1 && args.length <= 3) {
    const { state, question } = readCheckpoint(args[0], { full: true });
    const jobs = assignments(state, question, parallelWork(state).slots);
    const packet = await runTeam(args[0], state.run.id, jobs, args[1], args[2]);
    const file = join(args[0], 'team', 'packet.json');
    if (!existsSync(file)) writeFileSync(file, json(packet), { flag: 'wx' });
    else if (fingerprint(readJson(file)) !== fingerprint(packet)) throw new Error('Existing team packet differs');
    console.log(json(packet));
    return;
  }
  if (['record', 'record-batch', 'team-merge'].includes(command) && args.length === 2) {
    const { state, question, entries, input: checkpoint } = readCheckpoint(args[0]);
    const draft = readJson(args[1]);
    const input = command === 'team-merge'
      ? teamDrafts(state, assignments(state, question, parallelWork(state).slots), readJson(join(args[0], 'team', 'packet.json')), draft)
      : draft;
    const recorded_at = new Date().toISOString();
    const timestamped = (draft) => ({ ...object(draft, 'round'), recorded_at });
    const rounds = command === 'record'
      ? [applyRound(state, timestamped(input))]
      : applyBatch(state, list(input, 'parallel rounds').map(timestamped));
    const entry = command === 'record' ? rounds[0] : { rounds };
    const name = `round-${rounds[0].number}`;
    writeCheckpointEntry(join(args[0], name), entry);
    if (state.run.policy_version === 2) writeSnapshot(args[0], checkpoint, state, entry, [...entries, name]);
    console.log(JSON.stringify(frontierStatus(state, question, { lastRound: rounds.at(-1) }), null, 2));
    return;
  }
  if (command === 'finish' && args.length === 3) {
    const { bundle, markdown, review, views } = finishCheckpoint(readCheckpoint(args[0], { full: true }), object(readJson(args[1]), 'report draft'));
    publish(args[2], bundle, markdown, review, views);
    return;
  }
  if (command === 'review-preview' && args.length === 2) {
    const { review } = finishCheckpoint(readCheckpoint(args[0], { full: true }), object(readJson(args[1]), 'report draft'));
    if (!review) throw new Error('Start an audit or update before previewing a review');
    console.log(json(review));
    return;
  }
  if (command === 'review-plan' && args.length >= 2 && args.length <= 4) {
    console.log(json(makeReviewPlan(args[0], readBundle(args[1]), args[2], args[3])));
    return;
  }
  if (command === 'monitor-plan' && [1, 2].includes(args.length)) {
    console.log(json(planMonitoring(object(readJson(args[0]), 'monitor configuration'), args[0], readBundle, args[1])));
    return;
  }
  if (command === 'monitor-run' && [1, 2].includes(args.length)) {
    const { runWatch } = await import('./research-monitor.mjs');
    console.log(json(await runWatch({ configPath: args[0], today: args[1] })));
    return;
  }
  if (command === 'monitor-watch' && [1, 2].includes(args.length)) {
    const { watchContinuously } = await import('./research-monitor.mjs');
    await watchContinuously(...args);
    return;
  }
  if (command === 'lookup' && args.length === 2) {
    console.log(json(lookupResearch(collectResearch(args[0], readBundle), args[1])));
    return;
  }
  if (command === 'topic' && args.length === 2) {
    console.log(json(lookupTopics(collectResearch(args[0], readBundle), args[1])));
    return;
  }
  if (command === 'trace' && args.length === 2) {
    console.log(json(traceGraph(buildGraph(collectResearch(args[0], readBundle)), args[1])));
    return;
  }
  if (command === 'channel-plan' && args.length >= 1) {
    console.log(json(channelPlan(args[0], args.slice(1))));
    return;
  }
  if (command === 'export' && [2, 3].includes(args.length)) {
    const graph = buildGraph(collectResearch(args[0], readBundle));
    const files = { 'knowledge-graph.json': json(graph) };
    const fields = ['sources', 'claims', 'entities', 'events', 'relationships', 'observations', 'investigations', 'gaps'];
    const selected = args[2] === undefined ? fields : [...new Set(args[2].split(',').map((value) => value.trim()))];
    for (const field of selected) {
      if (!fields.includes(field)) throw new Error('Unknown export section ' + field);
      files[field + '.jsonl'] = graph[field].map((entry) => JSON.stringify(entry) + '\n').join('');
    }
    publishFiles(args[1], files, 'knowledge-graph.json');
    console.log(json({ graph: join(args[1], 'knowledge-graph.json'), skipped: graph.skipped }));
    return;
  }
  if (command === 'discover' && [2, 3].includes(args.length)) {
    console.log(json(await discover(...args)));
    return;
  }

  const isSave = command === 'save' && args.length === 2;
  const isContinuation = command === 'continue' && args.length === 3;
  if (!isSave && !isContinuation) {
    throw new Error([
      'Usage: research-bundle.mjs',
      '  start <plan.json> <new-checkpoint-dir> [research.json]',
      '  frontier <checkpoint-dir> [--full]',
      '  record <checkpoint-dir> <round.json>',
      '  batch <checkpoint-dir>',
      '  team-run <checkpoint-dir> [model] [reasoning-effort]',
      '  team-merge <checkpoint-dir> <review.json>',
      '  record-batch <checkpoint-dir> <rounds.json>',
      '  finish <checkpoint-dir> <draft.json> <new-output-dir>',
      '  review-plan <audit|update> <research.json> [since] [through]',
      '  review-preview <checkpoint-dir> <draft.json>',
      '  monitor-plan <watch.json> [today]',
      '  monitor-run <watch.json> [today]',
      '  monitor-watch <watch.json> [poll-seconds]',
      '  lookup <research-root> <query>',
      '  topic <research-root> <topic>',
      '  trace <research-root> <claim|entity|URL>',
      '  export <research-root> <new-output-dir> [sections]',
      '  channel-plan <topic> [channels...]',
      '  discover <provider> <query|DOI|URL> [date|direction]',
      '  read <research.json>',
      '  save <draft.json> <new-output-dir>',
      '  continue <legacy-research.json> <update.json> <new-output-dir>',
    ].join('\n'));
  }
  const draft = object(readJson(args.at(-2)), isContinuation ? 'continuation draft' : 'draft');
  const report = draft.report === undefined ? undefined : object(draft.report, 'report');
  if (isSave && report?.previous !== undefined) throw new Error('report.previous is only supported on continuation');
  const previous = isContinuation ? readBundle(args[0]) : null;
  if (previous && previous.schema_version !== LEGACY_SCHEMA_VERSION) {
    throw new Error('Use start with this research.json to continue its exploration history');
  }
  const research = previous ? extendResearch(previous, draft, report) : draft;

  const bundle = {
    schema_version: LEGACY_SCHEMA_VERSION,
    plugin_version: pluginVersion(),
    ...validateResearch(research),
  };
  publish(args.at(-1), bundle, renderReport(bundle, report).markdown);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
