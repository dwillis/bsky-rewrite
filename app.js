import { classify, cleanTitle, normalize, parseInput, postLink, postWebUrl, storyKey } from './match.js';

// Bluesky's AppView. Unauthenticated, CORS-enabled.
const API = 'https://api.bsky.app/xrpc/app.bsky.feed.searchPosts';
const PAGE_SIZE = 100;
const POSTS_PER_STORY = 4;
const DEFAULT_QUERY = 'nytimes.com';
// Shared pages that aren't stories (game score badges and the like).
const SKIP_PATH = /\/(badges|games|crosswords|puzzles)\//;

const $ = (id) => document.getElementById(id);
const form = $('search');
const input = $('q');
const toolbar = $('toolbar');
const statusEl = $('status');
const showAll = $('showAll');
const results = $('results');
const submitBtn = form.querySelector('button');

let state = null; // { target, sort, posts: Map, done, run }
let runId = 0;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

async function fetchPosts(target, sort) {
  const params = new URLSearchParams({ q: '*', sort, limit: String(PAGE_SIZE) });
  if (target.mode === 'url') params.set('url', target.url);
  else params.set('domain', target.domain);
  const res = await fetch(`${API}?${params}`);
  if (!res.ok) {
    throw new Error(res.status === 429
      ? 'Bluesky is rate-limiting requests; try again in a minute.'
      : `Bluesky search returned an error (${res.status}).`);
  }
  return (await res.json()).posts || [];
}

// Without a login, Bluesky search returns one page (100 posts) per query and
// won't paginate. Asking for both orderings and merging gets up to 200.
async function load() {
  const s = state;
  const mine = s.run;
  const other = s.sort === 'top' ? 'latest' : 'top';
  submitBtn.disabled = true;
  try {
    const [primary, secondary] = await Promise.allSettled([
      fetchPosts(s.target, s.sort),
      fetchPosts(s.target, other),
    ]);
    if (mine !== runId) return;
    if (primary.status === 'rejected') throw primary.reason;
    for (const post of primary.value) s.posts.set(post.uri, post);
    if (secondary.status === 'fulfilled') {
      for (const post of secondary.value) if (!s.posts.has(post.uri)) s.posts.set(post.uri, post);
    }
    s.done = true;
    render();
  } catch (err) {
    if (mine !== runId) return;
    statusEl.textContent = err instanceof TypeError
      ? 'Couldn’t reach Bluesky. Check your connection and try again.'
      : err.message;
    statusEl.className = 'error';
  } finally {
    if (mine === runId) submitBtn.disabled = false;
  }
}

