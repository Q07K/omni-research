import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { evidence, list, object, source, text, urlKey, webUrl } from './research-data.mjs';
import { assessFindings, assessResolution, emptyGain, findingId, wordingKey as key } from './research-findings.mjs';
import { readRouteAttempts, requiresExpandedRoute } from './research-discovery.mjs';
import { discoveryContext, firstPassQueue, prepareDiscovery, queryAllowance, readProbe, validateDiscovery } from './research-first-pass.mjs';
import { validateTeam } from './research-team.mjs';

const PROFILES = {
  quick: { max_rounds: 4, max_searches: 8, max_depth: 2 },
  standard: { max_rounds: 8, max_searches: 16, max_depth: 3 },
  deep: { max_rounds: 20, max_searches: 50, max_depth: 5 },
  omni: { max_rounds: 50, max_searches: 150, max_depth: 8 },
};
const EXPLORATION_INTERVAL = 4;
export const MAX_PARALLEL_LEADS = 8;
const OUTCOMES = new Set(['pending', 'resolved', 'blocked', 'excluded']);

function integer(value, field, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) throw new Error(`${field} must be an integer of at least ${minimum}`);
  return value;
}

function strings(values, field) {
  return list(values, field).map((value, index) => text(value, `${field}[${index}]`));
}

function timestamp(value, field) {
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) throw new Error(`${field} must be an ISO UTC timestamp`);
  return value;
}

function leadDraft(value, field, dimensions, discovery = false) {
  const input = object(value, field);
  if (!['high', 'normal'].includes(input.priority)) throw new Error(`${field}.priority must be high or normal`);
  const draft = { question: text(input.question, `${field}.question`), priority: input.priority, reason: text(input.reason, `${field}.reason`) };
  if (discovery && input.probe !== undefined) draft.probe = text(input.probe, field + '.probe');
  if (dimensions && input.dimension !== undefined) {
    draft.dimension = text(input.dimension, `${field}.dimension`);
    if (!dimensions.includes(draft.dimension)) throw new Error(`${field}.dimension must be a planned dimension`);
  }
  return draft;
}

function baseState(previous) {
  const exploration = previous?.exploration;
  const rounds = (exploration?.runs ?? []).flatMap((run) => run.rounds);
  return {
    base_source_count: exploration?.base_source_count ?? previous?.sources.length ?? 0,
    base_finding_count: exploration?.base_finding_count ?? previous?.findings.length ?? 0,
    sources: [...(previous?.sources ?? [])],
    findings: [...(previous?.findings ?? [])],
    leads: structuredClone(exploration?.leads ?? []),
    runs: [...(exploration?.runs ?? [])],
    lastRounds: new Map(rounds.map((round) => [round.lead_id, attemptSummary(round)])),
    assessments: new Map((exploration?.runs ?? []).flatMap(({ policy_version, rounds }) => policy_version === 2
      ? rounds.flatMap(({ findings }) => findings.filter(({ id }) => id).map((finding) => [finding.id, finding]))
      : [])),
  };
}

function addLead(state, draft, parent, discoveredAt) {
  const adaptive = state.run.policy_version === 2;
  const dimension = draft.dimension ?? (state.run.discovery || state.run.dimensions?.includes(parent?.dimension) ? parent?.dimension : undefined);
  const existing = state.leads.find(({ question }) => key(question) === key(draft.question));
  const discovery = parent && { parent_lead_id: parent.id, source_ids: draft.discovered_from, discovered_at: discoveredAt };
  if (existing) {
    if (existing.status === 'pending' && existing.priority === 'normal' && draft.priority === 'high') {
      existing.priority = 'high';
      existing.priority_reason = draft.reason;
    }
    if (adaptive) {
      if (dimension !== undefined && existing.dimension === undefined) existing.dimension = dimension;
      if (discovery && parent.id !== existing.id) {
        existing.discoveries ??= existing.parent_lead_id ? [{
          parent_lead_id: existing.parent_lead_id, source_ids: [...existing.discovered_from], discovered_at: existing.discovered_at,
        }] : [];
        const hasNewPath = !existing.discoveries.some(({ parent_lead_id, source_ids }) =>
          parent_lead_id === parent.id && discovery.source_ids.every((id) => source_ids.includes(id)));
        if (hasNewPath) existing.discoveries.push(discovery);
        existing.discovered_from = [...new Set([...existing.discovered_from, ...discovery.source_ids])];
      }
    }
    return;
  }
  const lead = {
    ...draft, id: `L${state.leads.length + 1}`, parent_lead_id: parent?.id ?? null,
    discovered_from: draft.discovered_from ?? [], depth: parent ? parent.depth + 1 : 0,
    status: 'pending', discovered_at: discoveredAt,
  };
  if (adaptive) {
    if (dimension !== undefined) lead.dimension = dimension;
    if (discovery) lead.discoveries = [discovery];
  }
  state.leads.push(lead);
}

