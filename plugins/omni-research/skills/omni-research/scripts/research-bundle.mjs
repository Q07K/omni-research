import { mkdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const SCHEMA_VERSION = 1;
const SOURCE_KINDS = new Set(['primary', 'independent', 'other']);

function readJson(input) {
  try {
    return JSON.parse(readFileSync(input, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`Cannot read ${input}: ${error.message}`);
  }
}

function object(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field} must be an object`);
  }
  return value;
}

function text(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${field} must be nonempty text`);
  }
  return value.trim();
}

function list(value, field) {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  return value;
}

function date(value, field, partial = false) {
  const input = text(value, field);
  const pattern = partial ? /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/ : /^\d{4}-\d{2}-\d{2}$/;
  if (!pattern.test(input)) throw new Error(`${field} must be an ISO date`);
  const fullDate = ['-01-01', '-01', ''][input.split('-').length - 1];
  const normalized = input + fullDate;
  const parsed = new Date(`${normalized}T00:00:00Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== normalized) {
    throw new Error(`${field} must be a valid date`);
  }
  return input;
}

function source(value, index) {
  const field = `sources[${index}]`;
  const input = object(value, field);
  const id = text(input.id, `${field}.id`);
  if (!/^S[1-9]\d*$/.test(id)) throw new Error(`${field}.id must be S followed by a positive integer`);

  const rawUrl = text(input.url, `${field}.url`);
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`${field}.url must be an HTTP or HTTPS URL`);
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error(`${field}.url must be an HTTP or HTTPS URL without credentials`);
  }
  if (!SOURCE_KINDS.has(input.kind)) throw new Error(`${field}.kind must be primary, independent, or other`);

  const normalized = {
    id,
    url: url.href,
    title: text(input.title, `${field}.title`),
    kind: input.kind,
    accessed_on: date(input.accessed_on, `${field}.accessed_on`),
  };
  if (input.published_on !== undefined) normalized.published_on = date(input.published_on, `${field}.published_on`, true);
  return normalized;
}

function evidence(value, field, sourceIds, hasDate) {
  const input = object(value, field);
  const ids = [...new Set(list(input.source_ids, `${field}.source_ids`))];
  if (ids.length === 0) throw new Error(`${field} must cite at least one source`);
  for (const id of ids) {
    if (!sourceIds.has(id)) throw new Error(`${field} cites unknown source ${JSON.stringify(id)}`);
  }
  const entry = { text: text(input.text, `${field}.text`), source_ids: ids };
  if (hasDate) entry.date = date(input.date, `${field}.date`, true);
  return entry;
}

function validateResearch(value) {
  const sources = list(value.sources, 'sources').map(source);
  if (!sources.length) throw new Error('Research must contain at least one source');
  const sourceIds = new Set(sources.map((entry) => entry.id));
  if (sourceIds.size !== sources.length) throw new Error('Source IDs must be unique');

  const findings = list(value.findings, 'findings').map((entry, i) => evidence(entry, `findings[${i}]`, sourceIds, false));
  if (!findings.length) throw new Error('Research must contain at least one finding');
  const timeline = list(value.timeline, 'timeline').map((entry, i) => evidence(entry, `timeline[${i}]`, sourceIds, true));
  timeline.sort((left, right) => left.date.localeCompare(right.date));
  const conflicts = list(value.conflicts, 'conflicts').map((entry, i) => evidence(entry, `conflicts[${i}]`, sourceIds, false));

  return {
    question: text(value.question, 'question'),
    scope: text(value.scope, 'scope'),
    summary: text(value.summary, 'summary'),
    sources,
    findings,
    timeline,
    conflicts,
    gaps: list(value.gaps, 'gaps').map((entry, i) => text(entry, `gaps[${i}]`)),
    stop_reason: text(value.stop_reason, 'stop_reason'),
  };
}

function readBundle(input) {
  const bundle = object(readJson(input), 'research bundle');
  if (bundle.schema_version !== SCHEMA_VERSION) {
    throw new Error(`Unsupported schema_version ${JSON.stringify(bundle.schema_version)}; expected ${SCHEMA_VERSION}`);
  }
  return {
    schema_version: bundle.schema_version,
    plugin_version: text(bundle.plugin_version, 'plugin_version'),
    ...validateResearch(bundle),
  };
}

function extendResearch(previous, update) {
  return {
    question: previous.question,
    scope: update.scope ?? previous.scope,
    summary: update.summary,
    sources: [...previous.sources, ...list(update.sources, 'sources')],
    findings: [...previous.findings, ...list(update.findings, 'findings')],
    timeline: [...previous.timeline, ...list(update.timeline, 'timeline')],
    conflicts: [...previous.conflicts, ...list(update.conflicts, 'conflicts')],
    gaps: update.gaps,
    stop_reason: update.stop_reason,
  };
}

function renderReport(bundle) {
  const urls = new Map(bundle.sources.map(({ id, url }) => [id, url]));
  const cite = (ids) => ids.map((id) => `[${id}](<${urls.get(id)}>)`).join(' ');
  const withEvidence = ({ text: entry, source_ids: ids, date: eventDate }) =>
    `${eventDate ? `**${eventDate}** ` : ''}${entry} ${cite(ids)}`;
  const bullets = (values) => values.length ? values.map((value) => `- ${value}`).join('\n') : '- None recorded.';

  return [
    '# Omni Research',
    `**Question** ${bundle.question}\n\n**Scope** ${bundle.scope}`,
    `## Summary\n\n${bundle.summary}`,
    `## Findings\n\n${bullets(bundle.findings.map(withEvidence))}`,
    `## Timeline\n\n${bullets(bundle.timeline.map(withEvidence))}`,
    `## Conflicting evidence\n\n${bullets(bundle.conflicts.map(withEvidence))}`,
    `## Open leads and coverage gaps\n\n${bullets(bundle.gaps)}`,
    `**Stop reason** ${bundle.stop_reason}`,
    `## Sources\n\n${bullets(bundle.sources.map((entry) => {
      const publication = entry.published_on ? `, published ${entry.published_on}` : '';
      return `${cite([entry.id])} ${entry.title} (${entry.kind}${publication}, accessed ${entry.accessed_on})`;
    }))}`,
  ].join('\n\n') + '\n';
}

function publish(output, bundle) {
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
    writeFileSync(report, renderReport(bundle), { flag: 'wx' });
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

function main([command, ...args]) {
  if (command === 'read' && args.length === 1) {
    console.log(JSON.stringify(readBundle(args[0]), null, 2));
    return;
  }

  let research;
  if (command === 'save' && args.length === 2) {
    research = object(readJson(args[0]), 'draft');
  } else if (command === 'continue' && args.length === 3) {
    research = extendResearch(readBundle(args[0]), object(readJson(args[1]), 'continuation draft'));
  } else {
    throw new Error('Usage: research-bundle.mjs read <research.json> | save <draft.json> <new-dir> | continue <research.json> <update.json> <new-dir>');
  }

  const manifest = readJson(new URL('../../../plugin.json', import.meta.url));
  publish(args.at(-1), {
    schema_version: SCHEMA_VERSION,
    plugin_version: text(manifest.version, 'manifest.version'),
    ...validateResearch(research),
  });
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
