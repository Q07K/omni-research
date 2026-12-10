import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { evidence, list, object, source, text, webUrl } from './research-data.mjs';

const DEFAULT_LIMITS = { max_rounds: 8, max_searches: 16, max_depth: 3, low_gain_rounds: 3 };
const OUTCOMES = new Set(['pending', 'resolved', 'blocked', 'excluded']);

function integer(value, field, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) throw new Error(`${field} must be an integer of at least ${minimum}`);
  return value;
}

function strings(values, field) {
  return list(values, field).map((value, index) => text(value, `${field}[${index}]`));
}

function key(value) {
  return value.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
}

function urlKey(value) {
  const url = new URL(value);
  if (!/^#(?:\/|!)/.test(url.hash)) url.hash = '';
  for (const name of new Set(url.searchParams.keys())) {
    if (/^(?:utm_|fbclid$|gclid$)/i.test(name)) url.searchParams.delete(name);
  }
  return url.href;
}

function timestamp(value, field) {
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) throw new Error(`${field} must be an ISO UTC timestamp`);
  return value;
}

function leadDraft(value, field) {
  const input = object(value, field);
  if (!['high', 'normal'].includes(input.priority)) throw new Error(`${field}.priority must be high or normal`);
  return { question: text(input.question, `${field}.question`), priority: input.priority, reason: text(input.reason, `${field}.reason`) };
}

function baseState(previous) {
  const exploration = previous?.exploration;
  return {
    base_source_count: exploration?.base_source_count ?? previous?.sources.length ?? 0,
    base_finding_count: exploration?.base_finding_count ?? previous?.findings.length ?? 0,
    sources: [...(previous?.sources ?? [])],
    findings: [...(previous?.findings ?? [])],
    leads: (exploration?.leads ?? []).map((lead) => ({ ...lead })),
    runs: [...(exploration?.runs ?? [])],
  };
}

function addLead(state, draft, parent, discoveredAt) {
  const existing = state.leads.find(({ question }) => key(question) === key(draft.question));
  if (existing) {
    if (existing.status === 'pending' && existing.priority === 'normal' && draft.priority === 'high') {
      existing.priority = 'high';
      existing.priority_reason = draft.reason;
    }
    return;
  }
  state.leads.push({
    ...draft, id: `L${state.leads.length + 1}`, parent_lead_id: parent?.id ?? null,
    discovered_from: draft.discovered_from ?? [], depth: parent ? parent.depth + 1 : 0,
    status: 'pending', discovered_at: discoveredAt,
  });
}

function beginRun(state, value) {
  const input = object(value, 'research run');
  const id = text(input.id, 'run.id');
  if (state.runs.some((run) => run.id === id)) throw new Error(`Duplicate run id ${id}`);
  if (input.parent_run_id !== (state.runs.at(-1)?.id ?? null)) throw new Error('Invalid parent_run_id');
  const startedAt = timestamp(input.started_at, 'run.started_at');
  const limits = object(input.limits ?? {}, 'limits');
  const roots = list(input.roots, 'roots').map((entry, index) => leadDraft(entry, `roots[${index}]`));
  const reopened = [...new Set(strings(input.reopen_lead_ids ?? [], 'reopen_lead_ids'))];
  for (const leadId of reopened) {
    const lead = state.leads.find((entry) => entry.id === leadId);
    if (lead?.status !== 'blocked') throw new Error(`Only a blocked lead can be reopened: ${leadId}`);
    lead.status = 'pending';
  }
  for (const root of roots) addLead(state, root, null, startedAt);
  if (!state.leads.some((lead) => lead.status === 'pending')) throw new Error('Supply a new or reopened lead for this run');

  state.run = {
    id, parent_run_id: input.parent_run_id, started_at: startedAt, scope: text(input.scope, 'scope'),
    roots, reopen_lead_ids: reopened,
    limits: {
      max_rounds: integer(limits.max_rounds ?? DEFAULT_LIMITS.max_rounds, 'max_rounds', 1),
      max_searches: integer(limits.max_searches ?? DEFAULT_LIMITS.max_searches, 'max_searches'),
      max_depth: integer(limits.max_depth ?? DEFAULT_LIMITS.max_depth, 'max_depth'),
      low_gain_rounds: integer(limits.low_gain_rounds ?? DEFAULT_LIMITS.low_gain_rounds, 'low_gain_rounds', 1),
    },
    rounds: [],
  };
  state.inheritedIds = new Set(state.sources.map(({ id }) => id));
  state.queries = new Set();
  state.attempts = new Map();
  state.reused = new Set();
  state.inspected = new Set();
  state.usage = { rounds: 0, searches: 0, new_findings: 0, low_gain_streak: 0 };
  return state;
}

