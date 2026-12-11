import { evidence, list, object, text } from './research-data.mjs';

export const findingId = (index) => `F${index + 1}`;
export const wordingKey = (value) => value.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();

const GAIN_METRICS = {
  new: 'claim_novelty',
  corroborates: 'evidence_gain',
  contradicts: 'contradiction_gain',
  relates: 'relationship_gain',
  refines: 'uncertainty_reduction',
};

export function emptyGain() {
  return Object.fromEntries([...Object.values(GAIN_METRICS), 'lead_resolution'].map((metric) => [metric, 0]));
}

function references(input, field, known, minimum, maximum = minimum) {
  const ids = list(input, field);
  if (ids.length < minimum || ids.length > maximum || ids.length !== new Set(ids).size ||
      ids.some((id) => !known.has(id))) {
    throw new Error(`${field} must reference ${minimum === maximum ? minimum : `at least ${minimum}`} distinct known finding IDs`);
  }
  return [...ids];
}

export function assessFindings(state, value, visited, sources, urlKey) {
  const known = new Map(state.findings.map((finding, index) => [findingId(index), finding]));
  const assessments = new Map(state.assessments);
  const sourcesById = new Map(sources.map((entry) => [entry.id, entry]));
  const wordings = new Set(state.findings.map((finding) => wordingKey(finding.text)));
  const gain = emptyGain();
  const entries = [];
  const findings = [];
  const normalizeOrigin = (sourceId) => urlKey(sourcesById.get(sourceId).origin_url ?? sourcesById.get(sourceId).url);
  const claimRoot = (id) => assessments.get(id)?.claim_root_id ?? id;

  for (const [index, input] of list(value, 'round.findings').entries()) {
    const field = `round.findings[${index}]`;
    const finding = evidence(input, field, visited, false);
    const { relation } = input;
    if (relation !== 'duplicate' && !Object.hasOwn(GAIN_METRICS, relation)) throw new Error(`${field}.relation is invalid`);
    const minimum = relation === 'new' ? 0 : relation === 'relates' ? 2 : 1;
    const maximum = relation === 'new' || relation === 'corroborates' ? minimum : known.size;
    const ids = references(input.related_finding_ids ?? [], `${field}.related_finding_ids`, known,
      minimum, maximum);
    const entry = { ...finding, relation, related_finding_ids: ids };
    if (input.excerpts !== undefined) {
      entry.excerpts = list(input.excerpts, `${field}.excerpts`).map((value) => {
        const excerpt = object(value, 'excerpt');
        if (!finding.source_ids.includes(excerpt.source_id)) throw new Error('An excerpt must cite a source of its finding');
        return { source_id: excerpt.source_id, locator: text(excerpt.locator, 'excerpt.locator'), quote: text(excerpt.quote, 'excerpt.quote') };
      });
    }
    entries.push(entry);
    if (relation === 'duplicate') continue;

    const wording = wordingKey(finding.text);
    if (relation === 'new' && wordings.has(wording)) throw new Error('An existing statement requires a finding relation');
    if (relation === 'corroborates') {
      const root = claimRoot(ids[0]);
      const existingOrigins = new Set();
      for (const [id, knownFinding] of known) {
        if (claimRoot(id) !== root) continue;
        for (const sourceId of knownFinding.source_ids) existingOrigins.add(normalizeOrigin(sourceId));
      }
      // An explicit origin distinguishes an independent basis from another URL repeating the same record.
      if (!finding.source_ids.some((id) => sourcesById.get(id).origin_url && !existingOrigins.has(normalizeOrigin(id)))) {
        continue;
      }
      entry.claim_root_id = root;
    } else if (relation !== 'new') {
      const roots = ids.map(claimRoot).sort();
      if (relation === 'relates' && new Set(roots).size !== ids.length) {
        throw new Error('A relationship requires distinct claims');
      }
      const repeated = [...assessments.values()].some((previous) =>
        previous.relation === relation && wordingKey(previous.text) === wording &&
        JSON.stringify(previous.related_finding_ids.map(claimRoot).sort()) === JSON.stringify(roots));
      if (repeated) continue;
    }
    const id = findingId(known.size);
    entry.id = id;
    known.set(id, finding);
    wordings.add(wording);
    findings.push(finding);
    assessments.set(id, entry);
    gain[GAIN_METRICS[relation]]++;
  }
  return { entries, findings, assessments, known, gain };
}

export function assessResolution(input, outcome, known, visited) {
  if (outcome !== 'resolved') {
    if (input !== undefined) throw new Error('A resolution is only valid for a resolved lead');
    return undefined;
  }
  const resolution = object(input, 'round.resolution');
  if (resolution.assessment !== 'answered') throw new Error('round.resolution.assessment must be answered');
  const ids = references(resolution.finding_ids, 'resolution.finding_ids', known, 1, known.size);
  for (const id of ids) {
    if (!known.get(id).source_ids.some((sourceId) => visited.has(sourceId))) {
      throw new Error(`Resolution finding ${id} requires a source inspected in this round`);
    }
  }
  return { finding_ids: ids, assessment: 'answered', reason: text(resolution.reason, 'resolution.reason') };
}
