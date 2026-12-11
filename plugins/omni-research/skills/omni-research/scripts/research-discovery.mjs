import { date, list, object, text, urlKey, webUrl } from './research-data.mjs';

const ORIGINAL_ROUTES = new Set(['web', 'publisher', 'citation', 'crossref', 'wayback']);
const ADDED_ROUTES = new Set(['openalex', 'semantic-scholar', 'exa', 'tavily', 'firecrawl']);
const ROUTES = new Set([...ORIGINAL_ROUTES, ...ADDED_ROUTES, 'community']);
const STATUSES = new Set(['found', 'no_results', 'unavailable', 'blocked']);
const DOI = /^10\.\d{4,9}\/[^\s]+$/i;
const MAX_CANDIDATES = 8;
const CHANNEL_DOMAINS = {
  github: ['github.com'], x: ['x.com', 'twitter.com'], reddit: ['reddit.com'], hackernews: ['news.ycombinator.com'],
  youtube: ['youtube.com', 'youtu.be'], chinese: ['zhihu.com', 'csdn.net', 'juejin.cn', 'v2ex.com', 'bilibili.com'],
  papers: ['doi.org', 'arxiv.org', 'semanticscholar.org'], docs: [], blogs: [],
};

export const requiresExpandedRoute = (route) => !ORIGINAL_ROUTES.has(route);

export function channelPlan(question, channels = []) {
  const topic = text(question, 'search topic');
  const names = [...new Set(channels.length ? channels : Object.keys(CHANNEL_DOMAINS))];
  return {
    queries: names.map((channel) => {
      if (!Object.hasOwn(CHANNEL_DOMAINS, channel)) throw new Error('Unknown search channel ' + channel);
      const domains = CHANNEL_DOMAINS[channel];
      const filter = domains.length > 1 ? '(' + domains.map((domain) => 'site:' + domain).join(' OR ') + ')'
        : domains.length ? 'site:' + domains[0] : channel === 'docs' ? 'official documentation' : 'engineering blog';
      return { channel, query: topic + ' ' + filter };
    }),
  };
}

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

function linkedCandidate(value, title, content) {
  let url;
  try { url = webUrl(value, 'provider result URL').href; } catch { return null; }
  return {
    url, ...(typeof title === 'string' && title.trim() ? { title: title.trim() } : {}),
    ...(typeof content === 'string' && content.trim() ? { content: content.trim().slice(0, 80_000) } : {}),
  };
}

