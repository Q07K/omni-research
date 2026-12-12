import { list, object, text, urlKey } from './research-data.mjs';
import { findingId, wordingKey } from './research-findings.mjs';

const PROBES = ['counterevidence', 'missing_record'];

// Store generated questions in the plan so replay never depends on prompt wording.
export function prepareDiscovery(plan, question, dimensions, roots) {
  const covered = new Set(roots.map((lead) => lead.dimension));
  const korean = /[가-힣]/u.test(question);
  for (const dimension of dimensions) {
    if (!covered.has(dimension)) roots.push({
      question: `[${dimension}] ${question}`, priority: 'normal', dimension,
      reason: korean ? '계획에만 있던 조사 영역의 원자료를 확인합니다.' : 'Find primary records for this uncovered part of the plan.',
    });
  }
  const prompts = plan.probes === undefined ? {} : object(plan.probes, 'probes');
  const fallback = korean ? [
    '어떤 반례나 적용 조건이 잠정 결론을 바꿀 수 있는가?',
    '다른 기관이나 인접 분야에서 어떤 원자료를 남겼을 것이며 무엇을 놓쳤는가?',
  ] : [
    'Which counterexample or boundary condition could change the provisional answer?',
    'What record would another institution or adjacent field have produced that we may have missed?',
  ];
  PROBES.forEach((probe, index) => roots.push({
    question: text(prompts[probe] ?? fallback[index], 'probes.' + probe), priority: 'high', probe,
    reason: korean ? '앞서 수집한 근거를 바탕으로 조사 방향을 다시 정합니다.' : 'Reassess the search direction using the evidence collected so far.',
  }));
}

export function validateDiscovery(run, leads) {
  for (const dimension of run.dimensions) {
    if (!leads.some((lead) => lead.dimension === dimension)) {
      throw new Error('Give each dimension a distinct question: ' + dimension);
    }
  }
  if (!leads.some((lead) => !lead.probe) || leads.filter((lead) => lead.probe).length !== PROBES.length ||
      !PROBES.every((probe) => leads.some((lead) => lead.probe === probe && !lead.dimension))) {
    throw new Error('Discovery requires distinct counterevidence and missing_record questions');
  }
}

// Visit each planned perspective once, then reassess before spending the rest on retries.
export function firstPassQueue(state, eligible) {
  const untried = eligible.filter(({ id }) => !state.attempts.has(id));
  const roots = untried.filter((lead) => !lead.probe && !lead.parent_lead_id &&
    (!lead.dimension || !state.attemptedDimensions.has(lead.dimension)));
  roots.sort((a, b) => Number(b.priority === 'high') - Number(a.priority === 'high'));
  const unique = new Map();
  for (const lead of roots) {
    const group = lead.dimension ?? lead;
    if (!unique.has(group)) unique.set(group, lead);
  }
  return [...unique.values(), ...untried.filter((lead) => lead.probe)];
}

export function queryAllowance(state, remaining, queue, slots = 1) {
  const later = Math.min(queue.length, state.run.limits.max_rounds - state.usage.rounds) - slots;
  return Math.min(remaining, Math.max(slots, remaining - Math.max(0, later)));
}

// An origin URL is a declared relationship. A different hostname alone proves nothing.
export function discoveryContext(state, lead) {
  const sources = new Map(state.sources.map((source) => [source.id, source]));
  const claims = new Map();
  for (const [index, finding] of state.findings.entries()) {
    const id = findingId(index);
    const assessment = state.assessments.get(id);
    const root = assessment?.claim_root_id ?? id;
    if (!claims.has(root)) claims.set(root, {
      id: root, text: finding.text, sources: new Set(), origins: new Set(), primary: false, challenged: false,
    });
    const claim = claims.get(root);
    for (const sourceId of finding.source_ids) {
      const source = sources.get(sourceId);
      claim.sources.add(sourceId);
      if (source.kind === 'primary') claim.primary = true;
      if (source.origin_url || source.kind === 'primary') claim.origins.add(urlKey(source.origin_url ?? source.url));
    }
    if (assessment?.relation === 'contradicts') {
      for (const target of assessment.related_finding_ids) {
        const related = claims.get(state.assessments.get(target)?.claim_root_id ?? target);
        if (related) related.challenged = true;
      }
    }
  }
  const targets = [...claims.values()].map((claim) => ({
    finding_id: claim.id, text: claim.text, source_ids: [...claim.sources],
    known_origins: claim.origins.size, primary: claim.primary, challenged: claim.challenged,
  }));
  targets.sort((a, b) => Number(a.challenged) - Number(b.challenged) ||
    a.known_origins - b.known_origins || Number(a.primary) - Number(b.primary));
  return {
    probe: lead.probe,
    instruction: lead.probe === 'counterevidence'
      ? 'Test the most consequential assumption against an independent record, failure case or competing explanation.'
      : 'Predict a missing record, identify its producer and search by record type or adjacent terminology. Follow the new trail.',
    candidates: targets.slice(0, 6), previous_queries: [...state.queries].slice(-12),
    previous_hosts: [...new Set(state.sources.map(({ url }) => new URL(url).hostname))].slice(-12),
  };
}

export function readProbe(value, state, lead) {
  const input = object(value, 'round.probe');
  const question = text(input.question, 'probe.question');
  if (state.leads.some((item) => item.id !== lead.id && wordingKey(item.question) === wordingKey(question))) {
    throw new Error('Give a concrete new probe question based on the evidence');
  }
  const ids = list(input.finding_ids, 'probe.finding_ids');
  if ((state.findings.length && !ids.length) || new Set(ids).size !== ids.length ||
      ids.some((id) => typeof id !== 'string' || !/^F[1-9]\d*$/.test(id) || Number(id.slice(1)) > state.findings.length)) {
    throw new Error('Probe must target prior finding IDs, or [] when none exist');
  }
  return {
    kind: lead.probe, question, finding_ids: ids,
    expected_record: text(input.expected_record, 'probe.expected_record'),
    impact: text(input.impact, 'probe.impact'),
  };
}
