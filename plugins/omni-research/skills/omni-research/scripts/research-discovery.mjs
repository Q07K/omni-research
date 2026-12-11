import { date, list, object, text, urlKey, webUrl } from './research-data.mjs';

const ROUTES = new Set(['web', 'publisher', 'citation', 'crossref', 'wayback']);
const STATUSES = new Set(['found', 'no_results', 'unavailable', 'blocked']);
const DOI = /^10\.\d{4,9}\/[^\s]+$/i;
const MAX_CANDIDATES = 8;

export function readRouteAttempts(value) {
  return list(value, 'round.route_attempts').map((entry) => {
    const input = object(entry, 'source route');
    if (!ROUTES.has(input.route) || !STATUSES.has(input.status)) throw new Error('Invalid source route or status');
    return { route: input.route, target: text(input.target, 'route target'), status: input.status };
  });
}

function doiCandidate(value, title) {
  if (typeof value !== 'string' || !DOI.test(value)) return null;
  return {
    doi: value, url: 'https://doi.org/' + value.split('/').map(encodeURIComponent).join('/'),
    ...(typeof title === 'string' && title.trim() ? { title: title.trim() } : {}),
  };
}

function extractCrossref(data, identifier) {
  const message = object(data?.message, 'Crossref message');
  if (identifier) {
    const references = message.reference ?? [];
    return [...new Map(list(references, 'Crossref references').map((entry) => doiCandidate(entry.DOI, entry['article-title']))
      .filter(Boolean).map((entry) => [entry.doi.toLowerCase(), entry])).values()].slice(0, MAX_CANDIDATES);
  }
  return list(message.items, 'Crossref works').map((entry) => doiCandidate(entry.DOI, entry.title?.[0]))
    .filter(Boolean).slice(0, MAX_CANDIDATES);
}

function extractSnapshot(data, target) {
  const snapshots = object(data?.archived_snapshots, 'Wayback snapshots');
  const closest = snapshots.closest;
  if (!closest?.available || String(closest.status) !== '200') return [];
  const url = webUrl(closest.url, 'archive snapshot URL');
  const capture = /^(\d{4})(\d{2})(\d{2})\d{6}$/.exec(closest.timestamp);
  const prefix = '/web/' + closest.timestamp + '/';
  if (url.host !== 'web.archive.org' || !capture || !url.pathname.startsWith(prefix)) {
    throw new Error('Invalid Wayback snapshot');
  }
  const archived_url = webUrl(url.pathname.slice(prefix.length) + url.search + url.hash, 'captured page URL').href;
  url.protocol = 'https:';
  return [{
    url: url.href, requested_url: target, archived_url,
    captured_on: date(capture.slice(1).join('-'), 'snapshot date'),
  }];
}

export async function discover(provider, value, on, fetcher = fetch) {
  const input = text(value, 'discovery target');
  let url;
  let target = input;
  let extract;
  if (provider === 'crossref') {
    if (on !== undefined) throw new Error('The date argument is only valid with Wayback');
    const identifier = input.replace(/^https?:\/\/doi\.org\/|^doi:/i, '');
    if (DOI.test(identifier)) {
      url = new URL('https://api.crossref.org/works/' + encodeURIComponent(identifier));
      extract = (data) => extractCrossref(data, identifier);
    } else {
      url = new URL('https://api.crossref.org/works');
      url.searchParams.set('query.bibliographic', input);
      url.searchParams.set('rows', String(MAX_CANDIDATES));
      extract = (data) => extractCrossref(data);
    }
  } else if (provider === 'wayback') {
    target = urlKey(webUrl(input, 'archived URL'));
    url = new URL('https://archive.org/wayback/available');
    url.searchParams.set('url', target);
    if (on !== undefined) url.searchParams.set('timestamp', date(on, 'snapshot target date').replaceAll('-', ''));
    extract = (data) => extractSnapshot(data, target);
  } else {
    throw new Error('Source provider must be crossref or wayback');
  }
  const result = { route: provider, target };
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(10000), redirect: 'error', headers: { Accept: 'application/json' } });
    if (response.status === 404) return { ...result, status: 'no_results', candidates: [] };
    if (!response.ok) return { ...result, status: 'unavailable', reason: 'HTTP ' + response.status, candidates: [] };
    const candidates = extract(await response.json());
    return { ...result, status: candidates.length ? 'found' : 'no_results', candidates };
  } catch (error) {
    return { ...result, status: 'unavailable', reason: error.message, candidates: [] };
  }
}