function scholarCandidate(item, route) {
  if (!item) return null;
  const url = route === 'openalex'
    ? item.best_oa_location?.landing_page_url ?? item.doi ?? item.id
    : item.openAccessPdf?.url ?? item.url;
  const candidate = linkedCandidate(url, item.display_name ?? item.title);
  if (!candidate) return null;
  const paper_id = route === 'openalex' ? item.id?.replace(/^https?:\/\/openalex\.org\//i, '') : item.paperId;
  return { ...candidate, ...(paper_id ? { paper_id } : {}) };
}

function paperRequest(route, input, direction, env) {
  if (![undefined, 'citing', 'references'].includes(direction)) throw new Error('Use citing or references for citation discovery');
  const common = { limit: String(MAX_CANDIDATES) };
  if (route === 'semantic-scholar') {
    const doi = input.replace(/^https?:\/\/doi\.org\/|^doi:/i, '');
    const paper = DOI.test(doi) ? 'DOI:' + doi : input.replace(/^https?:\/\/www\.semanticscholar\.org\/paper\//, '');
    const path = direction ? encodeURIComponent(paper) + '/' + (direction === 'citing' ? 'citations' : 'references') : 'search';
    const url = new URL('https://api.semanticscholar.org/graph/v1/paper/' + path);
    url.search = new URLSearchParams({ ...common, fields: 'title,url,openAccessPdf', ...(!direction ? { query: input } : {}) });
    const key = env.SEMANTIC_SCHOLAR_API_KEY;
    return {
      url, headers: key ? { 'x-api-key': key } : {},
      extract: (data) => list(data.data, 'Semantic Scholar papers').map((entry) => {
        const work = direction === 'citing' ? entry.citingPaper : direction === 'references' ? entry.citedPaper : entry;
        return scholarCandidate(work, route);
      }),
    };
  }
  const work = input.replace(/^https?:\/\/openalex\.org\//i, '').toUpperCase();
  if (direction && !/^W[1-9]\d*$/.test(work)) throw new Error('Provide an OpenAlex work ID for citation discovery');
  const url = new URL('https://api.openalex.org/works' + (direction === 'references' ? '/' + work : ''));
  if (env.OPENALEX_API_KEY) url.searchParams.set('api_key', env.OPENALEX_API_KEY);
  if (direction !== 'references') {
    url.searchParams.set('per_page', String(MAX_CANDIDATES));
    if (direction === 'citing') url.searchParams.set('filter', 'cites:' + work);
    else url.searchParams.set('search', input);
  }
  return {
    url,
    extract: (data) => direction === 'references'
      ? list(data.referenced_works, 'OpenAlex references').map((id) => scholarCandidate({ id }, route))
      : list(data.results, 'OpenAlex works').map((item) => scholarCandidate(item, route)),
  };
}

function webRequest(route, input, env) {
  const settings = {
    exa: {
      endpoint: 'https://api.exa.ai/search', key: 'EXA_API_KEY',
      headers: (key) => ({ 'x-api-key': key }), payload: { query: input, numResults: MAX_CANDIDATES },
      extract: (data) => list(data.results, 'Exa results').map((item) => linkedCandidate(item.url, item.title)),
    },
    tavily: {
      endpoint: 'https://api.tavily.com/search', key: 'TAVILY_API_KEY',
      headers: (key) => ({ Authorization: 'Bearer ' + key }), payload: { query: input, max_results: MAX_CANDIDATES },
      extract: (data) => list(data.results, 'Tavily results').map((item) => linkedCandidate(item.url, item.title)),
    },
    firecrawl: {
      endpoint: 'https://api.firecrawl.dev/v2/scrape', key: 'FIRECRAWL_API_KEY',
      headers: (key) => ({ Authorization: 'Bearer ' + key }), payload: { url: input, formats: ['markdown'], onlyMainContent: true },
      extract: (data) => {
        if (!data.success || !data.data?.markdown) return [];
        return [linkedCandidate(data.data.metadata?.sourceURL ?? input, data.data.metadata?.title, data.data.markdown)];
      },
    },
  };
  const selected = settings[route];
  if (!env[selected.key]) return { missingKey: selected.key };
  if (route === 'firecrawl') selected.payload.url = webUrl(input, 'public page URL').href;
  return {
    url: new URL(selected.endpoint), method: 'POST', body: JSON.stringify(selected.payload),
    headers: { ...selected.headers(env[selected.key]), 'Content-Type': 'application/json' },
    extract: selected.extract,
  };
}

export async function discover(provider, value, on, fetcher = fetch, env = process.env) {
  const input = text(value, 'discovery target');
  let url;
  let target = input;
  let extract;
  let options;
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
  } else if (ADDED_ROUTES.has(provider)) {
    const request = provider === 'openalex' || provider === 'semantic-scholar'
      ? paperRequest(provider, input, on, env) : webRequest(provider, input, env);
    if (request.missingKey) return { route: provider, target, status: 'unavailable', reason: 'Configure ' + request.missingKey, candidates: [] };
    ({ url, extract } = request);
    options = { method: request.method, body: request.body, headers: request.headers };
  } else {
    throw new Error('Unknown source provider ' + provider);
  }
  const result = { route: provider, target };
  try {
    const response = await fetcher(url, { ...options, signal: AbortSignal.timeout(15000), redirect: 'error',
      headers: { Accept: 'application/json', ...options?.headers } });
    if (response.status === 404) return { ...result, status: 'no_results', candidates: [] };
    if (!response.ok) return { ...result, status: 'unavailable', reason: 'HTTP ' + response.status, candidates: [] };
    const candidates = extract(await response.json()).filter(Boolean).slice(0, MAX_CANDIDATES);
    return { ...result, status: candidates.length ? 'found' : 'no_results', candidates };
  } catch (error) {
    return { ...result, status: 'unavailable', reason: error.message, candidates: [] };
  }
}
