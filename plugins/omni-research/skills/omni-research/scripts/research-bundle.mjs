import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { list, object, text, validateResearch } from './research-data.mjs';
import { applyRound, closeRun, explorationData, frontierStatus, readExploration, restoreRun, startRun } from './research-frontier.mjs';

const LEGACY_SCHEMA_VERSION = 1;
const SCHEMA_VERSION = 2;
const CHECKPOINT_VERSION = 1;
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
  if (![LEGACY_SCHEMA_VERSION, SCHEMA_VERSION].includes(bundle.schema_version)) {
    throw new Error(`Unsupported schema_version ${JSON.stringify(bundle.schema_version)}; expected ${LEGACY_SCHEMA_VERSION} or ${SCHEMA_VERSION}`);
  }
  const result = {
    schema_version: bundle.schema_version,
    plugin_version: text(bundle.plugin_version, 'plugin_version'),
    ...validateResearch(bundle, { requireFindings: bundle.schema_version === LEGACY_SCHEMA_VERSION }),
  };
  if (bundle.schema_version === SCHEMA_VERSION) result.exploration = readExploration(result, bundle.exploration);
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
  if (report !== undefined) {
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

  return [
    `# ${labels.title}`,
    `**${labels.question}** ${question}\n\n**${labels.scope}** ${bundle.scope}`,
    `## ${labels.summary}\n\n${bundle.summary}`,
    `## ${labels.findings}\n\n${bullets(bundle.findings.map(withEvidence))}`,
    `## ${labels.timeline}\n\n${bullets(bundle.timeline.map(withEvidence))}`,
    `## ${labels.conflicts}\n\n${bullets(bundle.conflicts.map(withEvidence))}`,
    `## ${labels.gaps}\n\n${bullets(gaps.map((gap) => gap.text))}`,
    `**${labels.stop_reason}** ${bundle.stop_reason}`,
    `## ${labels.sources}\n\n${bullets(bundle.sources.map((entry) => {
      const publication = entry.published_on ? `, ${labels.published} ${entry.published_on}` : '';
      return `${cite([entry.id])} ${entry.title} (${labels[entry.kind]}${publication}, ${labels.accessed} ${entry.accessed_on})`;
    }))}`,
  ].join('\n\n') + '\n';
}