// Group posts by the story they link to and work out each story's headline(s).
function buildStories(s) {
  const stories = new Map();
  for (const post of s.posts.values()) {
    const link = postLink(post, s.target.domain);
    if (!link) continue;
    const key = s.target.mode === 'url' ? 'the-story' : storyKey(link.uri);
    if (!key || SKIP_PATH.test(key + '/')) continue;
    if (!stories.has(key)) stories.set(key, { key, uri: link.uri.split(/[?#]/)[0], titles: new Map(), items: [] });
    const story = stories.get(key);
    const title = cleanTitle(link.title);
    // Ignore cards whose "title" is just the URL.
    if (title && !/^https?:\/\//i.test(title) && !normalize(title).startsWith(normalize(s.target.domain))) {
      const k = normalize(title);
      const t = story.titles.get(k) || { title, count: 0 };
      t.count++;
      story.titles.set(k, t);
    }
    story.items.push({ post, cardTitle: title });
  }

  for (const story of stories.values()) {
    const ranked = [...story.titles.values()].sort((a, b) => b.count - a.count);
    story.headline = ranked[0] ? ranked[0].title : '';
    story.variants = ranked.slice(1).filter((t) => t.count >= 2).map((t) => t.title);
    const known = [story.headline, ...story.variants].filter(Boolean);
    story.counts = { rewrite: 0, headline: 0, linkonly: 0 };
    story.firstShared = story.items
      .map((i) => i.post.record.createdAt || i.post.indexedAt)
      .filter((d) => d && Number.isFinite(new Date(d).getTime()))
      .sort((a, b) => new Date(a) - new Date(b))[0] || null;
    for (const item of story.items) {
      item.kind = classify(item.post.record.text, item.cardTitle ? [...known, item.cardTitle] : known);
      story.counts[item.kind]++;
    }
  }
  return [...stories.values()];
}

function relTime(iso) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(mins)) return '';
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  if (mins < 60 * 24 * 30) return `${Math.round(mins / 1440)}d`;
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

function renderPost({ post, kind }) {
  const a = post.author;
  const avatar = a.avatar
    ? el('img', { src: a.avatar.replace('/img/avatar/', '/img/avatar_thumbnail/'), alt: '', loading: 'lazy', width: 36, height: 36 })
    : el('span', { class: 'noavatar' });
  return el('li', { class: `post ${kind}` },
    avatar,
    el('div', {},
      el('div', { class: 'who' },
        el('strong', {}, a.displayName || a.handle), ` @${a.handle} `,
        kind === 'headline' ? el('span', { class: 'tag' }, 'headline') : null),
      el('p', { class: 'text' }, post.record.text.trim()),
      el('div', { class: 'stats' },
        el('a', { href: postWebUrl(post), target: '_blank', rel: 'noopener' }, relTime(post.record.createdAt || post.indexedAt)),
        el('span', {}, plural(post.likeCount || 0, 'like')),
        el('span', {}, plural(post.repostCount || 0, 'repost')),
        el('span', {}, plural(post.replyCount || 0, 'reply').replace('replys', 'replies')))));
}

function renderStory(story, s) {
  const single = s.target.mode === 'url';
  const visible = story.items
    .filter((i) => i.kind === 'rewrite' || (showAll.checked && i.kind === 'headline'))
    .sort(s.sort === 'top'
      ? (a, b) => (b.post.likeCount || 0) - (a.post.likeCount || 0)
      : (a, b) => (b.post.indexedAt || '').localeCompare(a.post.indexedAt || ''));
  if (!visible.length && !single) return null;

  const withWords = story.counts.rewrite + story.counts.headline;
  const section = el('section', { class: 'story' });
  section.append(...[
    el('h2', {}, el('a', { href: story.uri, target: '_blank', rel: 'noopener' }, story.headline || story.uri)),
    story.firstShared ? el('p', { class: 'datestamp' },
      'First shared on Bluesky ',
      el('time', { datetime: story.firstShared, title: story.firstShared },
        new Date(story.firstShared).toLocaleString(undefined, {
          year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        }))) : null,
    story.variants.length ? el('ul', { class: 'variants' }, ...story.variants.map((v) => el('li', {}, v))) : null,
    el('p', { class: 'meta' },
      story.headline
        ? `${story.counts.rewrite} of ${plural(withWords, 'post')} used their own words`
        : 'No headline found on any link card, so every post with text is shown',
      story.counts.linkonly ? ` · ${story.counts.linkonly} link-only` : '',
      single ? null : ' · ',
      single ? null : el('a', { href: `?${new URLSearchParams({ q: story.uri, sort: s.sort })}` }, 'all posts on this story')),
  ].filter(Boolean));

  if (!visible.length) {
    section.append(el('p', { class: 'empty' }, s.posts.size
      ? 'Every post found so far repeats the headline or is just a link.'
      : 'No Bluesky posts link to this URL yet.'));
    return section;
  }

  const list = el('ul', { class: 'posts' });
  const limit = single ? Infinity : POSTS_PER_STORY;
  visible.slice(0, limit).forEach((item) => list.append(renderPost(item)));
  section.append(list);
  if (visible.length > limit) {
    const btn = el('button', { class: 'showmore', type: 'button' }, `Show ${visible.length - limit} more`);
    btn.addEventListener('click', () => {
      visible.slice(limit).forEach((item) => list.append(renderPost(item)));
      btn.remove();
    });
    section.append(btn);
  }
  return section;
}

function render() {
  const s = state;
  if (!s) return;
  const stories = buildStories(s);
  if (s.target.mode === 'url' && !stories.length) {
    stories.push({ uri: s.target.url, headline: '', variants: [], items: [], counts: { rewrite: 0, headline: 0, linkonly: 0 } });
  }
  const sections = stories.map((st) => renderStory(st, s)).filter(Boolean);
  results.replaceChildren(...sections);
  if (!sections.length && s.done) {
    results.append(el('p', { class: 'empty' }, `No rewritten posts found for ${s.target.domain}.`));
  }

  const rewrites = stories.reduce((n, st) => n + st.counts.rewrite, 0);
  const what = s.target.mode === 'url' ? 'this story' : s.target.domain;
  statusEl.className = '';
  statusEl.textContent = `${plural(s.posts.size, 'post')} linking to ${what}` +
    (s.target.mode === 'domain' ? ` · ${plural(sections.length, 'story').replace('storys', 'stories')}` : '') +
    ` · ${plural(rewrites, 'rewrite')}`;
  toolbar.hidden = false;
}

function start(raw, sort) {
  const target = parseInput(raw);
  runId++;
  results.replaceChildren();
  if (!target) {
    state = null;
    toolbar.hidden = false;
    statusEl.className = 'error';
    statusEl.textContent = 'Enter a story URL or a site domain, like nytimes.com.';
    return;
  }
  state = { target, sort, posts: new Map(), done: false, run: runId };
  statusEl.className = '';
  statusEl.textContent = 'Searching Bluesky…';
  toolbar.hidden = false;
  load();
}

function fromLocation() {
  const params = new URLSearchParams(location.search);
  const q = params.get('q') || '';
  const sort = params.get('sort') === 'latest' ? 'latest' : 'top';
  input.value = q;
  form.elements.sort.value = sort;
  start(q || DEFAULT_QUERY, sort);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = input.value.trim();
  const sort = form.elements.sort.value;
  history.pushState(null, '', q ? `?${new URLSearchParams({ q, sort })}` : location.pathname);
  start(q || DEFAULT_QUERY, sort);
});
form.elements.sort.forEach((r) => r.addEventListener('change', () => form.requestSubmit()));
showAll.addEventListener('change', render);
window.addEventListener('popstate', fromLocation);

fromLocation();
