import { date, list, object, text, webUrl } from './research-data.mjs';

const ENTITY_KINDS = new Set(['person', 'organization', 'technology', 'place', 'other']);
const RELATIONS = new Set(['belongs_to', 'developed', 'uses', 'succeeded', 'precedes', 'causal_hypothesis', 'related_to']);

function citations(value, sources, inspected) {
  const ids = [...new Set(list(value, 'entity source IDs'))];
  if (!ids.length || ids.some((id) => !sources.has(id))) throw new Error('Entities and relations require known source IDs');
  if (inspected && !ids.some((id) => inspected.has(id))) throw new Error('An entity or relationship requires a source inspected in this run');
  return ids;
}

export function readEntities(value, bundle, { inspected, prior, previous } = {}) {
  const sources = new Set(bundle.sources.map(({ id }) => id));
  const inherited = new Map((prior?.entities ?? previous?.entities ?? []).map((entry) => [entry.id, entry]));
  const entities = new Map((previous?.entities ?? []).map((entry) => [entry.id, entry]));
  for (const item of list(value.entities ?? [], 'evidence.entities')) {
    const entry = object(item, 'entity');
    const id = text(entry.id, 'entity ID');
    const name = text(entry.name, 'entity name');
    if (!/^E[1-9]\d*$/.test(id) || !ENTITY_KINDS.has(entry.kind)) throw new Error('Invalid entity ID or kind');
    const last = entities.get(id) ?? inherited.get(id);
    const canonical_url = entry.canonical_url === undefined ? last?.canonical_url : webUrl(entry.canonical_url, 'entity URL').href;
    if (last && (last.name !== name || last.kind !== entry.kind || (last.canonical_url && last.canonical_url !== canonical_url))) {
      throw new Error('Entity identity has changed for ' + id);
    }
    const finding_ids = [...new Set(list(entry.finding_ids ?? [], 'entity finding IDs'))];
    if (finding_ids.some((value) => typeof value !== 'string' || !/^F[1-9]\d*$/.test(value) || Number(value.slice(1)) > bundle.findings.length)) {
      throw new Error('An entity must reference only known finding IDs');
    }
    const source_ids = citations(entry.source_ids, sources, inspected);
    entities.set(id, {
      id, kind: entry.kind, name, ...(canonical_url ? { canonical_url } : {}),
      source_ids: [...new Set([...(previous ? last?.source_ids ?? [] : []), ...source_ids])],
      finding_ids: [...new Set([...(previous ? last?.finding_ids ?? [] : []), ...finding_ids])],
    });
  }
  const relations = [...(previous?.entity_relations ?? [])];
  for (const item of list(value.entity_relations ?? [], 'evidence.entity_relations')) {
    const entry = object(item, 'entity relationship');
    const { from_entity_id, to_entity_id, relation } = entry;
    const known = (id) => entities.has(id) || inherited.has(id);
    if (from_entity_id === to_entity_id || !known(from_entity_id) || !known(to_entity_id) || !RELATIONS.has(relation)) {
      throw new Error('Invalid entity relationship');
    }
    const effective_on = entry.effective_on === undefined ? undefined : date(entry.effective_on, 'relationship effective date', true);
    relations.push({
      from_entity_id, to_entity_id, relation, source_ids: citations(entry.source_ids, sources, inspected),
      reason: text(entry.reason, 'relationship reason'), observed_on: date(entry.observed_on, 'relationship observation date'),
      ...(effective_on ? { effective_on } : {}),
    });
  }
  const result = {};
  if (entities.size) result.entities = [...entities.values()];
  if (relations.length) result.entity_relations = [...new Map(relations.map((item) => [JSON.stringify(item), item])).values()];
  return result;
}