function beginRun(state, value) {
  const input = object(value, 'research run');
  const id = text(input.id, 'run.id');
  if (state.runs.some((run) => run.id === id)) throw new Error(`Duplicate run id ${id}`);
  if (input.parent_run_id !== (state.runs.at(-1)?.id ?? null)) throw new Error('Invalid parent_run_id');
  const startedAt = timestamp(input.started_at, 'run.started_at');
  const limits = object(input.limits ?? {}, 'limits');
  if (input.policy_version !== undefined && input.policy_version !== 2) throw new Error('Unsupported research policy version');
  const adaptive = input.policy_version === 2;
  const budget = adaptive ? input.budget ?? 'standard' : 'standard';
  if (!Object.hasOwn(PROFILES, budget)) throw new Error('budget must be quick, standard, deep, or omni');
  const defaults = PROFILES[budget];
  const dimensions = adaptive ? [...new Set(strings(input.dimensions ?? [], 'dimensions'))] : undefined;
  const discovery = input.discovery === true;
  if (discovery && (!adaptive || state.runs.length)) throw new Error('Discovery requires a fresh adaptive investigation');
  const roots = list(input.roots, 'roots').map((entry, index) => leadDraft(entry, `roots[${index}]`, dimensions, discovery));
  const reopened = [...new Set(strings(input.reopen_lead_ids ?? [], 'reopen_lead_ids'))];
  for (const leadId of reopened) {
    const lead = state.leads.find((entry) => entry.id === leadId);
    if (lead?.status !== 'blocked') throw new Error(`Only a blocked lead can be reopened: ${leadId}`);
    lead.status = 'pending';
  }
  state.run = {
    id, parent_run_id: input.parent_run_id, started_at: startedAt, scope: text(input.scope, 'scope'),
    roots, reopen_lead_ids: reopened,
    limits: {
      max_rounds: integer(limits.max_rounds ?? defaults.max_rounds, 'max_rounds', 1),
      max_searches: integer(limits.max_searches ?? defaults.max_searches, 'max_searches'),
      max_depth: integer(limits.max_depth ?? defaults.max_depth, 'max_depth'),
      low_gain_rounds: integer(limits.low_gain_rounds ?? 3, 'low_gain_rounds', 1),
    },
    rounds: [],
  };
  if (adaptive) Object.assign(state.run, { policy_version: 2, budget, dimensions });
  if (input.parallelism !== undefined) {
    if (!adaptive) throw new Error('Parallelism requires the adaptive research policy');
    const parallelism = integer(input.parallelism, 'parallelism', 1);
    if (parallelism > MAX_PARALLEL_LEADS) throw new Error('parallelism exceeds ' + MAX_PARALLEL_LEADS);
    state.run.parallelism = parallelism;
  }
  for (const root of roots) addLead(state, root, null, startedAt);
  if (discovery) {
    state.run.discovery = true;
    validateDiscovery(state.run, state.leads);
  }
  if (!state.leads.some((lead) => lead.status === 'pending')) throw new Error('Supply a new or reopened lead for this run');
  state.inheritedIds = new Set(state.sources.map(({ id }) => id));
  state.queries = new Set();
  state.attempts = new Map();
  state.reused = new Set();
  state.inspected = new Set();
  state.attemptedDimensions = new Set();
  state.lastRounds ??= new Map();
  state.usage = { rounds: 0, searches: 0, new_findings: 0, low_gain_streak: 0 };
  if (adaptive) state.usage.gain = emptyGain();
  return state;
}