export function startRun(plan, previous) {
  const roots = list(plan.leads ?? [], 'leads').map((entry, index) => leadDraft(entry, `leads[${index}]`));
  if (previous && !previous.exploration) {
    for (const question of previous.gaps) roots.push({ question, priority: 'high', reason: 'Open gap from the previous bundle.' });
  }
  const run = {
    id: randomUUID(), parent_run_id: previous?.exploration?.runs.at(-1).id ?? null,
    started_at: new Date().toISOString(), scope: plan.scope ?? previous?.scope, roots,
    limits: plan.limits, reopen_lead_ids: plan.reopen_lead_ids,
  };
  const question = previous?.question ?? text(plan.question, 'question');
  return { question, state: beginRun(baseState(previous), run) };
}

function usage(state) {
  return { ...state.usage, inspected_sources: state.inspected.size, reused_sources: state.reused.size };
}

function coverage({ leads }) {
  const counts = { pending: 0, resolved: 0, blocked: 0, excluded: 0 };
  for (const { status } of leads) counts[status]++;
  return counts;
}

function nextDecision(state) {
  const { limits } = state.run;
  const remaining = { remaining_searches: limits.max_searches - state.usage.searches };
  const pending = state.leads.filter(({ status }) => status === 'pending');
  if (!pending.length) {
    return { ...remaining, stop_kind: state.leads.some(({ status }) => status === 'blocked') ? 'blocked' : 'frontier_exhausted' };
  }
  if (state.usage.rounds >= limits.max_rounds) return { ...remaining, stop_kind: 'round_budget' };
  const eligible = pending.filter(({ depth }) => depth <= limits.max_depth);
  if (!eligible.length) return { ...remaining, stop_kind: 'depth_limit' };
  const high = eligible.filter(({ priority }) => priority === 'high');
  if (!high.length && state.usage.low_gain_streak >= limits.low_gain_rounds) return { ...remaining, stop_kind: 'low_gain' };

  const candidates = high.length ? high : eligible;
  const nextLead = candidates.reduce((best, lead) => {
    return (state.attempts.get(lead.id) ?? 0) < (state.attempts.get(best.id) ?? 0) ? lead : best;
  });
  return { ...remaining, next_lead_id: nextLead.id };
}

export function frontierStatus(state, question) {
  return {
    question, scope: state.run.scope, run_id: state.run.id, next_round: state.usage.rounds + 1,
    decision: nextDecision(state), usage: usage(state), coverage: coverage(state),
    leads: state.leads, sources: state.sources, findings: state.findings,
    prior_searches: [...new Set(state.runs.flatMap(({ rounds }) => rounds.flatMap(({ queries }) => queries)))],
    round_history: state.run.rounds.map(({ number, lead_id, queries, visited_source_ids, attempted_urls, outcome, reason, new_findings }) =>
      ({ number, lead_id, queries, visited_source_ids, attempted_urls, outcome, reason, new_findings })),
  };
}

function roundSources(state, value) {
  const byId = new Set(state.sources.map(({ id }) => id));
  const byUrl = new Map(state.sources.map(({ id, url }) => [urlKey(url), id]));
  const sources = list(value, 'round.sources').map(source);
  for (const { id, url } of sources) {
    if (byId.has(id)) throw new Error(`Source ID ${id} is already recorded`);
    const normalized = urlKey(url);
    if (byUrl.has(normalized)) throw new Error(`This URL is already recorded as ${byUrl.get(normalized)}; reuse its source ID`);
    byId.add(id);
    byUrl.set(normalized, id);
  }
  return { sources, byId };
}

