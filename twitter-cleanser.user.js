// ==UserScript==
// @name         Twitter Cleanser
// @namespace    https://github.com/luutranh/Twitter-Cleanser
// @homepageURL  https://github.com/luutranh/Twitter-Cleanser
// @supportURL   https://github.com/luutranh/Twitter-Cleanser/issues
// @updateURL    https://raw.githubusercontent.com/luutranh/Twitter-Cleanser/main/twitter-cleanser.user.js
// @downloadURL  https://raw.githubusercontent.com/luutranh/Twitter-Cleanser/main/twitter-cleanser.user.js
// @version      1.7.0
// @description  Stops showing posts on X from accounts whose "Account based in" country is on your list.
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-start
// @sandbox      JavaScript
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      abs.twimg.com
// ==/UserScript==

(function () {
  'use strict';

  const NS = 'xcf_';

  /* ------------------------------------------------------------------ *
   * Settings
   * ------------------------------------------------------------------ */
  const DEFAULTS = {
    enabled: true,        // master on/off switch
    countries: [],        // "Account based in" values to hide, e.g. ["Japan"]
    whitelist: [],        // handles that are never hidden
    langs: [],            // post languages to hide too, e.g. ["ja"]
    placeholder: false,   // true = leave a thin "hidden" bar, false = remove completely
    showLoc: true,        // show each account's "Account based in" next to its @handle
    showFollowed: true,   // never hide accounts you follow
    lookupDelayMs: 300,   // pause between country lookups (X itself caps them, see runLookups)
    hideUnchecked: false, // hide posts until their author's country is known
  };
  let S = Object.assign({}, DEFAULTS, GM_getValue(NS + 'settings', {}));
  if (S.lookupDelayMs > 300) S.lookupDelayMs = 300; // older versions stored 1500
  for (const k of Object.keys(S)) if (!(k in DEFAULTS)) delete S[k]; // drop old block-mode settings
  const saveSettings = () => GM_setValue(NS + 'settings', S);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/[’']/g, "'");

  /* ------------------------------------------------------------------ *
   * How X labels locations
   *
   * "Account based in" shows either a country (the default) or, if the
   * account owner chose it, a wider region. These are the region names X
   * uses. Countries are grouped under the region X would most likely show
   * instead. "A/B" means X may spell it either way; both match.
   *
   * Matching only ever compares the label X shows, so the grouping below
   * only affects the picker and the "hide whole region" button.
   * ------------------------------------------------------------------ */
  const REGIONS = {
    'Europe': ['Albania', 'Andorra', 'Austria', 'Belarus', 'Belgium', 'Bosnia and Herzegovina/Bosnia & Herzegovina', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia/Czech Republic', 'Denmark', 'Estonia', 'Finland', 'France', 'Germany', 'Greece', 'Hungary', 'Iceland', 'Ireland', 'Italy', 'Kosovo', 'Latvia', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Malta', 'Moldova', 'Monaco', 'Montenegro', 'Netherlands/The Netherlands', 'North Macedonia/Macedonia', 'Norway', 'Poland', 'Portugal', 'Romania', 'Russia/Russian Federation', 'San Marino', 'Serbia', 'Slovakia', 'Slovenia', 'Spain', 'Sweden', 'Switzerland', 'Ukraine', 'United Kingdom/UK'],
    'North America': ['United States/United States of America/USA', 'Canada', 'Mexico', 'Bahamas', 'Barbados', 'Belize', 'Bermuda', 'Costa Rica', 'Cuba', 'Dominican Republic', 'El Salvador', 'Greenland', 'Guatemala', 'Haiti', 'Honduras', 'Jamaica', 'Nicaragua', 'Panama', 'Puerto Rico', 'Trinidad and Tobago/Trinidad & Tobago'],
    'South America': ['Argentina', 'Bolivia', 'Brazil', 'Chile', 'Colombia', 'Ecuador', 'Guyana', 'Paraguay', 'Peru', 'Suriname', 'Uruguay', 'Venezuela'],
    'East Asia': ['Japan', 'China', 'South Korea/Korea/Republic of Korea', 'North Korea', 'Taiwan', 'Hong Kong/Hong Kong SAR China', 'Macao/Macau/Macao SAR China', 'Mongolia'],
    'Southeast Asia': ['Brunei', 'Cambodia', 'Indonesia', 'Laos', 'Malaysia', 'Myanmar/Myanmar (Burma)/Burma', 'Philippines', 'Singapore', 'Thailand', 'Timor-Leste/East Timor', 'Vietnam/Viet Nam'],
    'South Asia': ['India', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Bhutan', 'Maldives', 'Afghanistan'],
    'Central Asia': ['Kazakhstan', 'Kyrgyzstan', 'Tajikistan', 'Turkmenistan', 'Uzbekistan'],
    'West Asia': ['Armenia', 'Azerbaijan', 'Bahrain', 'Georgia', 'Iran', 'Iraq', 'Israel', 'Jordan', 'Kuwait', 'Lebanon', 'Oman', 'Palestine/Palestinian Territories', 'Qatar', 'Saudi Arabia', 'Syria', 'Türkiye/Turkey', 'United Arab Emirates/UAE', 'Yemen'],
    'Africa': ['Algeria', 'Angola', 'Benin', 'Botswana', 'Burkina Faso', 'Cameroon', 'Chad', "Côte d'Ivoire/Ivory Coast", 'Democratic Republic of the Congo/Congo - Kinshasa/DR Congo', 'Congo/Congo - Brazzaville/Republic of the Congo', 'Djibouti', 'Egypt', 'Eritrea', 'Eswatini', 'Ethiopia', 'Gabon', 'Gambia', 'Ghana', 'Guinea', 'Kenya', 'Lesotho', 'Liberia', 'Libya', 'Madagascar', 'Malawi', 'Mali', 'Mauritania', 'Mauritius', 'Morocco', 'Mozambique', 'Namibia', 'Niger', 'Nigeria', 'Rwanda', 'Senegal', 'Sierra Leone', 'Somalia', 'South Africa', 'South Sudan', 'Sudan', 'Tanzania', 'Togo', 'Tunisia', 'Uganda', 'Zambia', 'Zimbabwe'],
    'Australasia': ['Australia', 'New Zealand', 'Fiji', 'Guam', 'New Caledonia', 'Papua New Guinea', 'Samoa', 'Solomon Islands', 'Tonga', 'Vanuatu', 'French Polynesia'],
  };
  // alias (normalized) -> the name we show and store
  const CANON = new Map();
  // shown name -> every spelling (for search)
  const ALIASES = new Map();
  // shown name -> region it belongs to ('' for the region labels themselves)
  const REGION_OF = new Map();
  for (const [region, list] of Object.entries(REGIONS)) {
    CANON.set(norm(region), region);
    REGION_OF.set(region, '');
    for (const entry of list) {
      const names = entry.split('/');
      for (const n of names) CANON.set(norm(n), names[0]);
      ALIASES.set(names[0], names);
      REGION_OF.set(names[0], region);
    }
  }
  const canon = (label) => CANON.get(norm(label)) || String(label || '').trim();
  const countryNames = (region) => REGIONS[region].map((e) => e.split('/')[0]);

  // Fast lookup of what's currently selected, rebuilt whenever settings change.
  let selected = new Map(); // norm(canonical) -> canonical
  function rebuildSelected() {
    selected = new Map(S.countries.map((c) => [norm(canon(c)), canon(c)]));
  }
  rebuildSelected();

  /* ------------------------------------------------------------------ *
   * Cache of looked-up accounts.
   *
   * Kept small on purpose:
   *  - each account is one short string: "countryIndex|day" (plus the user
   *    id in block mode, which the block call needs), e.g. "3|20433"
   *  - country names are stored once in a lookup table, not per account
   *  - accounts are spread over 64 slices; only slices that changed are
   *    written, at most every 15 s and when you leave the tab
   *  - each slice keeps at most 350 accounts (~22k total, roughly 0.6 MB);
   *    the oldest are dropped first
   *  - known countries expire after 30 days, "no country shown" after 3
   * ------------------------------------------------------------------ */
  const SHARDS = 64;
  const SHARD_MAX = 350;
  const TTL_KNOWN_D = 30;
  const TTL_UNKNOWN_D = 3;
  const dayNow = () => Math.floor(Date.now() / 864e5);

  let ctab = GM_getValue(NS + 'ctab', ['']); // index 0 = no country shown
  let seen = GM_getValue(NS + 'seen', {});   // country -> accounts seen (for the picker)
  const shards = new Array(SHARDS);
  const dirtyShards = new Set();
  let seenDirty = false;
  let flushTimer = null;
  // How many posts each rule has hidden: { "Japan": 128, "lang:ja": 40 }
  let counts = GM_getValue(NS + 'counts', {});
  let countsDirty = false;
  // Accounts you follow, learned from the follow status X sends with every
  // post: { handle: 1 }. Kept until X says you no longer follow them.
  let followed = GM_getValue(NS + 'follow', {});
  let followDirty = false;
  function noteFollow(h, isFollowing) {
    if (typeof isFollowing !== 'boolean' || !!followed[h] === isFollowing) return;
    if (isFollowing) followed[h] = 1; else delete followed[h];
    followDirty = true;
    scheduleFlush();
  }

  function shardOf(h) {
    let x = 0;
    for (let i = 0; i < h.length; i++) x = (x * 31 + h.charCodeAt(i)) | 0;
    return ((x % SHARDS) + SHARDS) % SHARDS;
  }
  function shard(i) {
    if (!shards[i]) shards[i] = GM_getValue(NS + 'c' + i, {});
    return shards[i];
  }
  function scheduleFlush() {
    if (!flushTimer) flushTimer = setTimeout(flush, 15000);
  }
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = null;
    for (const i of dirtyShards) GM_setValue(NS + 'c' + i, shards[i]);
    dirtyShards.clear();
    if (seenDirty) { GM_setValue(NS + 'seen', seen); seenDirty = false; }
    if (countsDirty) { GM_setValue(NS + 'counts', counts); countsDirty = false; }
    if (followDirty) { GM_setValue(NS + 'follow', followed); followDirty = false; }
  }
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  function countryIndex(c) {
    if (!c) return 0;
    let i = ctab.indexOf(c);
    if (i < 0) { ctab.push(c); i = ctab.length - 1; GM_setValue(NS + 'ctab', ctab); }
    return i;
  }

  function cacheGet(h) {
    const si = shardOf(h);
    const s = shard(si);
    const v = s[h];
    if (!v) return null;
    const [ci, d] = v.split('|');
    const c = ctab[+ci] || '';
    if (dayNow() - Number(d) > (c ? TTL_KNOWN_D : TTL_UNKNOWN_D)) {
      delete s[h]; dirtyShards.add(si); scheduleFlush();
      return null;
    }
    return { c };
  }

  function cacheSet(h, c, countSeen = true) {
    const si = shardOf(h);
    const s = shard(si);
    const prev = s[h] ? ctab[+s[h].split('|')[0]] : undefined;
    s[h] = countryIndex(c) + '|' + dayNow();
    if (c && countSeen && prev !== c) { seen[c] = (seen[c] || 0) + 1; seenDirty = true; }
    const keys = Object.keys(s);
    if (keys.length > SHARD_MAX) {
      keys.sort((a, b) => Number(s[a].split('|')[1]) - Number(s[b].split('|')[1]))
        .slice(0, keys.length - SHARD_MAX + 30)
        .forEach((k) => delete s[k]);
    }
    dirtyShards.add(si);
    scheduleFlush();
  }

  function savedAccountCount() {
    let n = 0;
    for (let i = 0; i < SHARDS; i++) n += Object.keys(shard(i)).length;
    return n;
  }

  function clearCache() {
    for (let i = 0; i < SHARDS; i++) { shards[i] = {}; dirtyShards.add(i); }
    seen = {}; seenDirty = true;
    flush();
  }

  // One-time move from version 1.0's single big cache object.
  {
    const old = GM_getValue(NS + 'cache', null);
    if (old && typeof old === 'object') {
      for (const [h, e] of Object.entries(old)) {
        if (e && Date.now() - e.t < TTL_KNOWN_D * 864e5) cacheSet(h, e.c || '', false);
      }
      GM_deleteValue(NS + 'cache');
      flush();
    }
  }

  /* ------------------------------------------------------------------ *
   * X internal API
   * ------------------------------------------------------------------ */
  // Public bearer token used by X's own web client (same for every user).
  const BEARER = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
  let queryId = GM_getValue(NS + 'qid', 'zs_jFPFT78rBpXv9Z3U2YQ');
  let warning = '';

  function setQueryId(q) {
    if (q && q !== queryId) { queryId = q; GM_setValue(NS + 'qid', q); warning = ''; }
  }
  // If X itself calls AboutAccountQuery (e.g. you open an "About this account"
  // panel), grab the current query id from the network log.
  function sniff(name) {
    const m = String(name).match(/\/graphql\/([\w-]+)\/AboutAccountQuery/);
    if (m) setQueryId(m[1]);
  }
  try {
    new PerformanceObserver((list) => list.getEntries().forEach((e) => sniff(e.name)))
      .observe({ type: 'resource', buffered: true });
  } catch (e) { /* ignore */ }

  class ApiError extends Error {
    constructor(code, waitMs) { super(code); this.code = code; this.waitMs = waitMs; }
  }
  const csrf = () => (document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/) || [])[1];

  async function api(url, opts = {}) {
    const ct0 = csrf();
    if (!ct0) throw new ApiError('NOT_LOGGED_IN');
    const r = await fetch(url, {
      credentials: 'include',
      ...opts,
      headers: {
        authorization: 'Bearer ' + BEARER,
        'x-csrf-token': ct0,
        'x-twitter-active-user': 'yes',
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-client-language': 'en',
        ...(opts.headers || {}),
      },
    });
    if (r.status === 429) {
      const reset = Number(r.headers.get('x-rate-limit-reset'));
      throw new ApiError('RATE_LIMIT', reset ? Math.max(reset * 1000 - Date.now(), 15e3) : 5 * 60e3);
    }
    return r;
  }

  async function fetchAbout(h) {
    const vars = encodeURIComponent(JSON.stringify({ screenName: h }));
    const r = await api(`${location.origin}/i/api/graphql/${queryId}/AboutAccountQuery?variables=${vars}`);
    if (r.status === 400 || r.status === 404) throw new ApiError('BAD_QUERY_ID');
    if (!r.ok) throw new ApiError('HTTP_' + r.status);
    const j = await r.json();
    const res = j?.data?.user_result_by_screen_name?.result;
    noteFollow(h, followingOf(res));
    const remaining = r.headers.get('x-rate-limit-remaining');
    const reset = Number(r.headers.get('x-rate-limit-reset'));
    return { c: res?.about_profile?.account_based_in || '', remaining: remaining === null ? null : Number(remaining), reset };
  }

  // Query ids change when X ships a new build. Look for the new one in X's JS bundles.
  let lastRefresh = 0;
  function gmGet(url) {
    return new Promise((resolve) => GM_xmlhttpRequest({
      method: 'GET', url,
      onload: (r) => resolve(r.status === 200 ? r.responseText : ''),
      onerror: () => resolve(''), ontimeout: () => resolve(''),
    }));
  }
  async function refreshQueryId() {
    if (Date.now() - lastRefresh < 10 * 60e3) return false;
    lastRefresh = Date.now();
    const urls = new Set([
      ...performance.getEntriesByType('resource').map((e) => e.name),
      ...[...document.scripts].map((s) => s.src),
    ].filter((u) => /abs\.twimg\.com\/responsive-web\/client-web.*\.js/.test(u)));
    for (const u of urls) {
      const txt = await gmGet(u);
      const m = txt.match(/queryId:"([\w-]+)",operationName:"AboutAccountQuery"/);
      if (m) { setQueryId(m[1]); return true; }
    }
    return false;
  }

  /* ------------------------------------------------------------------ *
   * Lookup queue (newest first, so what's on screen resolves first)
   * ------------------------------------------------------------------ */
  const lookQ = [];
  const inLookQ = new Set();
  let lookRunning = false;
  let pausedUntil = 0;

  // low = true: queued behind everything else (used for posts X has loaded
  // but you haven't scrolled to yet).
  function enqueueLookup(h, low = false) {
    if (inLookQ.has(h)) {
      if (low) return;
      const i = lookQ.indexOf(h);
      if (i >= 0 && i !== lookQ.length - 1) { lookQ.splice(i, 1); lookQ.push(h); }
      return;
    }
    inLookQ.add(h);
    if (low) lookQ.unshift(h); else lookQ.push(h);
    if (lookQ.length > 300) inLookQ.delete(lookQ.shift());
    runLookups();
  }

  async function runLookups() {
    if (lookRunning) return;
    lookRunning = true;
    try {
      while (lookQ.length) {
        if (Date.now() < pausedUntil) { updatePill(); await sleep(Math.min(pausedUntil - Date.now(), 5000)); continue; }
        const h = lookQ.pop();
        // X allows ~50 lookups per 15 minutes, so don't spend one on an
        // account whose posts you've already scrolled past.
        if (!articlesFor(h).length) { inLookQ.delete(h); continue; }
        try {
          const { c, remaining, reset } = await fetchAbout(h);
          cacheSet(h, c);
          inLookQ.delete(h);
          onResolved(h);
          if (remaining === 0 && reset) pausedUntil = Math.max(reset * 1000, Date.now() + 15e3);
        } catch (e) {
          if (e.code === 'RATE_LIMIT') {
            lookQ.push(h);
            pausedUntil = Date.now() + e.waitMs;
          } else if (e.code === 'BAD_QUERY_ID') {
            lookQ.push(h);
            if (!(await refreshQueryId())) {
              pausedUntil = Date.now() + 2 * 60e3;
              warning = 'Lookup ID is out of date. Open any profile, click its join date ("About this account") once, and it will fix itself.';
            }
          } else if (e.code === 'NOT_LOGGED_IN') {
            lookQ.push(h);
            pausedUntil = Date.now() + 60e3;
          } else {
            inLookQ.delete(h); // give up on this one for now
          }
        }
        updatePill();
        await sleep(S.lookupDelayMs + Math.random() * 400);
      }
    } finally {
      lookRunning = false;
      updatePill();
    }
  }

  /* ------------------------------------------------------------------ *
   * Page handling
   * ------------------------------------------------------------------ */
  const HANDLE_RE = /^\/([A-Za-z0-9_]{1,15})$/;
  const hiddenThisSession = new Set();
  let gen = 0;
  const done = new WeakMap();
  let me = null;

  function myHandle() {
    if (me) return me;
    const a = document.querySelector('a[data-testid="AppTabBar_Profile_Link"], nav a[aria-label="Profile"]');
    const m = a && (a.getAttribute('href') || '').match(HANDLE_RE);
    if (m) me = m[1].toLowerCase();
    return me;
  }

  // Posts on the page. X's current layout marks each post with
  // role="article" and a data-href like "/handle/status/123"; the older
  // layout used <article data-testid="tweet">. Both are supported.
  const POST_SEL = '[role="article"][data-href*="/status/"], article[data-testid="tweet"]';
  // Quoted posts sit inside a post; ignore their author, text and handle.
  const QUOTE_SEL = '[data-slot="embedded-tweet-frame"], [role="link"][data-href*="/status/"]';
  const notInQuote = (post, el) => { const q = el.closest(QUOTE_SEL); return !q || !post.contains(q) || q === post; };

  function authorOf(article) {
    const href = article.getAttribute('data-href');
    const hm = href && href.match(/^\/([A-Za-z0-9_]{1,15})\/status\//);
    if (hm) return hm[1].toLowerCase();
    const box = article.querySelector('[data-testid="User-Name"]');
    if (!box) return null;
    for (const a of box.querySelectorAll('a[href]')) {
      const m = (a.getAttribute('href') || '').match(HANDLE_RE);
      if (m) return m[1].toLowerCase();
    }
    return null;
  }

  function isExempt(h) {
    if (S.whitelist.includes(h)) return true;
    if (S.showFollowed && followed[h]) return true;
    if (h === myHandle()) return true;
    // Don't hide someone's posts while you're on their own profile/post page.
    return norm(location.pathname.split('/')[1]) === h;
  }

  // The list entry that matches this country, or '' (case-insensitive).
  const matchCountry = (country) => (country && S.enabled && selected.get(norm(canon(country)))) || '';
  const matchLang = (lang) => (lang && S.enabled && S.langs.includes(norm(lang)) ? 'lang:' + norm(lang) : '');

  let sessionCount = 0;
  function bump(key) {
    sessionCount++;
    counts[key] = (counts[key] || 0) + 1;
    countsDirty = true;
    scheduleFlush();
    schedulePanelRefresh();
  }

  // Hidden state is an attribute, not a class: X's app rewrites class names
  // when it redraws, but leaves unknown attributes alone.
  // key = what to count it under; null = "still checking" (not counted).
  function hide(article, label, key) {
    if (article.dataset.xcfShown) return;
    const wasPending = article.hasAttribute('data-xcf-pending');
    if (article.hasAttribute('data-xcf-hidden') && !wasPending) return;
    article.setAttribute('data-xcf-hidden', '');
    article.dataset.xcfLabel = label + '  ·  click to show';
    if (key) {
      article.removeAttribute('data-xcf-pending');
      hiddenThisSession.add(article.dataset.xcfH);
      bump(key);
    } else {
      article.setAttribute('data-xcf-pending', '');
    }
  }
  function unhide(article) { article.removeAttribute('data-xcf-hidden'); article.removeAttribute('data-xcf-pending'); }

  // Lookups are needed for filtering, and for the country labels.
  const wantLookups = () => S.showLoc || (S.enabled && S.countries.length > 0);

  function process(article, h) {
    const e = cacheGet(h);
    if (!e && wantLookups()) enqueueLookup(h);
    if (!S.enabled || isExempt(h)) return unhide(article);

    const t = article.querySelector('[data-testid="tweetText"][lang]') ||
      [...article.querySelectorAll('[lang]')].find((el) => notInQuote(article, el));
    const lk = matchLang(t && t.getAttribute('lang'));
    if (lk) return hide(article, `Hidden @${h} · language: ${lk.slice(5)}`, lk);

    if (!e) {
      if (S.hideUnchecked && S.countries.length) hide(article, `Checking @${h}…`, null);
      return;
    }
    const key = matchCountry(e.c);
    if (!key) return unhide(article);
    hide(article, `Hidden @${h} · ${e.c}`, key);
  }

  // On your own "Following" page each row is one account you follow, with a
  // Following/Follow button. Learn from it as you scroll.
  function learnFollowing() {
    const me = myHandle();
    if (!me || norm(location.pathname) !== `/${me}/following`) return;
    for (const row of document.querySelectorAll('main li, main [data-testid="UserCell"]')) {
      const link = [...row.querySelectorAll('a[href]')].find((a) =>
        /^\/[A-Za-z0-9_]{1,15}$/.test(a.getAttribute('href') || '') && a.textContent.trim().startsWith('@'));
      if (!link) continue;
      const btn = [...row.querySelectorAll('button')].map((b) => b.textContent.trim()).find((t) => /^(Following|Follow|Unfollow)$/i.test(t));
      if (!btn) continue;
      noteFollow(link.getAttribute('href').slice(1).toLowerCase(), !/^follow$/i.test(btn));
    }
  }

  // Small label to the right of the @handle, e.g. "@someone  Japan · 2h".
  // X redraws posts often, so this is re-checked on every scan.
  function label(article, h) {
    let tag = [...article.querySelectorAll('.xcf-loc')].find((el) => notInQuote(article, el));
    const e = S.showLoc ? cacheGet(h) : null;
    const text = e && e.c ? e.c : '';
    if (!text) { if (tag) tag.remove(); return; }
    if (tag && tag.dataset.h === h && tag.textContent === text) return;
    if (tag) tag.remove();
    const handleLink = [...article.querySelectorAll('a[href]')].find((a) =>
      (a.getAttribute('href') || '').toLowerCase() === '/' + h && a.textContent.trim().startsWith('@') && notInQuote(article, a));
    if (!handleLink) return;
    tag = document.createElement('span');
    tag.className = 'xcf-loc';
    tag.dataset.h = h;
    tag.title = `Account based in ${text}`;
    tag.textContent = text;
    handleLink.after(tag);
  }

  function articlesFor(h) { return document.querySelectorAll(`[data-xcf-h="${h}"]`); }
  function onResolved(h) { articlesFor(h).forEach((a) => { process(a, h); label(a, h); }); }

  function scan() {
    const path = location.pathname;
    learnFollowing();
    for (const a of document.querySelectorAll(POST_SEL)) {
      const h = authorOf(a);
      if (!h) continue;
      const key = h + '|' + gen + '|' + path;
      label(a, h);
      if (done.get(a) === key) continue;
      done.set(a, key);
      if (a.dataset.xcfH !== h) { delete a.dataset.xcfShown; a.dataset.xcfH = h; }
      process(a, h);
    }
    updatePill();
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 150);
  }

  // Clicking a hidden bar reveals that one post (and stops X from opening it).
  window.addEventListener('click', (ev) => {
    const a = ev.target && ev.target.closest && ev.target.closest('[data-xcf-hidden]');
    if (!a) return;
    ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation();
    a.removeAttribute('data-xcf-hidden');
    a.dataset.xcfShown = '1';
  }, true);

  /* ------------------------------------------------------------------ *
   * Pre-render filtering
   *
   * X loads posts as JSON before drawing them. We edit that JSON on the way
   * in and drop posts from filtered accounts, so they never reach the page
   * (no element, no on-screen view). Authors we haven't checked yet are
   * queued for lookup right away; those posts still render and fall back
   * to the on-page hiding above.
   *
   * ------------------------------------------------------------------ */
  const PW = (typeof unsafeWindow !== 'undefined' && unsafeWindow) || window;
  // Feed requests, old names (HomeTimeline, TweetDetail…) and the new site's (homeTimelineQuery…).
  const TIMELINE_RE = /\/graphql\/[\w-]+\/\w*(timeline|tweetdetail|conversation|search|usertweets|usermedia|explorepage|trendhistory)\w*/i;
  let removedCount = 0;
  let dropped = 0;
  let prefetch = [];
  let lastDropKey = '';

  // X has moved this field around; check the places it has used.
  const followingOf = (u) => u?.relationship_perspectives?.following ?? u?.legacy?.following;

  function authorInfo(t) {
    const u = t?.core?.user_results?.result;
    const name = u?.core?.screen_name || u?.legacy?.screen_name;
    if (!name) return null;
    const h = name.toLowerCase();
    noteFollow(h, followingOf(u));
    return { h, c: u.about_profile?.account_based_in || '' };
  }
  // The post as you'd see it in the feed: for reposts, the original post.
  function postOf(itemContent) {
    let r = itemContent?.tweet_results?.result;
    if (!r) return null;
    if (r.tweet) r = r.tweet; // TweetWithVisibilityResults wrapper
    let rt = r.legacy?.retweeted_status_result?.result;
    if (rt) { if (rt.tweet) rt = rt.tweet; return rt; }
    return r;
  }

  function shouldDrop(post) {
    const a = authorInfo(post);
    if (!a) return false;
    if (a.c) { // sometimes X includes the country already; learn it for free
      const prev = cacheGet(a.h);
      if (!prev || prev.c !== a.c) cacheSet(a.h, a.c);
    }
    const e = cacheGet(a.h);

    if (!S.enabled || isExempt(a.h)) return false;
    lastDropKey = matchLang(post.legacy?.lang);
    if (lastDropKey) return true;
    if (!e) return false;
    lastDropKey = matchCountry(e.c);
    return !!lastDropKey;
  }

  function keepItem(it) {
    const p = postOf(it?.item?.itemContent);
    if (p && shouldDrop(p)) { dropped++; bump(lastDropKey); return false; }
    return true;
  }
  function keepEntry(entry) {
    const c = entry?.content;
    if (!c) return true;
    if (c.itemContent) {
      const p = postOf(c.itemContent);
      if (p && shouldDrop(p)) { dropped++; bump(lastDropKey); return false; }
      return true;
    }
    if (Array.isArray(c.items) && c.items.length) {
      // A thread: if the account that started it is filtered, drop the whole thread.
      const first = postOf(c.items[0]?.item?.itemContent);
      if (first && shouldDrop(first)) { dropped++; bump(lastDropKey); return false; }
      c.items = c.items.filter(keepItem);
      return c.items.length > 0;
    }
    return true;
  }

  function findInstructions(o, out, depth) {
    if (!o || typeof o !== 'object' || depth > 10) return;
    if (Array.isArray(o.instructions)) { out.push(o.instructions); return; }
    for (const k in o) findInstructions(o[k], out, depth + 1);
  }

  // Edits the parsed response in place. Returns how many posts were dropped.
  function rewriteObj(json) {
    dropped = 0;
    prefetch = [];
    const lists = [];
    findInstructions(json?.data, lists, 0);
    for (const ins of lists) {
      for (const i of ins) {
        if (Array.isArray(i.entries)) i.entries = i.entries.filter(keepEntry);
        if (Array.isArray(i.moduleItems)) i.moduleItems = i.moduleItems.filter(keepItem);
      }
    }

    removedCount += dropped;
    if (dropped) updatePill();
    return dropped;
  }
  function rewriteText(text) {
    let json;
    try { json = JSON.parse(text); } catch (e) { return text; }
    return rewriteObj(json) ? JSON.stringify(json) : text;
  }

  function installHooks() {
    // XMLHttpRequest (what X's web app uses for its API)
    const XHR = PW.XMLHttpRequest;
    if (XHR) {
      const proto = XHR.prototype;
      const origOpen = proto.open;
      proto.open = function (method, url) {
        try { this.__xcfUrl = String(url); } catch (e) { /* ignore */ }
        return origOpen.apply(this, arguments);
      };
      const memo = new WeakMap();
      const relevant = (xhr) => xhr.readyState === 4 && TIMELINE_RE.test(xhr.__xcfUrl || '');
      const dText = Object.getOwnPropertyDescriptor(proto, 'responseText');
      const dResp = Object.getOwnPropertyDescriptor(proto, 'response');
      if (dText && dText.get) {
        Object.defineProperty(proto, 'responseText', {
          configurable: true, enumerable: dText.enumerable,
          get() {
            const raw = dText.get.call(this);
            if (typeof raw !== 'string' || !relevant(this)) return raw;
            const m = memo.get(this);
            if (m && m.raw === raw) return m.out;
            let out = raw;
            try { out = rewriteText(raw); } catch (e) { /* never break X */ }
            memo.set(this, { raw, out });
            return out;
          },
        });
      }
      if (dResp && dResp.get) {
        Object.defineProperty(proto, 'response', {
          configurable: true, enumerable: dResp.enumerable,
          get() {
            const raw = dResp.get.call(this);
            if (!relevant(this)) return raw;
            if (typeof raw === 'string') return this.responseText;
            if (raw && typeof raw === 'object' && this.responseType === 'json' && !memo.has(this)) {
              memo.set(this, { raw, out: raw });
              try { rewriteObj(raw); } catch (e) { /* ignore */ }
            }
            return raw;
          },
        });
      }
    }

    // fetch (in case X switches to it)
    const origFetch = PW.fetch;
    if (origFetch) {
      PW.fetch = async function (input) {
        const res = await origFetch.apply(this, arguments);
        try {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (res.ok && TIMELINE_RE.test(url)) {
            const text = await res.clone().text();
            const out = rewriteText(text);
            if (out !== text) {
              return new PW.Response(out, { status: res.status, statusText: res.statusText, headers: res.headers });
            }
          }
        } catch (e) { /* ignore */ }
        return res;
      };
    }
  }

  /* ------------------------------------------------------------------ *
   * UI: a small button in the bottom-left corner opens the panel.
   * ------------------------------------------------------------------ */
  const FONT = '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const CSS = `
    [data-xcf-hidden] > * { display: none !important; }
    [data-xcf-hidden] { cursor: pointer; }
    /* X's new layout uses ::before for its hover highlight (invisible, behind
       the post), so every property that could hide our bar is reset. */
    [data-xcf-hidden]::before {
      content: attr(data-xcf-label) !important; display: block !important; padding: 7px 16px;
      font: 13px/1.3 ${FONT}; color: #71767b !important;
      position: static !important; opacity: 1 !important; z-index: auto !important; inset: auto !important;
      width: auto !important; height: auto !important; transform: none !important;
      background: none !important; visibility: visible !important;
    }
    /* "Remove completely": X's list ignores rows that measure 0px and keeps
       their old space, so shrink the post to 1px instead. */
    html.xcf-noph [data-xcf-hidden] { height: 1px !important; min-height: 0 !important; padding: 0 !important;
      margin: 0 !important; border: 0 !important; overflow: hidden !important; }
    html.xcf-noph [data-xcf-hidden]::before { display: none !important; }
    html.xcf-noph [data-testid="cellInnerDiv"]:has(> div > article[data-xcf-hidden]) { display: none !important; }
    .xcf-loc { display: inline-block; flex: none; margin: 0 2px 0 6px; padding: 0 7px; border: 1px solid #2f3336;
      border-radius: 999px; color: #8b98a5; font: 12px/18px ${FONT}; white-space: nowrap; vertical-align: middle; }

    .xcf-pill { position: fixed; left: 12px; bottom: 12px; z-index: 2147483646; cursor: pointer;
      background: rgba(22,24,28,.94); color: #e7e9ea; border: 1px solid #333639; border-radius: 999px;
      padding: 6px 12px; font: 12px/1.3 ${FONT}; user-select: none; box-shadow: 0 2px 10px rgba(0,0,0,.35); }
    .xcf-pill:hover { background: #202327; }
    .xcf-pill.off { color: #8b98a5; }

    .xcf-panel { position: fixed; left: 12px; bottom: 50px; z-index: 2147483647; width: 380px;
      max-height: calc(100vh - 70px); overflow: auto; background: #000; color: #e7e9ea;
      border: 1px solid #333639; border-radius: 16px; padding: 14px 16px 12px;
      font: 14px/1.4 ${FONT}; box-shadow: 0 0 15px rgba(255,255,255,.12), 0 8px 30px rgba(0,0,0,.6); }
    .xcf-panel * { box-sizing: border-box; }
    .xcf-head { display: flex; align-items: center; gap: 10px; }
    .xcf-title { font-weight: 800; font-size: 18px; flex: 1; }
    .xcf-switch { position: relative; width: 40px; height: 22px; flex: none; cursor: pointer; }
    .xcf-switch input { opacity: 0; width: 0; height: 0; position: absolute; }
    .xcf-switch span { position: absolute; inset: 0; background: #333639; border-radius: 999px; transition: .15s; }
    .xcf-switch span::after { content: ""; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px;
      background: #fff; border-radius: 50%; transition: .15s; }
    .xcf-switch input:checked + span { background: #1d9bf0; }
    .xcf-switch input:checked + span::after { transform: translateX(18px); }
    .xcf-x { background: none; border: 0; color: #e7e9ea; font-size: 20px; line-height: 1; cursor: pointer;
      width: 30px; height: 30px; border-radius: 50%; flex: none; }
    .xcf-x:hover { background: #181919; }
    .xcf-x.small { font-size: 17px; width: 26px; height: 26px; color: #8b98a5; }
    .xcf-sec { color: #71767b; font-size: 13px; margin: 14px 0 6px; }
    .xcf-empty { color: #71767b; font-size: 13px; padding: 10px 12px; border: 1px dashed #333639; border-radius: 12px; }
    .xcf-active { border: 1px solid #2f3336; border-radius: 12px; max-height: 230px; overflow: auto;
      scrollbar-width: thin; scrollbar-color: #333639 transparent; }
    .xcf-active:has(.xcf-empty) { border: 0; }
    .xcf-agroup { border-top: 1px solid #2f3336; }
    .xcf-agroup:first-child { border-top: 0; }
    .xcf-agroup > summary { display: flex; align-items: center; gap: 8px; padding: 8px 6px 8px 10px;
      cursor: pointer; list-style: none; }
    .xcf-agroup > summary::-webkit-details-marker { display: none; }
    .xcf-agroup > summary::before { content: "›"; color: #71767b; width: 10px; flex: none; transition: .15s; }
    .xcf-agroup[open] > summary::before { transform: rotate(90deg); }
    .xcf-agroup > summary:hover { background: #080808; }
    .xcf-tags { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 10px 10px 28px; }
    .xcf-tag { display: inline-flex; align-items: center; gap: 5px; background: #16181c; border: 1px solid #2f3336;
      border-radius: 999px; padding: 2px 4px 2px 10px; font-size: 12px; }
    .xcf-tag-n { color: #1d9bf0; font-size: 11px; }
    .xcf-tag-x { background: none; border: 0; color: #71767b; cursor: pointer; font-size: 14px; line-height: 1;
      width: 18px; height: 18px; border-radius: 50%; padding: 0; }
    .xcf-tag-x:hover { background: #2f3336; color: #e7e9ea; }
    .xcf-item-main { flex: 1; min-width: 0; }
    .xcf-item-title { font-weight: 700; font-size: 14px; }
    .xcf-item-sub { color: #71767b; font-size: 12px; }
    .xcf-count { color: #8b98a5; font-size: 12px; white-space: nowrap; }
    .xcf-search { width: 100%; background: #202327; color: #e7e9ea; border: 1px solid transparent;
      border-radius: 999px; padding: 8px 14px; font: inherit; font-size: 14px; outline: none; }
    .xcf-search:focus { border-color: #1d9bf0; background: #000; }
    .xcf-picker { margin-top: 8px; max-height: min(340px, calc(100vh - 420px)); min-height: 120px; overflow: auto;
      border-bottom: 1px solid #2f3336; scrollbar-width: thin; scrollbar-color: #333639 transparent; }
    .xcf-picker .xcf-group:last-child { border-bottom: 0; }
    .xcf-group { border-bottom: 1px solid #2f3336; }
    .xcf-group summary { display: flex; align-items: center; gap: 8px; padding: 9px 4px; cursor: pointer; list-style: none; }
    .xcf-group summary::-webkit-details-marker { display: none; }
    .xcf-group summary::before { content: "›"; color: #71767b; width: 10px; transition: .15s; }
    .xcf-group[open] summary::before { transform: rotate(90deg); }
    .xcf-g-name { font-weight: 700; flex: 1; }
    .xcf-g-meta { color: #1d9bf0; font-size: 12px; }
    .xcf-mini { background: transparent; color: #e7e9ea; border: 1px solid #536471; border-radius: 999px;
      padding: 3px 10px; font: 600 12px/1.2 ${FONT}; cursor: pointer; }
    .xcf-mini:hover { background: #181919; }
    .xcf-opts { padding: 0 0 8px 18px; }
    .xcf-opt { display: flex; align-items: center; gap: 8px; padding: 4px 2px; cursor: pointer; font-size: 14px; }
    .xcf-opt input { accent-color: #1d9bf0; width: 15px; height: 15px; margin: 0; }
    .xcf-opt-name { flex: 1; }
    .xcf-opt.region .xcf-opt-name { font-style: italic; color: #c4cbd1; }
    .xcf-seen { color: #71767b; font-size: 12px; }
    .xcf-more { margin-top: 12px; }
    .xcf-more summary { cursor: pointer; color: #1d9bf0; font-size: 13px; }
    .xcf-l { display: block; font-weight: 700; font-size: 13px; margin: 12px 0 4px; }
    .xcf-help { color: #71767b; font-size: 12px; margin: 0 0 6px; }
    .xcf-more input[type=text], .xcf-more textarea { width: 100%; background: #000; color: #e7e9ea;
      border: 1px solid #333639; border-radius: 8px; padding: 6px 8px; font: inherit; font-size: 13px; }
    .xcf-row { display: flex; align-items: center; gap: 8px; margin: 12px 0 4px; font-size: 13px; cursor: pointer; }
    .xcf-row input { accent-color: #1d9bf0; }
    .xcf-btns { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
    .xcf-btn { background: transparent; color: #e7e9ea; border: 1px solid #536471; border-radius: 999px;
      padding: 6px 14px; font: 700 13px/1 ${FONT}; cursor: pointer; }
    .xcf-btn:hover { background: #181919; }
    .xcf-warn { background: #3b2a00; color: #ffd166; border-radius: 10px; padding: 8px 10px; margin-top: 10px; font-size: 13px; }
    .xcf-foot { margin-top: 12px; padding-top: 10px; border-top: 1px solid #2f3336; color: #71767b; font-size: 12px; }
  `;

  function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k in e) e[k] = v;
      else e.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }

  let pill = null;
  let panel = null;
  let refreshTimer = null;
  const panelParts = {};
  const openGroups = new Set();

  const fmtWait = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
  function langName(code) {
    try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code; } catch (e) { return code; }
  }
  function linesToList(txt, isHandle) {
    return [...new Set(String(txt).split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
      .map((s) => (isHandle ? s.replace(/^@/, '').toLowerCase() : s)))];
  }

  function updatePill() {
    if (!pill) return;
    let t;
    const n = S.countries.length + S.langs.length;
    if (!S.enabled) t = 'Twitter Cleanser off';
    else if (!n) t = 'Twitter Cleanser: choose countries';
    else t = `Hiding ${n} ${n === 1 ? 'location' : 'locations'} · ${fmtNum(sessionCount)} posts this visit`;
    if (S.enabled && lookQ.length) t += ` · checking ${lookQ.length}`;
    if (S.enabled && Date.now() < pausedUntil) t += ` · X limit, resumes in ${fmtWait(pausedUntil - Date.now())}`;
    if (warning) t += ' · ⚠';
    pill.textContent = '🌐 ' + t;
    pill.classList.toggle('off', !S.enabled);
    schedulePanelRefresh();
  }

  function schedulePanelRefresh() {
    if (!panel || refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (panel) { panelParts.active(); panelParts.footer(); panelParts.warn(); }
    }, 700);
  }

  function applySettings() {
    saveSettings();
    rebuildSelected();
    document.documentElement.classList.toggle('xcf-noph', !S.placeholder);
    document.querySelectorAll('[data-xcf-hidden]').forEach(unhide);
    gen++;
    scan();
    updatePill();
    if (panel) Object.values(panelParts).forEach((f) => f());
  }

  const isOn = (name) => selected.has(norm(canon(name)));
  function setOn(names, on) {
    const next = new Map(selected);
    for (const n of names) {
      const c = canon(n);
      if (on) next.set(norm(c), c); else next.delete(norm(c));
    }
    S.countries = [...next.values()];
    applySettings();
  }

  // ---- "Hiding" list ----
  // One row per region (or "Languages"/"Other"); expand it to see each place.
  const openActive = new Set();
  function listNames(names, max = 3) {
    if (names.length <= max) return names.join(', ');
    return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
  }
  function renderActive(box) {
    const groups = new Map(); // group title -> { items: [{ name, label, key, remove }], all }
    const add = (g, item) => { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(item); };

    for (const c of S.countries) {
      const name = canon(c);
      const region = REGION_OF.get(name);
      const g = region === '' ? name : region || 'Other labels';
      add(g, { name, label: region === '' ? `Shown only as “${name}”` : name, key: name, remove: () => setOn([name], false) });
    }
    for (const l of S.langs) {
      add('Languages', { name: l, label: `${langName(l)} (${l})`, key: 'lang:' + l,
        remove: () => { S.langs = S.langs.filter((x) => x !== l); applySettings(); } });
    }
    if (!groups.size) {
      box.replaceChildren(el('div', { class: 'xcf-empty' }, 'Nothing hidden yet. Choose countries or regions below.'));
      return;
    }

    const order = [...Object.keys(REGIONS), 'Other labels', 'Languages'];
    const rows = [...groups.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((g) => {
      const items = groups.get(g).sort((a, b) => (a.label.startsWith('Shown only') ? -1 : 0) - (b.label.startsWith('Shown only') ? -1 : 0) || a.label.localeCompare(b.label));
      const total = items.reduce((n, it) => n + (counts[it.key] || 0), 0);
      const isRegion = g in REGIONS;
      const whole = isRegion && items.length === countryNames(g).length + 1;
      const places = items.filter((it) => !it.label.startsWith('Shown only'));
      let summary;
      if (whole) summary = `Whole region · ${countryNames(g).length} countries`;
      else if (g === 'Languages') summary = listNames(items.map((it) => it.label));
      else summary = listNames([
        ...(isRegion && items.some((it) => it.name === g) ? [`“${g}” accounts`] : []),
        ...places.map((it) => it.name)]);

      const removeAll = el('button', { class: 'xcf-x small', title: `Stop hiding everything in ${g}`,
        onclick: (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          if (g === 'Languages') { S.langs = []; applySettings(); } else setOn(items.map((it) => it.name), false);
        } }, '×');

      const chips = items.map((it) => el('span', { class: 'xcf-tag', title: `${fmtNum(counts[it.key])} posts hidden` },
        it.label,
        counts[it.key] ? el('span', { class: 'xcf-tag-n' }, fmtNum(counts[it.key])) : null,
        el('button', { class: 'xcf-tag-x', title: 'Stop hiding', onclick: it.remove }, '×')));

      const det = el('details', { class: 'xcf-agroup', open: openActive.has(g) },
        el('summary', {},
          el('div', { class: 'xcf-item-main' },
            el('div', { class: 'xcf-item-title' }, g),
            el('div', { class: 'xcf-item-sub' }, summary)),
          el('div', { class: 'xcf-count', title: 'Posts hidden so far' }, `${fmtNum(total)} hidden`),
          removeAll),
        el('div', { class: 'xcf-tags' }, chips));
      det.addEventListener('toggle', () => { if (det.open) openActive.add(g); else openActive.delete(g); });
      return det;
    });
    box.replaceChildren(...rows);
  }

  // ---- picker ----
  function renderPicker(box, query) {
    const q = norm(query);
    const seenMap = new Map();
    for (const [label, v] of Object.entries(seen)) {
      const k = canon(label);
      seenMap.set(k, (seenMap.get(k) || 0) + v);
    }
    const hit = (name) => !q || (ALIASES.get(name) || [name]).some((a) => norm(a).includes(q));

    const option = (name, isRegionLabel) => {
      const cb = el('input', { type: 'checkbox', checked: isOn(name), onchange: () => setOn([name], cb.checked) });
      const n = seenMap.get(name);
      return el('label', { class: 'xcf-opt' + (isRegionLabel ? ' region' : ''),
        title: isRegionLabel ? `Accounts that chose to show “${name}” instead of their country` : '' },
        cb,
        el('span', { class: 'xcf-opt-name' }, isRegionLabel ? `Shown only as “${name}”` : name),
        n ? el('span', { class: 'xcf-seen', title: 'Accounts seen in your feed' }, `${fmtNum(n)} seen`) : null);
    };

    const group = (id, title, all, regionLabel) => {
      const names = all.filter((n) => n !== regionLabel && hit(n))
        .sort((a, b) => (seenMap.get(b) || 0) - (seenMap.get(a) || 0) || a.localeCompare(b));
      const showRegion = regionLabel && (hit(regionLabel) || (q && norm(title).includes(q)));
      if (q && !names.length && !showRegion) return null;
      const onCount = all.filter(isOn).length;
      const allOn = onCount === all.length;
      const btn = el('button', { class: 'xcf-mini', onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); setOn(all, !allOn); } },
        allOn ? 'Unhide all' : 'Hide all');
      const det = el('details', { class: 'xcf-group', open: !!q || openGroups.has(id) },
        el('summary', {},
          el('span', { class: 'xcf-g-name' }, title),
          el('span', { class: 'xcf-g-meta' }, onCount ? `${onCount} on` : ''),
          btn),
        el('div', { class: 'xcf-opts' }, showRegion ? option(regionLabel, true) : null, names.map((n) => option(n, false))));
      det.addEventListener('toggle', () => { if (!q) { if (det.open) openGroups.add(id); else openGroups.delete(id); } });
      return det;
    };

    const groups = [];
    // Most common labels in your own feed, whatever they are.
    const top = [...seenMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k]) => k);
    if (top.length && !q) {
      const opts = top.map((n) => option(n, REGION_OF.get(n) === ''));
      const det = el('details', { class: 'xcf-group', open: openGroups.has('__seen') || openGroups.size === 0 },
        el('summary', {}, el('span', { class: 'xcf-g-name' }, 'Most common in your feed')),
        el('div', { class: 'xcf-opts' }, opts));
      det.addEventListener('toggle', () => { if (det.open) openGroups.add('__seen'); else openGroups.delete('__seen'); });
      groups.push(det);
    }
    for (const region of Object.keys(REGIONS)) {
      const g = group(region, region, [region, ...countryNames(region)], region);
      if (g) groups.push(g);
    }
    // Labels X showed that aren't in the lists above (new regions, odd spellings).
    const other = [...seenMap.keys()].filter((k) => !REGION_OF.has(k));
    if (other.length) {
      const g = group('__other', 'Other labels from your feed', other, null);
      if (g) groups.push(g);
    }
    box.replaceChildren(...(groups.length ? groups
      : [el('div', { class: 'xcf-empty' }, `No country or region matches “${query}”.`)]));
  }

  // ---- more options ----
  function buildMore() {
    const langsIn = el('input', { type: 'text', value: S.langs.join(', '), placeholder: 'e.g. ja, ko, zh' });
    langsIn.addEventListener('change', () => { S.langs = linesToList(langsIn.value).map(norm); applySettings(); });
    const phCb = el('input', { type: 'checkbox', checked: S.placeholder,
      onchange: () => { S.placeholder = phCb.checked; applySettings(); } });
    const folCb = el('input', { type: 'checkbox', checked: S.showFollowed,
      onchange: () => { S.showFollowed = folCb.checked; applySettings(); } });
    const pendCb = el('input', { type: 'checkbox', checked: S.hideUnchecked,
      onchange: () => { S.hideUnchecked = pendCb.checked; applySettings(); } });
    const locCb = el('input', { type: 'checkbox', checked: S.showLoc,
      onchange: () => { S.showLoc = locCb.checked; applySettings(); } });
    const whiteTa = el('textarea', { rows: 2, value: S.whitelist.map((h) => '@' + h).join('\n'), placeholder: 'These accounts too, one per line: @someone' });
    whiteTa.addEventListener('change', () => { S.whitelist = linesToList(whiteTa.value, true); applySettings(); });
    const node = el('details', { class: 'xcf-more' },
      el('summary', {}, 'More options'),
      el('label', { class: 'xcf-l' }, 'Also hide posts written in these languages'),
      el('div', { class: 'xcf-help' }, 'Language codes, separated by commas. Works instantly, no lookups needed.'),
      langsIn,
      el('label', { class: 'xcf-row' }, pendCb, 'Hide posts until their country has been checked'),
      el('div', { class: 'xcf-help', style: 'margin-left:21px' }, 'X allows about 50 country checks every 15 minutes. With this on, posts from accounts that haven’t been checked yet stay hidden, and come back if their country is allowed.'),
      el('label', { class: 'xcf-row' }, locCb, 'Show each account’s country next to its @handle'),
      el('label', { class: 'xcf-row' }, phCb, 'Show a thin “hidden post” bar instead of removing posts'),
      el('label', { class: 'xcf-l' }, 'Always show'),
      el('label', { class: 'xcf-row', style: 'margin-top:0' }, folCb, 'Accounts you follow'),
      el('div', { class: 'xcf-help', style: 'margin-left:21px' }, followHelp()),
      whiteTa,
      el('div', { class: 'xcf-btns' },
        el('button', { class: 'xcf-btn', onclick: () => {
          counts = {}; countsDirty = true; sessionCount = 0; removedCount = 0; flush(); applySettings();
        } }, 'Reset counts'),
        el('button', { class: 'xcf-btn', onclick: () => {
          if (!confirm('Forget every account the filter has checked? They will be looked up again as you scroll.')) return;
          clearCache(); applySettings();
        } }, 'Forget checked accounts')));
    const sync = () => { if (document.activeElement !== langsIn) langsIn.value = S.langs.join(', '); };
    return { node, sync };
  }

  function followHelp() {
    const n = Object.keys(followed).length;
    const me = myHandle();
    const tip = me ? `Open your Following list (x.com/${me}/following) and scroll through it once to teach the filter who you follow.`
      : 'Open your Following list and scroll through it once to teach the filter who you follow.';
    return n ? `${fmtNum(n)} followed accounts recognized. ${tip}` : tip;
  }

  function renderFooter(box) {
    const parts = [`${fmtNum(savedAccountCount())} accounts checked`];
    if (lookQ.length) parts.push(`${lookQ.length} waiting`);
    if (Date.now() < pausedUntil) parts.push(`X’s limit of about 50 checks per 15 minutes is used up, resuming in ${fmtWait(pausedUntil - Date.now())}`);
    parts.push(`${fmtNum(removedCount)} removed before they appeared`);
    box.replaceChildren(
      el('div', {}, parts.join(' · ')),
      el('div', { style: 'margin-top:4px' }, 'Posts from a country you turn off come back after you reload the page.'));
  }

  function openPanel() {
    if (panel) return closePanel();
    const sw = el('input', { type: 'checkbox', checked: S.enabled, onchange: () => { S.enabled = sw.checked; applySettings(); } });
    const warnBox = el('div');
    const activeBox = el('div', { class: 'xcf-active' });
    const search = el('input', { type: 'text', class: 'xcf-search', placeholder: 'Search countries and regions' });
    const pickerBox = el('div', { class: 'xcf-picker' });
    const more = buildMore();
    const footer = el('div', { class: 'xcf-foot' });

    panelParts.warn = () => warnBox.replaceChildren(...(warning ? [el('div', { class: 'xcf-warn' }, warning)] : []));
    panelParts.active = () => renderActive(activeBox);
    panelParts.picker = () => renderPicker(pickerBox, search.value);
    panelParts.more = more.sync;
    panelParts.footer = () => renderFooter(footer);
    search.addEventListener('input', panelParts.picker);

    panel = el('div', { class: 'xcf-panel', role: 'dialog', 'aria-label': 'Twitter Cleanser' },
      el('div', { class: 'xcf-head' },
        el('div', { class: 'xcf-title' }, 'Twitter Cleanser'),
        el('label', { class: 'xcf-switch', title: 'Turn the filter on or off' }, sw, el('span')),
        el('button', { class: 'xcf-x', title: 'Close', onclick: closePanel }, '×')),
      warnBox,
      el('div', { class: 'xcf-sec' }, 'Hiding posts from accounts based in'),
      activeBox,
      el('div', { class: 'xcf-sec' }, 'Add countries or regions. X shows either a country or, if the account chose it, a region like “Europe”.'),
      search,
      pickerBox,
      more.node,
      footer);
    Object.values(panelParts).forEach((f) => f());
    document.body.append(panel);
  }
  function closePanel() {
    if (panel) { panel.remove(); panel = null; }
  }

  function init() {
    GM_addStyle(CSS);
    document.documentElement.classList.toggle('xcf-noph', !S.placeholder);
    pill = el('div', { class: 'xcf-pill', title: 'Twitter Cleanser', onclick: openPanel });
    document.body.append(pill);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel) closePanel(); });
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    scan();
    setInterval(scan, 2000);
    updatePill();
  }

  try { installHooks(); } catch (e) { console.warn('[Twitter Cleanser] could not hook network', e); }
  GM_registerMenuCommand('Open Twitter Cleanser', openPanel);
  if (document.body) init();
  else document.addEventListener('DOMContentLoaded', init);
})();