export function startRun(plan, previous) {
  const roots = [...list(plan.leads ?? [], 'leads')];
  if (previous && !previous.exploration) {
    for (const question of previous.gaps) roots.push({ question, priority: 'high', reason: 'Open gap from the previous bundle.' });
  }
  const run = {
    id: randomUUID(), parent_run_id: previous?.exploration?.runs.at(-1).id ?? null,
    started_at: new Date().toISOString(), scope: plan.scope ?? previous?.scope, roots,
    limits: plan.limits, reopen_lead_ids: plan.reopen_lead_ids, policy_version: 2,
    budget: plan.budget, dimensions: plan.dimensions ?? previous?.exploration?.runs.at(-1).dimensions,
    parallelism: plan.parallelism,
  };
  const question = previous?.question ?? text(plan.question, 'question');
  if (plan.discovery !== undefined && typeof plan.discovery !== 'boolean') throw new Error('discovery must be boolean');
  const fresh = !previous || plan.reuse !== undefined;
  if (plan.discovery && !fresh) throw new Error('Use discovery on a fresh investigation');
  if (plan.discovery ?? (fresh && (plan.dimensions?.length || plan.probes))) {
    run.discovery = true;
    run.dimensions = [...new Set(strings(run.dimensions ?? [], 'dimensions'))];
    if (!run.dimensions.length && !roots.length) throw new Error('Discovery requires an initial lead or dimension');
    prepareDiscovery(plan, question, run.dimensions, roots);
  }
  return { question, state: beginRun(baseState(previous), run) };
}

function usage(state) {
  return { ...state.usage, inspected_sources: state.inspected.size, reused_sources: state.reused.size };
}

function leadStatusCounts({ leads }) {
  const counts = { pending: 0, resolved: 0, blocked: 0, excluded: 0 };
  for (const { status } of leads) counts[status]++;
  return counts;
}

function dimensionProgress(state) {
  const dimensions = new Set(state.run.dimensions);
  if (state.run.discovery) for (const lead of state.leads) if (lead.dimension) dimensions.add(lead.dimension);
  return [...dimensions].map((dimension) => ({
    dimension,
    attempted: state.attemptedDimensions.has(dimension),
    lead_status_counts: leadStatusCounts({ leads: state.leads.filter((lead) => lead.dimension === dimension) }),
  }));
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
  if (state.run.discovery) {
    const queue = firstPassQueue(state, eligible);
    const first = queue[0];
    if (first) return {
      ...remaining, next_lead_id: first.id, selection: first.probe ?? 'coverage',
      max_searches: queryAllowance(state, remaining.remaining_searches, queue),
    };
  }
  const high = eligible.filter(({ priority }) => priority === 'high');
  const adaptive = state.run.policy_version === 2;
  const untried = adaptive ? eligible.filter(({ id }) => !state.attempts.has(id)) : [];
  // Preserve viable unseen leads before stopping, and give them a reserved slot even during high-priority work.
  if (!high.length && !untried.length && state.usage.low_gain_streak >= limits.low_gain_rounds) return { ...remaining, stop_kind: 'low_gain' };

  const explorationRound = untried.length && (state.usage.rounds + 1) % EXPLORATION_INTERVAL === 0;
  let candidates = high.length ? high : eligible;
  if (explorationRound) {
    const newDimensions = untried.filter(({ dimension }) => dimension && !state.attemptedDimensions.has(dimension));
    const pool = newDimensions.length ? newDimensions : untried;
    const normal = pool.filter(({ priority }) => priority === 'normal');
    candidates = normal.length ? normal : pool;
  }
  const nextLead = candidates.reduce((best, lead) => {
    return (state.attempts.get(lead.id) ?? 0) < (state.attempts.get(best.id) ?? 0) ? lead : best;
  });
  return { ...remaining, next_lead_id: nextLead.id, ...(explorationRound ? { selection: 'exploration' } : {}) };
}

export function parallelWork(state) {
  const decision = nextDecision(state);
  const first = state.leads.find(({ id }) => id === decision.next_lead_id);
  if (state.run.policy_version !== 2 || !first?.dimension || decision.remaining_searches < 2 ||
      state.run.limits.max_rounds - state.usage.rounds < 2) return { slots: [] };
  const queue = state.run.discovery ? firstPassQueue(state, state.leads.filter(({ status }) => status === 'pending')) : [];
  const count = Math.min(state.run.parallelism ?? 2, decision.remaining_searches, state.run.limits.max_rounds - state.usage.rounds);
  const selected = [first];
  const dimensions = new Set([first.dimension]);
  while (selected.length < count) {
    const alternatives = state.leads.filter(({ dimension }) => dimension && !dimensions.has(dimension));
    const other = nextDecision({ ...state, leads: alternatives });
    const next = alternatives.find(({ id }) => id === other.next_lead_id);
    if (!next || (queue.length && !queue.includes(next))) break;
    selected.push(next);
    dimensions.add(next.dimension);
  }
  if (selected.length < 2) return { slots: [] };
  const available = queryAllowance(state, decision.remaining_searches, queue, selected.length);
  const reserved = Math.floor(available / selected.length);
  const extra = available % selected.length;
  return {
    slots: selected.map((lead, index) => ({
      number: state.usage.rounds + index + 1, lead_id: lead.id, lead,
      max_searches: reserved + (index < extra ? 1 : 0),
    })),
  };
}