function publish(output, bundle, markdown) {
  mkdirSync(dirname(output), { recursive: true });
  try {
    mkdirSync(output);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Output already exists: ${output}`);
    throw error;
  }

  const report = join(output, 'report.md');
  const staged = join(output, 'research.json.tmp');
  const state = join(output, 'research.json');
  try {
    writeFileSync(report, markdown, { flag: 'wx' });
    writeFileSync(staged, JSON.stringify(bundle, null, 2) + '\n', { flag: 'wx' });
    // The complete research.json is the marker that both files are ready for reuse.
    renameSync(staged, state);
  } catch (error) {
    for (const file of [staged, report]) {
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
  console.log(JSON.stringify({ report, research: state }));
}

function writeCheckpointEntry(path, value) {
  if (existsSync(path)) throw new Error(`Checkpoint entry already exists: ${path}`);
  mkdirSync(dirname(path), { recursive: true });
  const staged = mkdtempSync(join(dirname(path), '.omni-staged-'));
  const entry = join(staged, 'entry.json');
  try {
    writeFileSync(entry, JSON.stringify(value, null, 2) + '\n');
    // A committed entry is a nonempty directory, so another writer cannot replace it.
    renameSync(staged, path);
  } catch (error) {
    if (existsSync(entry)) unlinkSync(entry);
    rmdirSync(staged);
    if (existsSync(path)) throw new Error(`Checkpoint entry already exists: ${path}`);
    throw error;
  }
}

function readCheckpoint(path) {
  const input = object(readJson(join(path, 'entry.json')), 'checkpoint');
  if (input.checkpoint_version !== CHECKPOINT_VERSION) throw new Error('Unsupported checkpoint version');
  const previous = input.previous === null ? null : validateBundle(input.previous);
  const roundNames = readdirSync(path).filter((name) => /^round-[1-9]\d*$/.test(name))
    .sort((left, right) => Number(left.slice(6)) - Number(right.slice(6)));
  const rounds = roundNames.map((name) => readJson(join(path, name, 'entry.json')));
  return { previous, question: text(input.question, 'question'), state: restoreRun(previous, input.run, rounds) };
}

function finishCheckpoint(checkpoint, draft, output) {
  const { previous, question, state } = checkpoint;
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
  const bundle = {
    schema_version: SCHEMA_VERSION,
    plugin_version: pluginVersion(),
    ...validateResearch(previous ? extendResearch(previous, additions) : additions, { requireFindings: false }),
    exploration: explorationData(state),
  };
  const display = previous && report?.previous !== undefined
    ? validateResearch(extendResearch(previous, additions, report), { requireFindings: false })
    : bundle;
  publish(output, bundle, renderReport(display, report));
}

function main([command, ...args]) {
  if (command === 'read' && args.length === 1) {
    console.log(JSON.stringify(readBundle(args[0]), null, 2));
    return;
  }
  if (command === 'start' && [2, 3].includes(args.length)) {
    const [planPath, path, previousPath] = args;
    const previous = previousPath === undefined ? null : readBundle(previousPath);
    const { question, state } = startRun(object(readJson(planPath), 'research plan'), previous);
    writeCheckpointEntry(path, { checkpoint_version: CHECKPOINT_VERSION, question, run: state.run, previous });
    console.log(JSON.stringify(frontierStatus(state, question), null, 2));
    return;
  }
  if (command === 'frontier' && args.length === 1) {
    const { state, question } = readCheckpoint(args[0]);
    console.log(JSON.stringify(frontierStatus(state, question), null, 2));
    return;
  }
  if (command === 'record' && args.length === 2) {
    const { state, question } = readCheckpoint(args[0]);
    const input = object(readJson(args[1]), 'round');
    const round = applyRound(state, { ...input, recorded_at: new Date().toISOString() });
    writeCheckpointEntry(join(args[0], `round-${round.number}`), round);
    console.log(JSON.stringify(frontierStatus(state, question), null, 2));
    return;
  }
  if (command === 'finish' && args.length === 3) {
    finishCheckpoint(readCheckpoint(args[0]), object(readJson(args[1]), 'report draft'), args[2]);
    return;
  }

  const isSave = command === 'save' && args.length === 2;
  const isContinuation = command === 'continue' && args.length === 3;
  if (!isSave && !isContinuation) {
    throw new Error([
      'Usage: research-bundle.mjs',
      '  start <plan.json> <new-checkpoint-dir> [research.json]',
      '  frontier <checkpoint-dir>',
      '  record <checkpoint-dir> <round.json>',
      '  finish <checkpoint-dir> <draft.json> <new-output-dir>',
      '  read <research.json>',
      '  save <draft.json> <new-output-dir>',
      '  continue <legacy-research.json> <update.json> <new-output-dir>',
    ].join('\n'));
  }
  const draft = object(readJson(args.at(-2)), isContinuation ? 'continuation draft' : 'draft');
  const report = draft.report === undefined ? undefined : object(draft.report, 'report');
  if (isSave && report?.previous !== undefined) throw new Error('report.previous is only supported on continuation');
  const previous = isContinuation ? readBundle(args[0]) : null;
  if (previous?.schema_version === SCHEMA_VERSION) throw new Error('Use start with this research.json to continue its exploration history');
  const research = previous ? extendResearch(previous, draft, report) : draft;

  const bundle = {
    schema_version: LEGACY_SCHEMA_VERSION,
    plugin_version: pluginVersion(),
    ...validateResearch(research),
  };
  publish(args.at(-1), bundle, renderReport(bundle, report));
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
