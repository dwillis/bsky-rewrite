// Pure helpers: pulling the story link + headline out of a Bluesky post and
// deciding whether the post's own words repeat that headline.

const SECTION_PREFIX = /^(opinion|analysis|review|perspective|exclusive|breaking|live updates?|watch|video)\s*[|:]\s*/i;
const SHARE_SUFFIX = /\s*\((gift article|gift link|published \d{4})\)\s*$/i;
const PIPE_SITE_SUFFIX = /\s+\|\s+[^|]{2,40}$/;
const DASH_SITE_SUFFIX =
  /\s+[-–—]\s+(the\s+)?(new york times|nyt|washington post|guardian|atlantic|propublica|ap news|associated press|npr|cnn|bbc news|bbc|reuters|politico|bloomberg|wall street journal|wsj|los angeles times|athletic)(\.com)?$/i;
const BOILERPLATE = [
  /explore this gift article from the new york times\.?/gi,
  /you can read it for free without a subscription\.?/gi,
  /here'?s a gift link\.?/gi,
];

export function cleanTitle(title) {
  let t = (title || '').replace(/\s+/g, ' ').trim().replace(SECTION_PREFIX, '');
  let prev;
  do {
    prev = t;
    t = t.replace(SHARE_SUFFIX, '').replace(DASH_SITE_SUFFIX, '').replace(PIPE_SITE_SUFFIX, '').trim();
  } while (t !== prev);
  return t.replace(SECTION_PREFIX, '').trim();
}

export function normalize(s) {
  return (s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’‘`]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The post's own words: no links, no share boilerplate.
export function ownWords(text) {
  let t = text || '';
  t = t.replace(/(https?:\/\/|www\.)\S+/gi, ' ');
  t = t.replace(/\b[\w-]+(\.[\w-]+)+\/\S*/g, ' '); // bare, truncated links: nytimes.com/2026/11/30/w...
  for (const re of BOILERPLATE) t = t.replace(re, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

// 'rewrite'  – describes the story in different words
// 'headline' – repeats (or nearly repeats) a known headline
// 'linkonly' – nothing but the link / share boilerplate
export function classify(text, headlines) {
  const own = normalize(ownWords(text));
  // Hashtags alone don't count as describing the story.
  if (!/\p{L}/u.test(normalize(ownWords(text).replace(/#[\p{L}\p{N}_]+/gu, ' ')))) return 'linkonly';
  const ownTokens = new Set(own.split(' '));
  for (const h of headlines) {
    const nh = normalize(cleanTitle(h));
    if (!nh) continue;
    if (own.includes(nh)) return 'headline';
    const hTokens = nh.split(' ');
    // A truncated headline, and nothing else.
    if (own.split(' ').length >= 3 && nh.startsWith(own)) return 'headline';
    // Near-verbatim: lightly edited headline.
    if (hTokens.length >= 4) {
      const hit = hTokens.filter((w) => ownTokens.has(w)).length;
      if (hit / hTokens.length >= 0.8) return 'headline';
    }
  }
  return 'rewrite';
}

export function bareHost(host) {
  return (host || '').toLowerCase().replace(/^(www|m|mobile|amp)\./, '');
}

// Stable identity for a story URL: host + path, ignoring query, hash, www.
export function storyKey(uri) {
  try {
    const u = new URL(uri);
    return bareHost(u.hostname) + u.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function hostMatches(uri, domain) {
  try {
    const h = bareHost(new URL(uri).hostname);
    return h === domain || h.endsWith('.' + domain);
  } catch {
    return false;
  }
}

// Find the link (and link-card title, if any) a post makes to `domain`.
export function postLink(post, domain) {
  const embed = post.embed || {};
  const card = embed.external || (embed.media && embed.media.external);
  if (card && card.uri && hostMatches(card.uri, domain)) {
    return { uri: card.uri, title: card.title || '', description: card.description || '' };
  }
  for (const facet of (post.record && post.record.facets) || []) {
    for (const f of facet.features || []) {
      if (f.uri && hostMatches(f.uri, domain)) return { uri: f.uri, title: '', description: '' };
    }
  }
  return null;
}

// Interpret what the user typed: a story URL or a bare site domain.
export function parseInput(raw) {
  let s = (raw || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (!u.hostname.includes('.')) return null;
  const domain = bareHost(u.hostname);
  if (u.pathname.replace(/\/+$/, '') === '') return { mode: 'domain', domain };
  return { mode: 'url', domain, url: u.origin + u.pathname };
}

export function postWebUrl(post) {
  const rkey = post.uri.split('/').pop();
  return `https://bsky.app/profile/${post.author.handle}/post/${rkey}`;
}