export function applyBatch(state, drafts) {
  const records = list(drafts, 'parallel rounds');
  const { slots } = parallelWork(state);
  if (slots.length < 2 || records.length !== slots.length) throw new Error('A parallel batch requires all reserved branches');
  const rounds = records.map((draft, index) => applyRound(state, draft, slots[index], index === 0 ? slots.length : undefined));
  validateTeam(rounds);
  return rounds;
}

function replayRounds(state, rounds, { verify = false } = {}) {
  for (let index = 0; index < rounds.length;) {
    const size = rounds[index].batch_size ?? 1;
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_PARALLEL_LEADS || index + size > rounds.length) {
      throw new Error('Invalid parallel batch history');
    }
    const entries = rounds.slice(index, index + size);
    const restored = size === 1 ? [applyRound(state, entries[0])] : applyBatch(state, entries);
    if (verify && state.run.policy_version === 2 && !isDeepStrictEqual(restored, entries)) {
      throw new Error(`Checkpoint round ${restored[0].number} does not match its exploration history`);
    }
    index += size;
  }
}

export function frontierStatus(state, question, { full = false, lastRound } = {}) {
  const adaptive = state.run.policy_version === 2;
  const status = {
    question, scope: state.run.scope, run_id: state.run.id, next_round: state.usage.rounds + 1,
    decision: nextDecision(state), usage: usage(state),
    ...(adaptive
      ? { lead_status_counts: leadStatusCounts(state), dimensions: dimensionProgress(state), next_finding_id: findingId(state.findings.length) }
      : { coverage: leadStatusCounts(state) }),
  };
  const withId = (finding, index) => {
    const id = findingId(index);
    return { ...finding, ...state.assessments.get(id), id };
  };
  const lead = state.leads.find(({ id }) => id === status.decision.next_lead_id);
  if (state.run.discovery && lead?.probe) status.discovery = discoveryContext(state, lead);
  if (adaptive && !full) {
    const lastAttempt = state.lastRounds.get(lead?.id);
    const relevantIds = new Set([...(lead?.discovered_from ?? []), ...(lastAttempt?.visited_source_ids ?? [])]);
    const related = state.findings.map(withId).filter(({ source_ids }) => source_ids.some((id) => relevantIds.has(id))).slice(-12);
    return {
      ...status, limits: state.run.limits, budget: state.run.budget, current_lead: lead ?? null,
      last_attempt: lastAttempt ?? null, related_findings: related,
      related_sources: state.sources.filter(({ id }) => relevantIds.has(id)),
      changes: lastRound ? {
        number: lastRound.number, lead_id: lastRound.lead_id, outcome: lastRound.outcome, gain: lastRound.gain,
        sources: lastRound.sources, findings: lastRound.findings.filter(({ id }) => id), leads: lastRound.leads,
      } : null,
    };
  }
  return {
    ...status, limits: state.run.limits, leads: state.leads, sources: state.sources,
    findings: adaptive ? state.findings.map(withId) : state.findings,
    prior_searches: [...new Set(state.runs.flatMap(({ rounds }) => rounds.flatMap(({ queries }) => queries)))],
    round_history: state.run.rounds.map(({ number, lead_id, queries, visited_source_ids, attempted_urls, outcome, reason, new_findings, route_attempts, probe, team }) =>
      ({ number, lead_id, queries, visited_source_ids, attempted_urls, outcome, reason, new_findings,
        ...(team ? { team } : {}),
        ...(probe ? { probe } : {}),
        ...(route_attempts ? { route_attempts } : {}) })),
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

function attemptSummary({ number, lead_id, queries, visited_source_ids, attempted_urls, outcome, reason }) {
  return { number, lead_id, queries, visited_source_ids, attempted_urls, outcome, reason };
}

export function applyRound(state, value, slot, batchSize) {
  const input = object(value, 'round');
  if (input.number !== state.usage.rounds + 1) throw new Error(`Stale round; next round is ${state.usage.rounds + 1}`);
  const decision = slot
    ? { next_lead_id: slot.lead_id, remaining_searches: slot.max_searches }
    : nextDecision(state);
  if (decision.stop_kind) throw new Error(`The frontier stopped: ${decision.stop_kind}`);
  if (input.lead_id !== decision.next_lead_id) throw new Error(`The next lead is ${decision.next_lead_id}`);
  const lead = state.leads.find(({ id }) => id === input.lead_id);
  const recordedAt = timestamp(input.recorded_at, 'round.recorded_at');
  const queries = strings(input.queries, 'round.queries');
  if (queries.length > decision.remaining_searches) throw new Error('Round exceeds the remaining search budget');
  if (decision.max_searches !== undefined && queries.length > decision.max_searches) {
    throw new Error(`Round exceeds reserved search budget of ${decision.max_searches}`);
  }
  const queryKeys = new Set(state.queries);
  if (input.team && (!slot || !state.run.discovery || input.team.dimension !== lead.dimension)) {
    throw new Error('Team records require a matching discovery batch');
  }
  for (const query of queries) {
    const normalized = key(query);
    if (queryKeys.has(normalized) && !input.team) throw new Error(`Search query is already recorded in this run: ${query}`);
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
  const adaptive = state.run.policy_version === 2;
  const routes = input.route_attempts === undefined ? [] : readRouteAttempts(input.route_attempts);
  if (routes.length && !adaptive) throw new Error('Source routes require an adaptive research run');
  const assessed = adaptive ? assessFindings(state, input.findings, visited, [...state.sources, ...sources], urlKey) : null;
  const { findings, newFindings } = assessed
    ? { findings: assessed.findings, newFindings: assessed.gain.claim_novelty }
    : roundFindings(state, input.findings, visited);
  const children = list(input.leads, 'round.leads').map((entry, index) => {
    const child = leadDraft(entry, `round.leads[${index}]`, state.run.discovery ? undefined : state.run.dimensions);
    if (state.run.discovery && entry.dimension !== undefined) child.dimension = text(entry.dimension, 'child dimension');
    const from = [...new Set(strings(entry.discovered_from, 'discovered_from'))];
    if (!from.length || from.some((id) => !visited.has(id))) throw new Error('A child lead must cite an inspected source from this round');
    return { ...child, discovered_from: from };
  });
  const { outcome } = input;
  const reason = text(input.reason, 'round.reason');
  if (!OUTCOMES.has(outcome)) throw new Error('round.outcome must be pending, resolved, blocked, or excluded');
  if (!adaptive && outcome === 'resolved' && !findings.length &&
      !state.findings.some(({ source_ids }) => source_ids.some((id) => visited.has(id)))) {
    throw new Error('A resolved lead requires a finding backed by a source visited in this round');
  }
  if (outcome !== 'excluded' && !queries.length && !visited.size && !attemptedUrls.length && !routes.length) {
    throw new Error('A research round must record a search or an attempted source');
  }
  const round = {
    number: input.number, lead_id: lead.id, recorded_at: recordedAt, queries,
    visited_source_ids: [...visited], attempted_urls: attemptedUrls, sources, findings,
    leads: children, outcome, reason, new_findings: newFindings,
  };
  if (batchSize !== undefined) round.batch_size = batchSize;
  if (input.team) round.team = input.team;
  if (routes.length) round.route_attempts = routes;
  if (state.run.discovery && lead.probe && outcome !== 'excluded') {
    round.probe = readProbe(input.probe, state, lead);
    if (!queries.length && !attemptedUrls.length && !routes.length && !sources.length) {
      throw new Error('A probe requires a new search, source or route attempt');
    }
  } else if (input.probe !== undefined) throw new Error('Unexpected probe for this round');
  if (assessed) {
    const resolution = assessResolution(input.resolution, outcome, assessed.known, visited);
    round.findings = assessed.entries;
    if (resolution) round.resolution = resolution;
    if (resolution && lead.priority === 'high') assessed.gain.lead_resolution++;
    round.gain = assessed.gain;
  }
  for (const metric of ['elapsed_ms', 'tokens']) {
    if (input[metric] !== undefined) round[metric] = integer(input[metric], `round.${metric}`);
  }

  state.run.rounds.push(round);
  state.sources.push(...sources);
  state.findings.push(...findings);
  if (assessed) state.assessments = assessed.assessments;
  lead.status = outcome;
  for (const child of children) addLead(state, child, lead, recordedAt);
  state.queries = queryKeys;
  state.attempts.set(lead.id, (state.attempts.get(lead.id) ?? 0) + 1);
  if (lead.dimension && (queries.length || visited.size || attemptedUrls.length || routes.length)) state.attemptedDimensions.add(lead.dimension);
  state.lastRounds.set(lead.id, attemptSummary(round));
  for (const id of visited) {
    state.inspected.add(id);
    if (state.inheritedIds.has(id)) state.reused.add(id);
  }
  state.usage.rounds++;
  state.usage.searches += queries.length;
  state.usage.new_findings += newFindings;
  const gain = assessed ? Object.values(assessed.gain).some(Boolean) : newFindings;
  if (assessed) {
    for (const [metric, amount] of Object.entries(assessed.gain)) state.usage.gain[metric] += amount;
  }
  state.usage.low_gain_streak = gain ? 0 : state.usage.low_gain_streak + 1;
  return round;
}

export function restoreRun(previous, run, rounds) {
  const state = beginRun(baseState(previous), run);
  replayRounds(state, rounds, { verify: true });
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
  const adaptive = state.run.policy_version === 2;
  const defaultReason = adaptive && decision.stop_kind === 'low_gain'
    ? 'Recent rounds recorded no information gain and no eligible high-priority or untried lead remains.'
    : STOP_REASONS[decision.stop_kind];
  const stopReason = close.stop_reason ?? close.user_limit ?? close.search_limit ?? defaultReason;
  const progress = adaptive
    ? { lead_status_counts: leadStatusCounts(state), dimension_progress: dimensionProgress(state) }
    : { coverage: leadStatusCounts(state) };
  state.runs.push({ ...state.run, close, decision, usage: usage(state), ...progress });
  const gaps = state.leads.filter(({ status }) => ['pending', 'blocked'].includes(status)).map(({ question }) => question);
  return { gaps, stop_reason: stopReason };
}

export function explorationData(state) {
  return {
    base_source_count: state.base_source_count, base_finding_count: state.base_finding_count,
    runs: state.runs, leads: state.leads,
  };
}

export function snapshotState(state) {
  // The checkpoint entries remain the source of truth for history.
  const { run, runs, ...snapshot } = state;
  for (const [key, value] of Object.entries(snapshot)) {
    if (value instanceof Map || value instanceof Set) snapshot[key] = [...value];
  }
  return { ...snapshot, run: { ...run, rounds: [] } };
}

export function loadSnapshot(snapshot) {
  const state = { ...snapshot };
  for (const key of ['assessments', 'attempts', 'lastRounds']) state[key] = new Map(snapshot[key]);
  for (const key of ['attemptedDimensions', 'inheritedIds', 'inspected', 'queries', 'reused']) state[key] = new Set(snapshot[key]);
  return state;
}

export function readExploration(bundle, value, { adaptive = false, extended = false, expanded = false, discovery = false } = {}) {
  const input = object(value, 'exploration');
  const sourceCount = integer(input.base_source_count, 'exploration.base_source_count');
  const findingCount = integer(input.base_finding_count, 'exploration.base_finding_count');
  const runs = list(input.runs, 'exploration.runs');
  if (!runs.length || sourceCount > bundle.sources.length || findingCount > bundle.findings.length) {
    throw new Error('Invalid exploration baseline or run history');
  }
  if (adaptive && runs.at(-1)?.policy_version !== 2) throw new Error('Schema 3 requires an adaptive research run');
  const state = baseState({ sources: bundle.sources.slice(0, sourceCount), findings: bundle.findings.slice(0, findingCount) });
  let result;
  for (const entry of runs) {
    const run = object(entry, 'research run');
    if (run.discovery && !discovery) throw new Error('First-pass discovery requires schema 6');
    if (!adaptive && run.policy_version !== undefined) throw new Error('Schema 2 requires the original research policy');
    if (state.run?.policy_version === 2 && run.policy_version !== 2) throw new Error('Cannot return to the original research policy');
    beginRun(state, run);
    const rounds = list(run.rounds, 'run.rounds');
    if (!expanded && (run.parallelism !== undefined || rounds.some((round) =>
      round.batch_size > 2 || round.route_attempts?.some(({ route }) => requiresExpandedRoute(route))))) {
      throw new Error('Expanded parallelism and discovery routes require schema 5');
    }
    if (!extended && rounds.some((round) => round.batch_size || round.route_attempts)) {
      throw new Error('Parallel batches and source routes require schema 4');
    }
    replayRounds(state, rounds);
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
