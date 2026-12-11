const SOURCE_KINDS = new Set(['primary', 'independent', 'other']);

export function object(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field} must be an object`);
  }
  return value;
}

export function text(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${field} must be nonempty text`);
  }
  return value.trim();
}

export function list(value, field) {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  return value;
}

export function date(value, field, partial = false) {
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

export function webUrl(value, field) {
  const rawUrl = text(value, field);
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`${field} must be an HTTP or HTTPS URL`);
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error(`${field} must be an HTTP or HTTPS URL without credentials`);
  }
  return url;
}

export function urlKey(value) {
  const url = new URL(value);
  if (!/^#(?:\/|!)/.test(url.hash)) url.hash = '';
  for (const name of new Set(url.searchParams.keys())) {
    if (/^(?:utm_|fbclid$|gclid$)/i.test(name)) url.searchParams.delete(name);
  }
  return url.href;
}

export function source(value, index) {
  const field = `sources[${index}]`;
  const input = object(value, field);
  const id = text(input.id, `${field}.id`);
  if (!/^S[1-9]\d*$/.test(id)) throw new Error(`${field}.id must be S followed by a positive integer`);

  const url = webUrl(input.url, `${field}.url`);
  if (!SOURCE_KINDS.has(input.kind)) throw new Error(`${field}.kind must be primary, independent, or other`);

  const normalized = {
    id,
    url: url.href,
    title: text(input.title, `${field}.title`),
    kind: input.kind,
    accessed_on: date(input.accessed_on, `${field}.accessed_on`),
  };
  if (input.published_on !== undefined) normalized.published_on = date(input.published_on, `${field}.published_on`, true);
  if (input.origin_url !== undefined) normalized.origin_url = webUrl(input.origin_url, `${field}.origin_url`).href;
  return normalized;
}

export function evidence(value, field, sourceIds, hasDate) {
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

export function validateResearch(value, { requireFindings = true } = {}) {
  const sources = list(value.sources, 'sources').map(source);
  if (requireFindings && !sources.length) throw new Error('Research must contain at least one source');
  const sourceIds = new Set(sources.map((entry) => entry.id));
  if (sourceIds.size !== sources.length) throw new Error('Source IDs must be unique');

  const findings = list(value.findings, 'findings').map((entry, i) => evidence(entry, `findings[${i}]`, sourceIds, false));
  if (requireFindings && !findings.length) throw new Error('Research must contain at least one finding');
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