function roundFindings(state, value, inspected) {
  const findings = [];
  const claimKey = ({ text }) => key(text);
  const citationKey = (finding) => JSON.stringify([claimKey(finding), [...finding.source_ids].sort()]);
  const knownClaims = new Set(state.findings.map(claimKey));
  const knownCitations = new Set(state.findings.map(citationKey));
  let newFindings = 0;
  for (const [index, item] of list(value, 'round.findings').entries()) {
    const finding = evidence(item, `round.findings[${index}]`, inspected, false);
    const citation = citationKey(finding);
    if (knownCitations.has(citation)) continue;
    const claim = claimKey(finding);
    if (!knownClaims.has(claim)) newFindings++;
    knownClaims.add(claim);
    knownCitations.add(citation);
    findings.push(finding);
  }
  return { findings, newFindings };
}

export function applyRound(state, value) {
  const input = object(value, 'round');
  if (input.number !== state.usage.rounds + 1) throw new Error(`Stale round; next round is ${state.usage.rounds + 1}`);
  const decision = nextDecision(state);
  if (decision.stop_kind) throw new Error(`The frontier stopped: ${decision.stop_kind}`);
  if (input.lead_id !== decision.next_lead_id) throw new Error(`The next lead is ${decision.next_lead_id}`);
  const lead = state.leads.find(({ id }) => id === input.lead_id);
  const recordedAt = timestamp(input.recorded_at, 'round.recorded_at');
  const queries = strings(input.queries, 'round.queries');
  if (queries.length > decision.remaining_searches) throw new Error('Round exceeds the remaining search budget');
  const queryKeys = new Set(state.queries);
  for (const query of queries) {
    const normalized = key(query);
    if (queryKeys.has(normalized)) throw new Error(`Search query is already recorded in this run: ${query}`);
    queryKeys.add(normalized);
  }

  const { sources, byId } = roundSources(state, input.sources);
  const visited = new Set(strings(input.visited_source_ids, 'round.visited_source_ids'));
  for (const id of visited) {
    if (!byId.has(id)) throw new Error(`Round visited unknown source ${id}`);
  }
  for (const { id } of sources) {
    if (!visited.has(id)) throw new Error(`New source ${id} must also be listed as visited`);
  }
  const attemptedUrls = [...new Set(list(input.attempted_urls ?? [], 'round.attempted_urls').map((url) => webUrl(url, 'attempted URL').href))];
  const { findings, newFindings } = roundFindings(state, input.findings, visited);
  const children = list(input.leads, 'round.leads').map((entry, index) => {
    const child = leadDraft(entry, `round.leads[${index}]`);
    const from = [...new Set(strings(entry.discovered_from, 'discovered_from'))];
    if (!from.length || from.some((id) => !visited.has(id))) throw new Error('A child lead must cite an inspected source from this round');
    return { ...child, discovered_from: from };
  });
  const { outcome } = input;
  const reason = text(input.reason, 'round.reason');
  if (!OUTCOMES.has(outcome)) throw new Error('round.outcome must be pending, resolved, blocked, or excluded');
  if (outcome === 'resolved' && !findings.length && !state.findings.some(({ source_ids }) => source_ids.some((id) => visited.has(id)))) {
    throw new Error('A resolved lead requires a finding backed by a source visited in this round');
  }
  if (outcome !== 'excluded' && !queries.length && !visited.size && !attemptedUrls.length) {
    throw new Error('A research round must record a search or an attempted source');
  }
  const round = {
    number: input.number, lead_id: lead.id, recorded_at: recordedAt, queries,
    visited_source_ids: [...visited], attempted_urls: attemptedUrls, sources, findings,
    leads: children, outcome, reason, new_findings: newFindings,
  };
  for (const metric of ['elapsed_ms', 'tokens']) {
    if (input[metric] !== undefined) round[metric] = integer(input[metric], `round.${metric}`);
  }

  state.run.rounds.push(round);
  state.sources.push(...sources);
  state.findings.push(...findings);
  lead.status = outcome;
  for (const child of children) addLead(state, child, lead, recordedAt);
  state.queries = queryKeys;
  state.attempts.set(lead.id, (state.attempts.get(lead.id) ?? 0) + 1);
  for (const id of visited) {
    state.inspected.add(id);
    if (state.inheritedIds.has(id)) state.reused.add(id);
  }
  state.usage.rounds++;
  state.usage.searches += queries.length;
  state.usage.new_findings += newFindings;
  state.usage.low_gain_streak = newFindings ? 0 : state.usage.low_gain_streak + 1;
  return round;
}

export function restoreRun(previous, run, rounds) {
  const state = beginRun(baseState(previous), run);
  for (const round of rounds) applyRound(state, round);
  return state;
}

const STOP_REASONS = {
  blocked: 'Remaining leads are blocked.',
  frontier_exhausted: 'All recorded leads were resolved or excluded.',
  round_budget: 'The round budget was reached.',
  search_budget: 'The search budget was reached and the remaining lead requires another query.',
  depth_limit: 'Remaining leads exceed the depth limit.',
  low_gain: 'Recent rounds added no new findings and no eligible high-priority lead remains.',
};

export function closeRun(state, input) {
  let decision = nextDecision(state);
  const close = {};
  for (const field of ['stop_reason', 'search_limit', 'user_limit']) {
    if (input[field] !== undefined) close[field] = text(input[field], field);
  }
  if (close.user_limit && close.search_limit) throw new Error('Choose either user_limit or search_limit');
  if (close.search_limit && decision.remaining_searches !== 0) throw new Error('The search budget has not been reached');
  if (!decision.stop_kind && close.search_limit) {
    decision = { remaining_searches: 0, stop_kind: 'search_budget' };
  }
  if (!decision.stop_kind && close.user_limit) {
    decision = { remaining_searches: decision.remaining_searches, stop_kind: 'user_limit' };
  }
  if (!decision.stop_kind) throw new Error(`The frontier has a next lead: ${decision.next_lead_id}`);
  const stopReason = close.stop_reason ?? close.user_limit ?? close.search_limit ?? STOP_REASONS[decision.stop_kind];
  state.runs.push({ ...state.run, close, decision, usage: usage(state), coverage: coverage(state) });
  const gaps = state.leads.filter(({ status }) => ['pending', 'blocked'].includes(status)).map(({ question }) => question);
  return { gaps, stop_reason: stopReason };
}

export function explorationData(state) {
  return {
    base_source_count: state.base_source_count, base_finding_count: state.base_finding_count,
    runs: state.runs, leads: state.leads,
  };
}

export function readExploration(bundle, value) {
  const input = object(value, 'exploration');
  const sourceCount = integer(input.base_source_count, 'exploration.base_source_count');
  const findingCount = integer(input.base_finding_count, 'exploration.base_finding_count');
  const runs = list(input.runs, 'exploration.runs');
  if (!runs.length || sourceCount > bundle.sources.length || findingCount > bundle.findings.length) {
    throw new Error('Invalid exploration baseline or run history');
  }
  const state = baseState({ sources: bundle.sources.slice(0, sourceCount), findings: bundle.findings.slice(0, findingCount) });
  let result;
  for (const entry of runs) {
    const run = object(entry, 'research run');
    beginRun(state, run);
    for (const round of list(run.rounds, 'run.rounds')) applyRound(state, round);
    result = closeRun(state, object(run.close, 'run.close'));
  }
  const data = explorationData(state);
  if (!isDeepStrictEqual(input, data) || !isDeepStrictEqual(bundle.sources, state.sources) ||
      !isDeepStrictEqual(bundle.findings, state.findings) || !isDeepStrictEqual(bundle.gaps, result.gaps) ||
      bundle.stop_reason !== result.stop_reason || bundle.scope !== state.run.scope) {
    throw new Error('Research bundle does not match its exploration history');
  }
  return data;
}
