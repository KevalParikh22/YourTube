'use strict';
const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
const STATUS_LABEL = { unwatched: 'Unwatched', in_progress: 'In progress', completed: 'Watched', skipped: 'Skipped' };
const NEXT = { unwatched: 'in_progress', in_progress: 'completed', completed: 'unwatched', skipped: 'unwatched' };
const VIEWS = [['todo', 'To watch'], ['in_progress', 'In progress'], ['completed', 'Watched'], ['skipped', 'Skipped'], ['all', 'Everything'], ['suggested', 'AI suggestions'], ['transcript', 'Transcript pending'], ['has_transcript', 'Has transcript'], ['unsummarised', 'Not summarised'], ['summarised', 'Summarised'], ['unindexed', 'Not in meaning index'], ['gone', 'Not in a playlist']];
const OPTIONAL_VIEWS = ['skipped', 'suggested', 'transcript', 'has_transcript', 'unsummarised', 'summarised', 'unindexed', 'gone'];  // only shown when they have videos
const TABS = [['home', 'Home'], ['courses', 'Courses'], ['', 'Library'], ['knowledge', 'Knowledge'], ['sources', 'Playlists'], ['categories', 'Categories']];
const SHORTCUTS = [['/', 'Search'], ['A', 'Ask your library'], ['?', 'Show keyboard shortcuts'], ['G then H', 'Home'], ['G then O', 'Courses'], ['G then L', 'Library'], ['G then K', 'Knowledge'], ['G then Y', 'Playlists'], ['G then C', 'Categories'], ['G then S', 'Settings'], ['G then ?', 'Help'], ['Esc', 'Close dialog, Ask panel or video drawer'], ['J / K', 'Next / previous video in drawer']];
const shortcutTable = () => `<table class="shortcut-table"><thead><tr><th>Key</th><th>Action</th></tr></thead><tbody>${SHORTCUTS.map(([key, action]) => `<tr><td><kbd>${key}</kbd></td><td>${action}</td></tr>`).join('')}</tbody></table>`;
const BROWSERS = [['auto', 'Detect my browser login'], ['firefox', 'Use my Firefox login'], ['chrome', 'Use my Chrome login'], ['chromium', 'Use my Chromium login'],
  ['brave', 'Use my Brave login'], ['edge', 'Use my Edge login']];
const JOB_TEXT = {
  sync: ['Reading playlist. Large playlists take a minute.', 'Playlist synced', 'Sync failed. See the log.'],
  discover: ['Asking the AI to propose categories…', 'Categories proposed. Review them below.', 'AI run failed. See the log.'],
  suggest: ['Asking the AI to sort videos…', 'Suggestions ready to review', 'AI run failed. See the log.'],
  details: ['Fetching video details, one video every few seconds…', 'Video details fetched', 'Details run stopped early. See the log.'],
  rate: ['Rating videos…', 'Videos rated', 'Rating stopped early. See the log.'],
  summarize: ['Summarising videos…', 'Video summaries ready', 'Summarising stopped early. See the log.'],
  course: ['Splitting the video into parts and summarising each…', 'Course ready', 'Making the course stopped early. See the log.'],
  knowledge: ['Building the knowledge page…', 'Knowledge page ready', 'Knowledge page build stopped or failed. See the log.'],
  pull: ['Downloading the model into Ollama…', 'Model downloaded', 'Download stopped. See the log.'],
  asr: ['Transcribing locally: downloading audio, then speech-to-text…', 'Local transcription finished', 'Transcription stopped or failed. See the log.'],
  visual: ['Reading slides: downloading video, picking frames, reading them…', 'Slides read', 'Slide reading stopped or failed. See the log.'],
  embed: ['Updating the meaning index…', 'Meaning index updated', 'Index update stopped or failed. See the log.'],
  remove: ['Removing from YourTube…', 'Removed from YourTube', 'Removing failed. See the log.'],
  channels: ['Reading followed channels…', 'Followed channels checked', 'Reading the channel failed. See the log.'],
  history: ['Reading your YouTube history…', 'YouTube history checked', 'Reading the history failed. See the log.'],
  archive: ['Archiving playlist and freeing storage…', 'Playlist archived', 'Archiving the playlist failed. See the log.'],
  prune: ['Dropping vectors of other embedding models…', 'Old vectors dropped', 'Dropping old vectors failed. See the log.'],
  accuracy: ['Gemini is watching the videos to check their summaries…', 'Accuracy check finished', 'Accuracy check stopped or failed. See the log.'],
  backup: ['Backing up the library…', 'Library backup created', 'Library backup failed. See the log.'],
};
const DETAIL_LABEL = { done: 'Transcript', no_captions: 'No captions', music: 'Music, no transcript', unavailable: 'Unavailable', failed: 'Failed, will retry' };

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* unavailable */ } },
};
const S = {
  data: null,
  storage: null,
  goalForm: null,   // the goal being added or edited on Home: { id (null = new), ids (videos picked in the Library) }
  speed: SPEEDS.includes(+store.get('ytkb.speed')) ? +store.get('ytkb.speed') : 2,
  theme: store.get('ytkb.theme') || 'auto',
  view: { status: 'todo', cat: '', src: '', q: '', sort: 'order' },
  sel: new Set(), limit: 150, visible: [],
  plan: { mins: +store.get('ytkb.plan.mins') || 60, days: +store.get('ytkb.plan.days') || 5 },
  session: { cat: '', mins: 45, order: 'value' },
  ingest: { url: '', access: store.get('ytkb.access') || 'auto', cookies: store.get('ytkb.cookies') || '' },
  ai: { provider: null, key: '', models: {} },
  statusUndo: [],
  drawer: null, drawerOpen: {}, polling: false, detailCache: {}, summaryCache: {}, courses: {}, paths: {}, pathReorder: {}, courseWrong: {}, lessonTab: {}, quizStep: {}, placement: {}, local: null, guide: null, asrPlan: null, visPlan: null,
  busy: {},   // video IDs a running media job was started for: { asr: [...], visual: [...] }
  stopPending: false,
  search: { q: '', kind: 'all', res: null, seq: 0, limit: 50, meaning: store.get('ytkb.meaning') === '1' },
  lib: Number.isInteger(+store.get('ytkb.lib')) && store.get('ytkb.lib') !== null ? +store.get('ytkb.lib') : 1,   // 0 = all libraries
  ask: { q: '', cat: '', src: '', done: true, video: null, busy: false, thread: [], hist: null, hq: '', open: false, returnFocus: null },
  knowledge: { list: null, pages: {}, loadingList: false, loadingPage: null },
  logs: null,
  addingCat: false,
  about: { look: '', error: '', suggestion: '', recording: false, seconds: 0 },
};

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sx = s => `${s}×`;
const plural = (n, w) => `${n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : /(s|x|z|ch|sh)$/.test(w) ? w + 'es' : w + 's'}`;
const otherLang = l => !!l && l.trim().toLowerCase() !== (S.data.ai.language || 'English').trim().toLowerCase();
const tip = text => `<button type="button" class="tip" aria-label="More info" data-tip="${esc(text)}"><span aria-hidden="true">i</span><span class="tip-text">${esc(text)}</span></button>`;
function fmt(sec) {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m`;
  return sec ? `${s}s` : '0m';
}
// The calendar day you finish after `studyDays` study days at `daysWeek` days a week (midnight, local time)
function finishDay(studyDays, daysWeek) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + Math.ceil((studyDays / Math.min(7, Math.max(1, daysWeek))) * 7));
  return d;
}
const shortDate = d => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
function studyFinish(studyDays, daysWeek) {
  return studyDays ? shortDate(finishDay(studyDays, daysWeek)) : 'Done';
}
// "skipped" means decided not to watch: done for remaining time, like "completed" (mirrors metrics.py)
const isDone = v => v.status === 'completed' || v.status === 'skipped';
const isCombined = name => name.split(/\s*(?:&|,|\+|\/|\band\b)\s*/i).filter(part => part.trim()).length > 1;   // as ai_classifier._topics
function stats(list) {
  let total = 0, rem = 0, done = 0, prog = 0, unknown = 0;
  for (const v of list) {
    const d = v.duration_seconds || 0;
    total += d;
    if (isDone(v)) done++; else rem += d;
    if (v.status === 'in_progress') prog++;
    if (!d) unknown++;
  }
  return { n: list.length, total, rem, done, prog, left: list.length - done, unknown };
}
async function api(path, body) {
  if (body && typeof body === 'object' && !Array.isArray(body) && !('library' in body) && S.data) body = { ...body, library: S.lib };
  const opts = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-YTKB': '1' }, body: JSON.stringify(body) };
  const r = await fetch(path, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}
let toastT;
function toast(msg, bad) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.className = bad ? 'bad' : ''; }, 2600);
}
// The current library's videos (a video saved in playlists of two libraries is in both); S.lib 0 = all libraries
const videos = () => S.lib ? S.data.videos.filter(v => v.libraries.includes(S.lib)) : S.data.videos;
const byId = id => S.data.videos.find(v => v.video_id === id);
const libPlaylists = () => S.lib ? S.data.playlists.filter(p => p.library_id === S.lib) : S.data.playlists;
const libName = id => (S.data.libraries.find(l => l.id === id) || {}).name || '';
const isSingle = id => /^_single(-\d+)?$/.test(id);
// The sample library (sample_library.py): made-up videos whose ids start with "sample-"; nothing to play or open on YouTube
const isSample = id => typeof id === 'string' && id.startsWith('sample-');
const sampleLib = () => (S.data.libraries || []).find(l => l.sample)?.id || 0;
const inSample = () => !!S.lib && S.lib === sampleLib();
const isChannel = id => /^_channel-UC[\w-]{22}$/.test(id);   // storage.channel_source: a followed channel's videos
const FALLBACK = () => S.data.fallback_category;
const playlistName = id => (S.data.playlists.find(p => p.id === id) || {}).title || id;
const srcEntry = (v, src) => v.sources.find(s => s.id === src);
const isGone = (v, src) => src ? !!srcEntry(v, src)?.removed : (!v.in_source && v.sources.length > 0);
function orderKey(v, src) {
  if (src) return srcEntry(v, src)?.position ?? 1e9;
  const order = S.data.playlists.map(p => p.id);
  const first = v.sources.find(s => !s.removed) || v.sources[0];
  if (!first) return 1e12;
  return Math.max(0, order.indexOf(first.id)) * 1e6 + (first.position ?? 0);
}
function sortList(list, sort, src) {
  const by = {
    order: (a, b) => orderKey(a, src) - orderKey(b, src),
    score: (a, b) => (b.rating?.score ?? -1) - (a.rating?.score ?? -1) || orderKey(a, src) - orderKey(b, src),
    shortest: (a, b) => (a.duration_seconds || 1e9) - (b.duration_seconds || 1e9),
    longest: (a, b) => (b.duration_seconds || 0) - (a.duration_seconds || 0),
    title: (a, b) => a.title.localeCompare(b.title),
    channel: (a, b) => (a.channel || '').localeCompare(b.channel || ''),
  }[sort];
  return by ? [...list].sort(by) : list;
}
function categoryNames() {
  const names = new Set([...Object.keys(S.data.taxonomy), ...videos().map(v => v.category)]);
  names.delete('Uncategorized');
  return [...names].sort((a, b) => (a === FALLBACK()) - (b === FALLBACK()) || a.localeCompare(b));
}
function queueUrls(list) {
  const ids = list.map(v => v.video_id).filter(id => !isSample(id)), out = [];
  for (let i = 0; i < ids.length; i += 50) out.push('https://www.youtube.com/watch_videos?video_ids=' + ids.slice(i, i + 50).map(encodeURIComponent).join(','));
  return out;
}
function playLinks(list, label = 'Play') {
  const todo = list.filter(v => !isDone(v));
  const urls = queueUrls(todo);
  if (!urls.length) return '';
  return `<details class="play-menu"><summary class="btn btn-dark btn-sm">▶ Play on YouTube</summary><div class="play-menu-links">${urls.map((u, i) =>
    `<a href="${esc(u)}" target="_blank" rel="noopener">Videos ${i * 50 + 1}–${Math.min((i + 1) * 50, todo.length)} (opens YouTube)</a>`).join('')}</div></details>`;
}
const statusIcon = s => s === 'completed'
  ? '<svg viewBox="0 0 20 20"><circle class="st-fill" cx="10" cy="10" r="8.5"/><path class="st-check" d="M6.5 10.2l2.4 2.4 4.6-5"/></svg>'
  : s === 'skipped'
    ? '<svg viewBox="0 0 20 20"><circle class="st-ring" cx="10" cy="10" r="8" stroke-dasharray="2.5 2.4"/><path class="st-skip" d="M7.2 7.2l5.6 5.6"/></svg>'
  : s === 'in_progress'
    ? '<svg viewBox="0 0 20 20"><circle class="st-ring" cx="10" cy="10" r="8"/><path class="st-half" d="M10 3.5a6.5 6.5 0 0 1 0 13z"/></svg>'
    : '<svg viewBox="0 0 20 20"><circle class="st-ring" cx="10" cy="10" r="8"/></svg>';

const VERDICT_LABEL = { watch: 'Watch', skim: 'Skim', skip: 'Skip' };
const thumb = v => isSample(v.video_id) ? '<span class="thumb thumb-sample">Sample</span>' : `<img class="thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(v.video_id)}/mqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'" onload="if (this.naturalWidth <= 120) this.style.visibility='hidden'">`;  // 120px = YouTube's "no thumbnail" placeholder
const badge = v => v.rating
  ? `<span class="vb vb-${v.rating.verdict}"><b>${v.rating.score.toFixed(1)}</b>${VERDICT_LABEL[v.rating.verdict]}</span>`
  : '<span class="vb vb-none">Not rated</span>';
const wantsTranscript = v => S.data.transcripts[v.category] !== false;
const needsDetails = v => wantsTranscript(v) && (!v.details || (v.details.status === 'failed' && v.details.tries < 3));
const clock = sec => { sec = Math.floor(sec || 0); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = String(sec % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

/* ---------------- routing & load ---------------- */
const route = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || '');
const routeParam = name => new URLSearchParams(location.hash.split('?')[1] || '').get(name);
async function load({ keepEdits = false } = {}) {
  if (!location.hash || location.hash === '#') location.replace('#/home');
  const dirty = keepEdits && (unsavedCategoryEdits() || unsavedGoalForm());
  try {
    S.data = await api(`/api/state?library=${S.lib}`);
    S.loads = (S.loads || 0) + 1;   // the weekly digest reloads after any change
    if (S.data.library !== S.lib) { S.lib = S.data.library; store.set('ytkb.lib', S.lib); }   // e.g. a deleted library
  } catch (e) {
    $('#view').innerHTML = `<div class="empty"><h2>The local server isn't running</h2>Start it with <code>python dashboard.py</code>, then reload this page.<p class="faint">${esc(e.message)}</p></div>`;
    return;
  }
  if (S.view.src && !S.data.playlists.some(p => p.id === S.view.src)) S.view.src = '';
  const ids = new Set(videos().map(v => v.video_id));
  for (const id of [...S.sel]) if (!ids.has(id)) S.sel.delete(id);
  if (dirty) { updateJob(); renderJobs(); toast('Updated in the background. Your unsaved edits are kept; save to see the update.'); return; }
  render();
  if (S.data.job.running || dueSoon(S.data.job)) pollJob();
}
// Waiting tasks that start as soon as their lane is free (not the ones waiting for the night queue's start time)
const dueSoon = job => (job.queue || []).some(t => !t.not_before);
function render() { renderBar(); renderView(); renderDrawer(); renderJobs(); renderAskPop(); }
function renderShortcutHelp() {
  const root = $('#shortcut-root');
  if (!S.shortcutsOpen) { root.innerHTML = ''; return; }
  root.innerHTML = `<div class="shortcut-scrim" data-act="shortcut-dismiss"><section class="shortcut-dialog" role="dialog" aria-modal="true" aria-labelledby="shortcut-title"><h2 id="shortcut-title">Keyboard shortcuts</h2>${shortcutTable()}<div class="actions" style="margin-top:16px"><button class="btn" data-act="shortcut-close">Close</button></div></section></div>`;
  root.querySelector('[data-act="shortcut-close"]')?.focus();
}
function refresh() { const y = scrollY; renderView(); scrollTo(0, y); }
function renderBar() {
  const r = route();
  const tab = r === 'settings' || r.startsWith('settings/') ? 'settings' : r === 'course' || r === 'path' ? 'courses' : r;
  $('#libpick').innerHTML = S.data.libraries.length > 1 || S.lib !== 1
    ? `<select data-change="lib" aria-label="Library" class="libsel">${S.data.libraries.map(l => `<option value="${l.id}" ${S.lib === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
        <option value="0" ${S.lib === 0 ? 'selected' : ''}>All libraries</option></select>` : '';
  $('#tabs').innerHTML = TABS.map(([k, l]) => `<a href="#/${k}" class="${tab === k ? 'on' : ''}"${tab === k ? ' aria-current="page"' : ''}>${l}</a>`).join('');
  { const on = $('#tabs a.on'), nav = $('#tabs'); if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - 8;
    const fade = () => nav.classList.toggle('has-left-overflow', nav.scrollLeft > 0);
    nav.onscroll = fade; fade(); }   // phone: keep the active tab in view and show hidden items to the left
  $('#gsearch-btn').classList.toggle('on', r === 'search');
  $('#settings-btn').classList.toggle('on', tab === 'settings');
  $('#help-btn').classList.toggle('on', r === 'help');
  for (const [btn, on] of [['#settings-btn', tab === 'settings'], ['#help-btn', r === 'help']]) {
    if (on) $(btn).setAttribute('aria-current', 'page'); else $(btn).removeAttribute('aria-current');
  }
}
const darkNow = () => S.theme === 'dark' || (S.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
function applyTheme() {
  if (S.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = S.theme;
  const b = $('#theme-btn'), dark = darkNow();
  if (b) {
    b.innerHTML = dark ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
    b.title = dark ? 'Switch to light mode' : 'Switch to dark mode'; b.setAttribute('aria-label', b.title);
  }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
function renderView() {
  const r = route(), v = $('#view');
  if (r === 'plan' || r === 'tools') { location.replace('#/home'); return; }
  if (r === 'triage') { S.view.sort = 'score'; S.view.status = 'todo'; S.view.verdict = ''; location.replace('#/'); return; }
  if (r === 'ai') { location.replace('#/settings/cloud'); return; }
  if (r === 'setup') { location.replace('#/help'); return; }
  if (r === 'home') {
    v.innerHTML = videos().length ? viewHome() : emptyState();
    if (!S.knowledge.list && !S.knowledge.loadingList) loadKnowledgeList();
  }
  else if (r === 'sources') { v.innerHTML = viewSources(); updateJob(); }
  else if (r === 'categories') { v.innerHTML = viewCategories(); updateJob(); }
  else if (r === 'settings' || r.startsWith('settings/')) {
    const section = r.split('/')[1] || 'general';
    const valid = SETTINGS_PAGES.some(([key]) => key === section) ? section : 'general';
    v.innerHTML = settingsNav(valid) + settingsContent(valid);
    if (['cloud', 'local', 'routing'].includes(valid)) updateJob();
    if (['local', 'cloud', 'routing'].includes(valid) && !S.local) loadLocal();
    if (valid === 'storage' && !S.storage) loadStorage();
  }
  else if (r === 'help') { v.innerHTML = '<div class="eyebrow">Help</div><h1 class="display">Help<em>setup, downloads and guide</em></h1>' + readinessCard() + viewSetup() + viewLogs() + `<section class="section"><h2 class="h">Keyboard shortcuts</h2>${shortcutTable()}</section>`; if (!S.guide) loadGuide(); }
  else if (r === 'ask') {
    const id = +routeParam('id') || null;
    if (id && !S.ask.thread.some(t => t.id === id) && !S.ask.busy) openAsk(id);
    if (!id && S.ask.thread.length && !S.ask.busy) S.ask.thread = [];
    v.innerHTML = viewAsk();
    if (!S.ask.hist) loadAskHistory();
    if (!S.ask.busy) $('#aq')?.focus({ preventScroll: true });
  }
  else if (r === 'knowledge') {
    const cat = routeParam('category');
    if ((S.knowledge.scope || null) !== routeParam('channel')) S.knowledge = { list: null, pages: {}, loadingList: false, loadingPage: null, scope: routeParam('channel') };
    if (cat) {
      v.innerHTML = viewKnowledgePage(cat);
      if (!S.knowledge.pages[cat] && S.knowledge.loadingPage !== cat) loadKnowledgePage(cat);
      if (!S.knowledge.list && !S.knowledge.loadingList) loadKnowledgeList();
    } else {
      v.innerHTML = viewKnowledgeList();
      if (!S.knowledge.list && !S.knowledge.loadingList) loadKnowledgeList();
    }
    updateJob();
  }
  else if (r === 'courses') { v.innerHTML = viewCourses(); updateJob(); }
  else if (r === 'course') {
    const id = routeParam('id');
    v.innerHTML = viewCourse(id);
    if (S.courses[id] === undefined) loadCourse(id);
  }
  else if (r === 'video') {
    const id = routeParam('id'), old = v.querySelector('.video-page'), html = viewVideo(id);
    if (old && old.dataset.id === id) {
      // Redrawn (status change, a task finished): keep the player playing; moving an iframe reloads it
      const t = document.createElement('div'); t.innerHTML = html;
      const embed = old.querySelector('.embed');
      [...old.children].forEach(c => c !== embed && c.remove());
      old.append(...[...t.firstElementChild.children].filter(c => !c.classList.contains('embed')));
    } else {
      S.drawerOpen = {};
      v.innerHTML = html;
      if (byId(id) && !isSample(id)) api('/api/videos/opened', { id }).catch(() => {});
    }
    if (byId(id)) { loadSummary(id); loadActivity(id); }
  }
  else if (r === 'path') {
    const id = routeParam('id');
    v.innerHTML = viewPath(id);
    if (S.paths[id] === undefined) loadPath(id);
  }
  else if (r === 'search') {
    const q = routeParam('q');
    if (q != null && q !== S.search.q) { S.search.q = q; S.search.res = null; S.search.limit = 50; }
    v.innerHTML = viewSearch(); renderSearchResults();
    if (S.search.q && !S.search.res) runSearch();
    else $('#sq')?.focus();
  }
  else { v.innerHTML = videos().length ? viewLibrary() : emptyState(); renderList(); }
  if (inSample() && !['settings', 'help'].some(x => r === x || r.startsWith(x + '/')) && !v.querySelector('.sample-banner')) v.insertAdjacentHTML('afterbegin', sampleBanner());
}
const sampleOffer = () => sampleLib()
  ? `<p class="note" style="margin-top:14px">Your sample library is still here. <button class="btn-text" data-act="sample-open">Open the sample library</button></p>`
  : `<div class="sample-offer"><p class="note">Not ready to add your own? Look around a sample library first: 8 made-up videos with ratings, summaries, search and answers. No sign-in or AI needed.</p>
      <button class="btn btn-sm" data-act="sample-load">Try the sample library</button></div>`;
const emptyState = () => route() === 'home' ? getStarted(true)
  : `<div class="empty"><h2>Your library is empty</h2><p>Add a playlist to start building your study library.</p><a class="btn btn-dark" href="#/sources">Add a playlist</a>${sampleOffer()}</div>`;
// "What can I do now?": what works already and the one next step for each thing that doesn't (GET /api/readiness
// for media features; the AI tasks come from S.data.ai.ready_for)
async function loadReadiness() {
  S.readiness = 'loading';
  try { S.readiness = await api('/api/readiness'); } catch (e) { S.readiness = { error: e.message }; }
  if (route() === 'help') refresh();
}
function readinessCard() {
  const R = S.readiness;
  if (R === undefined) loadReadiness();
  const head = `<div class="goal-head"><h2 class="h">What can I do now?</h2><span class="grow"></span>${R && R !== 'loading' ? '<button class="btn-text" data-act="readiness-refresh">Check again</button>' : ''}</div>`;
  if (!R || R === 'loading') return `<section class="section home-card" id="readiness">${head}<p class="note">Checking this computer…</p></section>`;
  if (R.error) return `<section class="section home-card" id="readiness">${head}<p class="note">Couldn't check: ${esc(R.error)}</p></section>`;
  const ai = S.data.ai.ready_for || {}, own = S.data.videos.filter(v => !isSample(v.video_id));
  const withText = own.filter(hasTranscript).length;
  const anAI = '<a href="#/settings/cloud">a free Gemini key</a> or <a href="#/settings/local">a model on this computer</a>';
  const items = [
    [true, 'Watch time, finish dates and goals', 'At any speed, from the minutes a day you set on Home.'],
    [true, 'Sorting into categories by keywords', 'Edit the categories and their words on the Categories page.'],
    [true, 'Statuses, notes and exports', 'Mark videos watched or skipped, write notes, export CSV, JSON or Markdown.'],
    [true, 'Search titles', 'Search (/) finds videos by title and by your notes.'],
    [own.length > 0 && withText > 0, 'Search inside what was said', withText ? `${withText} of ${plural(own.length, 'video')} have a transcript.` : own.length ? 'Fetch video details first (free, no sign-in): <a href="#/sources">Playlists → Video details</a>.' : 'Add a playlist, then fetch its video details.'],
    [!!ai.rate, 'AI ratings: Watch, Skim or Skip', ai.rate ? `With ${esc(S.data.ai.uses?.rate || '')}.` : `Needs an AI: ${anAI}.`],
    [!!ai.summarize, 'Summaries, weekly courses and knowledge pages', ai.summarize ? `With ${esc(S.data.ai.uses?.summarize || '')}.` : `Needs an AI: ${anAI}.`],
    [!!ai.ask, 'Ask your library, with cited moments', ai.ask ? `With ${esc(S.data.ai.uses?.ask || '')}.` : `Needs an AI: ${anAI}.`],
    [!!ai.categorize, 'Sorting with AI', ai.categorize ? 'Suggestions you accept or dismiss.' : `Needs an AI: ${anAI}.`],
    [R.embed.ready, 'Search by meaning (and better answers in Ask)', R.embed.ready ? `Index model: ${esc(R.embed.model)}.`
      : R.embed.provider === 'local' ? `Needs the embedding model ${esc(R.embed.model)} in Ollama: <a href="#/settings/local">Settings → Local AI → Meaning-based search</a>, or use Gemini or OpenAI for it in <a href="#/settings/routing">AI by task</a>.`
      : 'Check the key for the provider chosen in <a href="#/settings/routing">AI by task</a>.'],
    [R.transcribe.ready, 'Transcribe videos without captions', R.transcribe.ready ? (R.transcribe.provider === 'local' ? 'On this computer, free.' : `With ${esc(R.transcribe.provider)}.`)
      : `Needs Whisper on this computer (<code>bash setup/setup.sh --local-ai</code>${R.ffmpeg ? '' : ' and ffmpeg'}), or a cloud AI for Transcription in <a href="#/settings/routing">AI by task</a> (Groq is the cheapest).`],
    [R.slides.ready, 'Read slides and whiteboards', R.slides.ready ? (R.slides.provider === 'local' ? `With ${esc(R.slides.model)} on this computer.` : `With ${esc(R.slides.provider)}.`)
      : !R.ffmpeg ? 'Needs ffmpeg installed, then a model that reads images.'
      : `Needs an Ollama model that reads images${R.slides.model ? ` (${esc(R.slides.model)} doesn't)` : ''}: <a href="#/settings/local">Settings → Local AI</a>, or a cloud AI for Slide reading in <a href="#/settings/routing">AI by task</a>.`],
    [R.voice.ready, 'Speak your interests instead of typing', R.voice.ready ? 'Settings → About you.' : 'Needs Whisper on this computer: <code>bash setup/setup.sh --local-ai</code>.'],
  ];
  const works = items.filter(x => x[0]), needs = items.filter(x => !x[0]);
  const li = ([ok, title, text]) => `<li class="${ok ? 'done' : ''}"><span class="step-n" aria-hidden="true">${ok ? '✓' : '·'}</span><div><b>${title}</b><div class="note">${text}</div></div></li>`;
  return `<section class="section home-card" id="readiness">${head}
    <p class="note">${works.length} of ${items.length} things work on this computer now.${needs.length ? ' Each of the rest says the one step it needs.' : ''}</p>
    <h3 class="h readiness-h">Works now</h3><ol class="steps">${works.map(li).join('')}</ol>
    ${needs.length ? `<h3 class="h readiness-h">Needs one step</h3><ol class="steps">${needs.map(li).join('')}</ol>` : ''}
  </section>`;
}
const sampleBanner = () => `<div class="sample-banner" role="note"><b>Sample library.</b> Made-up videos to show what YourTube does: their ratings, summaries and answers were written by hand, not by an AI. Change anything you like; it doesn't touch your own library.
  <span class="sample-banner-acts"><button class="btn-text" data-act="sample-leave">Back to my library</button> <button class="btn-text" data-act="sample-remove">Remove the sample</button></span></div>`;
// Three steps for a new library: add a playlist, choose an AI, rate. Shown on Home until done or hidden.
function getStarted(empty = false) {
  const own = S.data.videos.filter(v => !isSample(v.video_id));
  const steps = [
    [S.data.playlists.some(p => p.library_id !== sampleLib()), 'Add a playlist', 'Paste a playlist link, or WL for Watch Later. YourTube only reads it.', '<a class="btn btn-sm btn-dark" href="#/sources">Add a playlist</a>'],
    [!!S.data.ai.ready_for?.rate, 'Choose an AI', 'A free Gemini key works, or a model on this computer. Ratings, summaries and Ask use it.', '<a class="btn btn-sm" href="#/settings/cloud">Choose an AI</a>'],
    [own.some(v => v.rating), 'Rate your videos', 'Each video gets Watch, Skim or Skip, with the reason and the parts worth your time.', own.length && S.data.ai.ready_for?.rate ? '<button class="btn btn-sm" data-act="rate-batch">Rate videos</button>' : ''],
  ];
  if (!empty && (steps.every(x => x[0]) || store.get('ytkb.getstarted.hidden'))) return '';
  const next = steps.findIndex(x => !x[0]);
  return `<section class="section home-card get-started">
    <div class="goal-head"><h2 class="h">${empty ? 'Welcome to YourTube' : 'Get started'}</h2><span class="grow"></span>${empty ? '' : '<button class="btn-text" data-act="getstarted-hide">Hide</button>'}</div>
    <ol class="steps">${steps.map(([done, title, text, act], i) => `<li class="${done ? 'done' : i === next ? 'next' : ''}">
      <span class="step-n" aria-hidden="true">${done ? '✓' : i + 1}</span>
      <div><b>${title}</b>${done ? ' <span class="faint">· done</span>' : ''}<div class="note">${text}</div></div>
      ${!done && i === next ? `<div>${act}</div>` : ''}</li>`).join('')}</ol>
    ${own.length ? '' : sampleOffer()}
    <p class="faint" style="font-size:12.5px;margin:12px 0 0"><a href="#/help">What works without an AI? →</a></p>
  </section>`;
}

/* ---------------- library ---------------- */
function statusFilter(v, status, src) {
  switch (status) {
    case 'todo': return !isDone(v);
    case 'in_progress': return v.status === 'in_progress';
    case 'completed': return v.status === 'completed';
    case 'skipped': return v.status === 'skipped';
    case 'gone': return isGone(v, src);
    case 'suggested': return !!v.suggestion;
    case 'transcript': return needsDetails(v);
    case 'has_transcript': return hasTranscript(v);
    case 'summarised': return isSummarised(v.video_id);
    case 'unsummarised': return hasTranscript(v) && !isSummarised(v.video_id);
    case 'unindexed': return !isIndexed(v.video_id);
    default: return true;
  }
}
function viewLibrary() {
  const { cat, src, status } = S.view;
  const inSrc = videos().filter(v => !src || srcEntry(v, src));
  const scope = inSrc.filter(v => !cat || v.category === cat);
  const st = stats(scope);
  const scopeName = [S.data.libraries.length > 1 ? (S.lib ? libName(S.lib) : 'All libraries') : '', src ? playlistName(src) : (libPlaylists().length > 1 ? 'All playlists' : (S.data.libraries.length > 1 ? '' : 'Library')), cat].filter(Boolean).join(' · ');
  const catCounts = {};
  for (const v of inSrc) if (statusFilter(v, status, src)) catCounts[v.category] = (catCounts[v.category] || 0) + 1;
  const viewCounts = Object.fromEntries(VIEWS.map(([k]) => [k, scope.filter(v => statusFilter(v, k, src)).length]));
  const pct = st.n ? Math.round((st.done / st.n) * 100) : 0;
  const cats = categoryNames().filter(c => catCounts[c] || c === cat);

  return `
  <section>
    <div class="eyebrow">${esc(scopeName)}</div>
    <h1 class="display num">${fmt(st.rem / S.speed)}<em>left at ${sx(S.speed)}</em></h1>
    <p class="lede">${st.left} of ${plural(st.n, 'video')} to go · ${fmt(st.rem)} at normal speed · ${pct}% done</p>
    <div class="progress"><i style="width:${st.n ? (st.done / st.n) * 100 : 0}%"></i><i style="width:${st.n ? (st.prog / st.n) * 100 : 0}%"></i></div>
  </section>

  <div class="lib">
    <aside class="rail">
      <div class="rail-group views">
        <h4>Show</h4>
        ${VIEWS.filter(([k]) => !OPTIONAL_VIEWS.includes(k) || viewCounts[k] || status === k).map(([k, l]) =>
          `<a href="#/" data-act="v-status" data-v="${k}" class="${status === k ? 'on' : ''}"><span class="lbl">${l}</span><span class="c">${viewCounts[k]}</span></a>`).join('')}
      </div>
      <div class="rail-group collapsible">
        <h4>Categories</h4>
        <a href="#/" data-act="v-cat" data-v="" class="${!cat ? 'on' : ''}"><span class="lbl">All categories</span></a>
        ${cats.map(c => `<a href="#/" data-act="v-cat" data-v="${esc(c)}" class="${cat === c ? 'on' : ''}" title="${esc(c)}"><span class="lbl">${esc(c)}</span><span class="c">${catCounts[c] || 0}</span></a>`).join('')}
      </div>
      ${libPlaylists().length > 1 || src ? `<div class="rail-group collapsible">
        <h4>Playlists</h4>
        <a href="#/" data-act="v-src" data-v="" class="${!src ? 'on' : ''}"><span class="lbl">All playlists</span></a>
        ${libPlaylists().map(p => `<a href="#/" data-act="v-src" data-v="${esc(p.id)}" class="${src === p.id ? 'on' : ''}"><span class="lbl">${esc(p.title)}</span><span class="c">${p.active_videos || 0}</span></a>`).join('')}
      </div>` : ''}
      <div class="rail-group rail-pick">
        <select data-change="v-cat" aria-label="Category"><option value="">All categories</option>
          ${categoryNames().map(c => `<option value="${esc(c)}" ${cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        ${libPlaylists().length > 1 ? `<select data-change="v-src" aria-label="Playlist"><option value="">All playlists</option>
          ${libPlaylists().map(p => `<option value="${esc(p.id)}" ${src === p.id ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select>` : ''}
      </div>
    </aside>
    <div>
      <div class="list-head">
        <label class="field-label" for="q">Search ${tip('Find videos by title, channel or notes.')}</label>
        <input type="search" id="q" placeholder="Titles, channels and notes" value="${esc(S.view.q)}" aria-label="Search">
        <label class="field-label" for="v-sort">Sort</label>
        <select id="v-sort" data-change="v-sort" aria-label="Sort">
          ${[['order', 'Playlist order'], ['score', 'AI score'], ['shortest', 'Shortest first'], ['longest', 'Longest first'], ['title', 'Title'], ['channel', 'Channel']]
            .map(([k, l]) => `<option value="${k}" ${S.view.sort === k ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div id="list"></div>
    </div>
  </div>`;
}
function renderList() {
  const box = $('#list');
  if (!box) return;
  const { status, src, cat, q, sort, verdict = '' } = S.view;
  let list = videos().filter(v => (!src || srcEntry(v, src)) && (!cat || v.category === cat) && statusFilter(v, status, src));
  if (q) {
    const needle = q.toLowerCase();
    list = list.filter(v => `${v.title} ${v.channel || ''} ${v.notes || ''}`.toLowerCase().includes(needle));
  }
  const scoped = list;
  if (verdict === 'unrated') list = list.filter(v => !v.rating);
  else if (verdict) list = list.filter(v => v.rating?.verdict === verdict);
  list = sortList(list, sort, src);
  S.visible = list;
  const st = stats(list);
  const plCount = src ? videos().filter(v => srcEntry(v, src)).length : 0;
  box.innerHTML = `
    ${q.trim().length >= 3 ? `<p class="hint" style="margin:10px 0 0"><a href="#/search?q=${encodeURIComponent(q.trim())}">Search inside transcripts, chapters and summaries for “${esc(q.trim())}” →</a></p>` : ''}
    ${S.sel.size ? selBar() : status === 'suggested' ? sugSum(list) : `<div class="list-sum"><span>Showing ${Math.min(S.limit, list.length)} of ${plural(list.length, 'video')} · ${fmt(st.rem / S.speed)} at ${sx(S.speed)}</span>
      <span class="play-links">${src && plCount >= 2 && plCount <= 50 ? `<button class="btn btn-sm" data-act="pl-path" data-id="${esc(src)}">Learning path</button>` : ''}${status === 'transcript' && list.length ? `<button class="btn btn-sm" data-act="details-these" data-ids="${esc(list.map(v => v.video_id).join(','))}" data-job-btn>Fetch these ${list.length}</button>` : ''}${list.length ? exportMenu() : ''}${playLinks(list)}</span></div>`}
    ${scoped.some(v => v.rating || (!v.rating && !isDone(v))) ? `<div class="verdict-bar">${scoped.some(v => v.rating) ? `<div class="chips">${[['', 'All'], ['watch', 'Watch'], ['skim', 'Skim'], ['skip', 'Skip'], ['unrated', 'Not rated']].map(([k, label]) => {
      const count = k === '' ? scoped.length : k === 'unrated' ? scoped.filter(v => !v.rating).length : scoped.filter(v => v.rating?.verdict === k).length;
      return `<button class="chip ${verdict === k ? 'on' : ''}" data-act="v-verdict" data-v="${k}">${label}<span class="c">${count}</span></button>`;
    }).join('')}</div>` : '<span></span>'}<div class="chips">
      ${scoped.filter(v => !v.rating && !isDone(v)).length ? `<button class="btn btn-sm" data-act="rate-filtered" data-ids="${esc(scoped.filter(v => !v.rating && !isDone(v)).map(v => v.video_id).join(','))}" data-job-btn>Rate ${scoped.filter(v => !v.rating && !isDone(v)).length} unrated</button>` : ''}
      ${scoped.some(v => v.status === 'unwatched' && v.rating?.verdict === 'skip') ? `<button class="btn btn-sm" data-act="accept-skips" data-ids="${esc(scoped.filter(v => v.status === 'unwatched' && v.rating?.verdict === 'skip').map(v => v.video_id).join(','))}">Skip the ${plural(scoped.filter(v => v.status === 'unwatched' && v.rating?.verdict === 'skip').length, 'AI skip')}</button>` : ''}
    </div></div>` : ''}
    ${S.statusUndo.length ? '<div class="chips" style="margin-top:10px"><button class="btn-text" data-act="status-undo">Undo last status change</button></div>' : ''}
    ${list.length ? `<ul class="rows ${S.sel.size ? 'selecting' : ''}">${list.slice(0, S.limit).map(row).join('')}</ul>`
      : `<div class="empty">Nothing here${q ? ' matches your search' : ''}.</div>`}
    ${list.length > S.limit ? `<div class="more"><button class="btn" data-act="more">Show ${Math.min(50, list.length - S.limit)} more</button></div>` : ''}`;
}
function row(v, extra = '') {
  if (typeof extra !== 'string') extra = '';   // .map(row) passes the index here
  const d = v.duration_seconds || 0, skim = v.rating?.verdict === 'skim' && !isDone(v) ? skimSeconds(v) : 0;
  if (!extra && v.rating?.reason && !isDone(v)) extra = `<div class="row-why" title="${esc(v.rating.reason)}">${esc(v.rating.reason)}</div>`;
  const meta = [esc(v.channel || 'Unknown channel'), S.view.cat ? '' : `<span class="cat-chip" title="${esc(v.category)}">${esc(v.category)}</span>`,
    isGone(v, S.view.src) ? '<span class="gone">no longer in playlist</span>' : '', v.notes ? 'has notes' : '',
    isSummarised(v.video_id) ? `<span class="sum-mark" title="Summarised: open it to read the summary instead of watching"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h7l3 3v8H3z M10 2.5v3h3 M5.5 8h5 M5.5 10.5h5"/></svg>summarised</span>` : '',
    hasTranscript(v) ? '<span class="tr-mark" title="Transcript ready: search, rate and summarise use it">transcript</span>' : '',
    isIndexed(v.video_id) ? '<span class="ix-mark" title="In the meaning index: found by meaning-based search and Ask">indexed</span>' : '']
    .filter(Boolean).join(' · ');
  return `<li class="row ${isDone(v) ? 'done' : ''} ${S.sel.has(v.video_id) ? 'is-sel' : ''}">
    <input type="checkbox" class="pick" data-act="pick" data-id="${esc(v.video_id)}" ${S.sel.has(v.video_id) ? 'checked' : ''} aria-label="Select">
    <button class="st" data-act="cycle" data-id="${esc(v.video_id)}" title="${STATUS_LABEL[v.status]}. Click to change." aria-label="Status: ${STATUS_LABEL[v.status]}">${statusIcon(v.status)}</button>
    <button class="thumb-btn" data-act="open" data-id="${esc(v.video_id)}" tabindex="-1" aria-hidden="true">${thumb(v)}</button>
    <div class="row-c"><button class="row-main" data-act="open" data-id="${esc(v.video_id)}"><span class="row-title">${esc(v.title)}</span><span class="row-meta">${v.rating ? badge(v) + ' ' : ''}${meta}</span></button>${extra}${sugLine(v)}</div>
    <span class="row-time">${skim ? `<span title="Only the parts worth watching">skim ${fmt(skim / S.speed)}</span><small>of ${fmt(d / S.speed)}</small>`
      : `${d ? fmt(d / S.speed) : '—'}${d && S.speed !== 1 ? `<small>${fmt(d)} at 1×</small>` : ''}`}</span>
  </li>`;
}
const pct = c => c == null ? '' : ` · ${Math.round(c * 100)}%`;
function sugLine(v) {
  const g = v.suggestion;
  if (!g) return '';
  return `<div class="sug">AI suggests <b>${esc(g.category)}</b><span class="faint">${pct(g.confidence)}</span>
    <button class="btn-text" data-act="sug-accept" data-id="${esc(v.video_id)}">Accept</button>
    <button class="btn-text" data-act="sug-dismiss" data-id="${esc(v.video_id)}">Dismiss</button></div>`;
}
function sugSum(list) {
  const sure = list.filter(v => (v.suggestion.confidence ?? 0) >= 0.8).length;
  return `<div class="list-sum"><span>${plural(list.length, 'suggestion')} to review. Nothing changes until you accept.</span>
    <span class="play-links">
      ${sure && sure < list.length ? `<button class="btn btn-sm" data-act="sug-accept-sure">Accept ${sure} at 80%+</button>` : ''}
      <button class="btn btn-dark btn-sm" data-act="sug-accept-list">Accept ${list.length === 1 ? '' : 'all '}${list.length}</button>
      <button class="btn btn-sm" data-act="sug-dismiss-list">Dismiss ${list.length === 1 ? '' : 'all'}</button></span></div>`;
}
function exportMenu() {
  const src = S.view.src ? `&playlist=${encodeURIComponent(S.view.src)}` : '';
  return `<details class="export"><summary class="btn btn-sm">Export</summary><div class="export-pop">
    <button class="btn-text" data-act="export-notes" data-scope="list">Notes for these ${plural(S.visible.length, 'video')} (Markdown .zip)</button>
    <a class="btn-text" href="/api/export?format=csv${src}" download>Spreadsheet (CSV)${S.view.src ? ', this playlist' : ', whole library'}</a>
    <a class="btn-text" href="/api/export?format=json${src}" download>Data (JSON)${S.view.src ? ', this playlist' : ', whole library'}</a>
  </div></details>`;
}
async function exportNotes(ids) {
  if (!ids.length) return;
  try {
    const r = await fetch('/api/export/markdown', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-YTKB': '1' }, body: JSON.stringify({ ids }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Export failed (${r.status})`);
    const name = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'yourtube_notes.zip';
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast(`Exported ${plural(ids.length, 'note')}`);
  } catch (e) { toast(e.message, true); }
}
function selBar() {
  const sel = videos().filter(v => S.sel.has(v.video_id));
  return `<div class="selbar">
    <strong>${S.sel.size} selected</strong>
    <button class="btn-text" data-act="bulk" data-status="completed">Mark watched</button>
    <button class="btn-text" data-act="bulk" data-status="in_progress">In progress</button>
    <button class="btn-text" data-act="bulk" data-status="skipped">Skip</button>
    <button class="btn-text" data-act="bulk" data-status="unwatched">Unwatched</button>
    <select data-change="bulk-cat" aria-label="Move to category"><option value="">Move to…</option>
      ${categoryNames().map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}<option value="__new">New category…</option></select>
    ${sel.some(v => v.suggestion) ? `<button class="btn-text" data-act="sug-accept-sel">Accept AI suggestions</button>` : ''}
    ${S.data.ai.ready_for.rate ? `<button class="btn-text" data-act="rate-sel" data-job-btn>Rate selected</button>` : ''}
    ${S.data.ai.ready_for.summarize ? `<button class="btn-text" data-act="summarize-sel" data-job-btn>Summarise selected</button>` : ''}
    ${S.sel.size >= 2 ? `<button class="btn-text" data-act="path-make">Make a learning path</button>` : ''}
    <button class="btn-text" data-act="goal-make">Make a goal</button>
    ${queueUrls(sel).map((u, i, a) => `<a class="btn-text" href="${esc(u)}" target="_blank" rel="noopener">Play${a.length > 1 ? ` ${i + 1}/${a.length}` : ''}</a>`).join('')}
    <span class="grow"></span>
    ${S.sel.size < S.visible.length ? `<button class="btn-text" data-act="sel-all">Select all ${S.visible.length}</button>` : ''}
    <button class="btn-text" data-act="export-notes" data-scope="sel">Export notes</button>
    <button class="btn-text" data-act="remove-sel" data-job-btn title="Delete these videos and everything YourTube keeps for them. Nothing changes on YouTube.">Remove from YourTube</button>
    <button class="btn-text" data-act="sel-clear">Clear</button>
  </div>`;
}

const SESSION_ORDERS = [['value', 'Best value'], ['order', 'Playlist order'], ['shortest', 'Shortest first'], ['longest', 'Longest first'], ['progress', 'Unfinished first']];
function sessionCard(session) {
  const { picked, used } = session, save = verdictSavings();
  const orderName = (SESSION_ORDERS.find(([k]) => k === S.session.order) || SESSION_ORDERS[0])[1];
  return `<section class="section home-card">
    <div class="goal-head"><h2 class="h">Today's session</h2><span class="grow"></span>
      <details class="sess-change" ${keepOpen('sess-change')}><summary>${S.session.mins} min · ${esc(S.session.cat || 'Any category')} · ${orderName}</summary>
        <div class="form-row" style="margin-top:10px">
          <label class="field">Minutes<input type="number" min="5" step="5" value="${S.session.mins}" data-change="s-mins" aria-label="Session minutes"></label>
          <label class="field">Category<select data-change="s-cat" aria-label="Category"><option value="">Any category</option>${categoryNames().map(c => `<option value="${esc(c)}" ${S.session.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          <label class="field">Order<select data-change="s-order" aria-label="Order">${SESSION_ORDERS.map(([k, l]) => `<option value="${k}" ${S.session.order === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        </div></details></div>
    ${save.seconds >= 60 ? `<p class="note sess-save">AI verdicts save you <b>${fmt(save.seconds / S.speed)}</b> of what is left${save.skips.length
      ? ` · <button class="btn-text" style="padding:0;height:auto" data-act="accept-skips" data-ids="${esc(save.skips.map(v => v.video_id).join(','))}">Skip the ${plural(save.skips.length, 'AI skip')}</button>` : ''}${S.statusUndo.length
      ? ` · <button class="btn-text" style="padding:0;height:auto" data-act="status-undo">Undo</button>` : ''}</p>` : ''}
    <div style="margin-top:12px"><div class="note">${plural(picked.length, 'video')} · ${fmt(used)} of ${S.session.mins}m</div><div class="meter"><i style="width:${Math.min(100, used / (S.session.mins * 60) * 100)}%"></i></div>
      ${picked.length ? `<ul class="rows">${picked.map(v => row(v, session.value ? sessionNote(v) : '')).join('')}</ul><div class="actions">${playLinks(picked)} <button class="btn btn-sm" data-act="session-done" data-ids="${esc(picked.map(v => v.video_id).join(','))}">Mark all watched</button></div>`
        : `<p class="note" style="margin-top:12px">${session.pool ? 'No single video fits. Try more minutes or a faster speed.' : 'Nothing left to watch here.'}</p>`}</div>
  </section>`;
}
function viewHome() {
  const p = S.plan, perDay = Math.max(5, p.mins) * 60, days = Math.min(7, Math.max(1, p.days));
  const finish = studyDays => {
    return studyFinish(studyDays, days);
  };
  const all = stats(videos()), allDays = Math.ceil(all.rem / S.speed / perDay);
  const session = buildSession();
  const inProgress = videos().filter(v => v.status === 'in_progress').slice(0, 5);
  const rated = videos().filter(v => v.rating);
  const picks = videos().filter(v => v.status === 'unwatched' && v.rating?.verdict === 'watch')
    .sort((a, b) => b.rating.score - a.rating.score).slice(0, 5);
  const suggestions = videos().filter(v => v.suggestion).length;
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const newFromChannels = videos().filter(v => v.status === 'unwatched'
    && (v.sources || []).some(s => isChannel(s.id) && !s.removed)
    && v.added_at && new Date(v.added_at.replace(' ', 'T') + 'Z').getTime() >= weekAgo)
    .sort((a, b) => new Date(b.added_at.replace(' ', 'T') + 'Z') - new Date(a.added_at.replace(' ', 'T') + 'Z')).slice(0, 5);
  const unrated = videos().filter(v => !v.rating && !isDone(v)).length;   // what Rate would rate
  const failedSync = S.data.job?.recent?.find(j => j.kind === 'sync' && !j.ok && !j.stopped && !j.dismissed);
  const knowledgeStale = Array.isArray(S.knowledge.list) ? S.knowledge.list.filter(c => c.page === 'stale').length : 0;
  const rows = categoryNames().map(c => ({ c, st: stats(videos().filter(v => v.category === c)) }))
    .filter(r => r.st.n).map(r => ({ ...r, sd: Math.ceil(r.st.rem / S.speed / perDay) })).sort((a, b) => a.st.rem - b.st.rem);
  return `
  <section>
    <div class="eyebrow">Home</div>
    <h1 class="display num">${allDays ? `${fmt(all.rem / S.speed)} left at ${sx(S.speed)}` : 'All watched'}<em>${allDays ? `done by ${finish(allDays)}` : ''}</em></h1>
    <div class="form-row" style="margin-top:18px">
      <label class="field">Minutes a day<input type="number" min="5" step="5" value="${p.mins}" data-change="p-mins" aria-label="Minutes a day"></label>
      <label class="field">Days a week<input type="number" min="1" max="7" value="${p.days}" data-change="p-days" aria-label="Days a week"></label>
      <label class="field">Speed<select data-change="speed" aria-label="Speed">${SPEEDS.map(x => `<option value="${x}" ${x === S.speed ? 'selected' : ''}>${sx(x)}</option>`).join('')}</select></label>
    </div>
  </section>

  ${inSample() ? '' : getStarted()}
  ${nextLessonCard(true)}
  ${sessionCard(session)}
  ${watchedCard()}
  ${goalsCard()}
  ${reviewCard()}
  ${digestCard()}

  <section class="section home-card"><h2 class="h">Continue watching</h2>
    ${inProgress.length ? `<ul class="rows">${inProgress.map(row).join('')}</ul>` : '<p class="note">Nothing in progress.</p>'}
  </section>

  ${newFromChannels.length ? `<section class="section home-card"><h2 class="h">New from followed channels</h2><ul class="rows">${newFromChannels.map(row).join('')}</ul></section>` : ''}

  <section class="section home-card"><h2 class="h">Top picks</h2>
    ${!rated.length ? `<p class="note">Rate your videos to get picks. <button class="btn-text" data-act="rate-batch">Rate videos</button></p>`
      : picks.length ? `<ul class="rows">${picks.map(row).join('')}</ul><a class="btn-text" href="#/" data-act="home-picks">See all →</a>`
        : '<p class="note">No unwatched Watch picks yet.</p>'}
  </section>

  <section class="section home-card"><h2 class="h">Needs you</h2>
    ${suggestions || unrated || failedSync || knowledgeStale || videos().some(v => v.category === FALLBACK()) ? `<ul class="rows" style="margin-top:10px">
      ${suggestions ? `<li><a href="#/" data-act="v-status" data-v="suggested">${plural(suggestions, 'AI suggestion')} to review →</a></li>` : ''}
      ${unrated ? `<li><button class="btn-text" data-act="rate-batch">${plural(unrated, 'video')} not rated yet · Rate</button></li>` : ''}
      ${failedSync ? '<li><a href="#/sources">Last sync failed →</a></li>' : ''}
      ${knowledgeStale ? `<li><a href="#/knowledge">${plural(knowledgeStale, 'knowledge page')} out of date →</a></li>` : ''}
      ${videos().filter(v => v.category === FALLBACK()).length ? `<li><a href="#/categories">${plural(videos().filter(v => v.category === FALLBACK()).length, 'unsorted video')} →</a></li>` : ''}
    </ul>` : '<p class="note">Nothing needs your attention.</p>'}
  </section>

  <section class="section home-card"><details ${innerWidth > 760 ? 'open' : ''}><summary class="h" style="cursor:pointer">Time by category</summary>
    <div class="tbl-wrap"><table class="tbl tbl-cards"><thead><tr><th>Category</th><th class="r">Left</th><th class="r">Time at ${sx(S.speed)}</th><th class="r">Study days</th><th class="r">Done by</th></tr></thead>
      <tbody>${rows.map(({ c, st, sd }) => `<tr><td data-label="Category"><a href="#/" data-act="v-cat" data-v="${esc(c)}">${esc(c)}</a></td><td class="r" data-label="Left">${st.left}</td><td class="r" data-label="Time at ${sx(S.speed)}">${fmt(st.rem / S.speed)}</td><td class="r" data-label="Study days">${sd || '–'}</td><td class="r" data-label="Done by">${finish(sd)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td data-label="Category">Everything</td><td class="r" data-label="Left">${all.left}</td><td class="r" data-label="Time at ${sx(S.speed)}">${fmt(all.rem / S.speed)}</td><td class="r" data-label="Study days">${allDays}</td><td class="r" data-label="Done by">${finish(allDays)}</td></tr></tfoot></table></div>
  </details></section>`;
}
/* ---------------- learning goals ---------------- */
// A goal covers its own videos plus every video of its categories in its library (worked out here, like metrics)
function goalVideos(g) {
  const ids = new Set(g.video_ids || []), cats = new Set(g.categories || []);
  return S.data.videos.filter(v => ids.has(v.video_id) || (cats.has(v.category) && v.libraries.includes(g.library_id)));
}
const goalDue = g => { if (!g.due) return null; const [y, m, d] = g.due.split('-').map(Number); return new Date(y, m - 1, d); };
// Progress and pace at Home's minutes a day, days a week and speed. state: done, open (no date), on-track, behind, late, overdue
function goalPlan(g) {
  const list = goalVideos(g), st = stats(list);
  const perDay = Math.max(5, S.plan.mins) * 60, days = Math.min(7, Math.max(1, S.plan.days));
  const left = st.rem / S.speed, studyDays = Math.ceil(left / perDay);
  const finish = studyDays ? finishDay(studyDays, days) : null, due = goalDue(g);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let state = 'open', need = 0;
  if (!st.left) state = 'done';
  else if (!left) state = 'unknown';   // only videos without a length are left
  else if (due && due < today) state = 'overdue';
  else if (due && finish <= due) state = 'on-track';
  else if (due) {
    // the fewest minutes a day (in steps of 5) that finish by the due date at the same days a week
    for (let m = Math.max(5, S.plan.mins) + 5; m <= 16 * 60 && !need; m += 5) if (finishDay(Math.ceil(left / (m * 60)), days) <= due) need = m;
    state = need ? 'behind' : 'late';
  }
  const pool = list.filter(v => !isDone(v));
  const next = sortList(pool, 'order').sort((a, b) => (b.status === 'in_progress') - (a.status === 'in_progress'))[0];
  const known = new Set(categoryNamesOf(g.library_id));
  return { list, st, left, finish, due, state, need, days, next, missing: (g.categories || []).filter(c => !known.has(c)) };
}
// Category names of one library as this page knows them: its videos' categories, plus the taxonomy when it is the one shown
function categoryNamesOf(lib) {
  const names = new Set(S.data.videos.filter(v => v.libraries.includes(lib)).map(v => v.category));
  if (S.lib === lib || (!S.lib && lib === 1)) Object.keys(S.data.taxonomy).forEach(n => names.add(n));
  return [...names];
}
function goalRow(g) {
  const P = goalPlan(g), { st } = P;
  const watched = st.total ? Math.round((st.total - st.rem) / st.total * 100) : 0;
  const dueText = P.due ? `due ${shortDate(P.due)}` : 'no due date';
  const status = {
    done: ['vb-watch', 'All watched'],
    unknown: ['vb-none', 'The videos left have no length yet, so no finish date'],
    open: ['vb-none', `Done by ${shortDate(P.finish)} at your pace`],
    'on-track': ['vb-watch', `On track: done by ${shortDate(P.finish)}`],
    behind: ['vb-skim', `Behind: done by ${P.finish && shortDate(P.finish)}. About ${P.need} min a day, ${P.days} days a week, makes ${P.due && shortDate(P.due)}`],
    late: ['vb-skip', `Behind: ${fmt(P.left)} left is more than the days before ${P.due && shortDate(P.due)} allow. Move the date or take videos out`],
    overdue: ['vb-skip', `Past the due date. ${fmt(P.left)} left: done by ${P.finish && shortDate(P.finish)} at your pace`],
  }[P.state];
  return `<li class="goal">
    <div class="goal-head"><strong>${esc(g.title)}</strong> <span class="faint">· ${dueText}${S.data.libraries.length > 1 && !S.lib ? ` · ${esc(libName(g.library_id))}` : ''}</span>
      <span class="grow"></span>
      <button class="btn-text" data-act="goal-edit" data-goal="${g.id}">Edit</button>
      <button class="btn-text" data-act="goal-reached" data-goal="${g.id}">Mark reached</button>
      <button class="btn-text" data-act="goal-delete" data-goal="${g.id}">Delete</button></div>
    <div class="note">${st.done} of ${plural(st.n, 'video')} watched · ${fmt(P.left)} left at ${sx(S.speed)}${st.unknown ? ` · ${plural(st.unknown, 'video')} without a length yet` : ''}</div>
    <div class="meter" role="img" aria-label="${watched}% watched"><i style="width:${watched}%"></i></div>
    <div><span class="vb ${status[0]}">${esc(status[1])}</span></div>
    ${P.missing.length ? `<p class="faint" style="font-size:12.5px;margin:6px 0 0">No longer a category here: ${P.missing.map(esc).join(', ')}. Edit the goal to pick others.</p>` : ''}
    ${!st.n ? '<p class="note" style="margin-top:8px">No videos yet. Edit the goal, or add videos to its categories.</p>' : ''}
    ${P.next ? `<div class="goal-next"><div class="faint" style="font-size:12.5px;margin-top:10px">Next</div><ul class="rows">${row(P.next)}</ul></div>` : ''}
  </li>`;
}
function goalForm() {
  const f = S.goalForm, g = f.id ? (S.data.goals || []).find(x => x.id === f.id) : null;
  const lib = g ? g.library_id : S.lib;
  const pickCats = !!lib && (!g || S.lib === g.library_id || (!S.lib && S.data.libraries.length === 1));
  const chosen = new Set(g ? g.categories : []);
  const cats = pickCats ? (S.lib ? categoryNames() : categoryNamesOf(lib).sort((a, b) => a.localeCompare(b))) : [];
  const count = c => S.data.videos.filter(v => v.category === c && v.libraries.includes(lib)).length;
  const ids = f.ids || [];
  return `<div class="goal-form">
    <h3 class="h" style="font-size:15px">${g ? 'Edit goal' : 'New goal'}</h3>
    <div class="form-row" style="margin-top:10px">
      <label class="field" style="flex:2 1 260px">Goal<input id="goal-title" maxlength="120" value="${esc(g ? g.title : '')}" data-old="${esc(g ? g.title : '')}" placeholder="e.g. Build an n8n agent"></label>
      <label class="field">Due date (optional)<input id="goal-due" type="date" value="${esc(g?.due || '')}" data-old="${esc(g?.due || '')}"></label>
    </div>
    ${pickCats ? `<fieldset class="goal-cats"><legend>Categories it covers ${tip('Every video in a ticked category counts, including ones added later by a sync.')}</legend>
        ${cats.length ? `<div class="goal-cat-list">${cats.map(c => `<label class="placement-opt"><input type="checkbox" name="goal-cat" value="${esc(c)}" ${chosen.has(c) ? 'checked' : ''}> ${esc(c)} <span class="faint">${count(c)}</span></label>`).join('')}</div>`
          : '<p class="note">This library has no categories yet.</p>'}</fieldset>`
      : `<p class="note">${g ? 'To change its categories, choose this goal\'s library at the top.' : 'Choose a library at the top to link categories, or select videos in the Library and click Make a goal.'}</p>`}
    ${ids.length ? `<label class="placement-opt" style="margin-top:10px"><input type="checkbox" id="goal-keep-videos" checked> Include the ${plural(ids.length, 'video')} picked in the Library</label>`
      : `<p class="faint" style="font-size:12.5px;margin:10px 0 0">To add single videos: select them in the Library, then Make a goal.</p>`}
    <div class="actions" style="margin-top:12px"><button class="btn btn-dark btn-sm" data-act="goal-save">${g ? 'Save goal' : 'Add goal'}</button> <button class="btn-text" data-act="goal-cancel">Cancel</button></div>
  </div>`;
}
function goalsCard() {
  const goals = S.data.goals || [], open = goals.filter(g => !g.reached_at), reached = goals.filter(g => g.reached_at);
  return `<section class="section home-card"><h2 class="h">Goals</h2>
    ${open.length ? `<ul class="rows goals">${open.map(goalRow).join('')}</ul>`
      : S.goalForm ? '' : '<p class="note">Set a target, like “Learn n8n by 15 Jan”: pick a date and the categories or videos it covers. Home then shows whether your pace gets you there and what to watch next.</p>'}
    ${S.goalForm ? goalForm() : '<div class="actions" style="margin-top:10px"><button class="btn btn-sm" data-act="goal-new">Add a goal</button></div>'}
    ${reached.length ? `<details style="margin-top:12px"><summary class="faint" style="cursor:pointer">${plural(reached.length, 'reached goal')}</summary><ul class="rows">${reached.map(g =>
      `<li class="goal-done">${esc(g.title)} <span class="faint">· reached ${g.reached_at ? shortDate(new Date(g.reached_at.replace(' ', 'T') + 'Z')) : ''}</span>
        <button class="btn-text" data-act="goal-reopen" data-goal="${g.id}">Reopen</button> <button class="btn-text" data-act="goal-delete" data-goal="${g.id}">Delete</button></li>`).join('')}</ul></details>` : ''}
  </section>`;
}
// Watched on YouTube: videos found in the YouTube history (POST /api/history/check), not marked watched here yet
const watchedElsewhere = () => (S.data.watched_elsewhere || []).map(byId).filter(v => v && !isDone(v) && !isSample(v.video_id)
  && (!S.lib || v.library === S.lib));
function historyCheckCard() {
  const n = watchedElsewhere().length;
  return `<section class="section card"><h2 class="h">Watched on YouTube</h2>
    <p class="note">Finds videos in your library that you already opened on YouTube, from the newest 300 in your YouTube watch history, using the sign-in chosen above. You confirm each one; nothing is marked by itself and nothing changes on YouTube.</p>
    <div class="actions" style="margin-top:10px"><button class="btn btn-sm" data-act="history-check" data-job-btn>Check my YouTube history</button>
      ${n ? `<a class="btn-text" href="#/home">${plural(n, 'video')} to confirm on Home →</a>` : ''}</div></section>`;
}
function watchedCard() {
  const list = watchedElsewhere();
  if (!list.length) return '';
  const shown = list.slice(0, 8);
  return `<section class="section home-card" id="watched-elsewhere"><h2 class="h">Watched on YouTube?</h2>
    <p class="note">${plural(list.length, 'video')} from your library ${list.length === 1 ? 'is' : 'are'} in your YouTube watch history. YouTube only says you opened ${list.length === 1 ? 'it' : 'them'}, not that you finished.</p>
    <ul class="rows">${shown.map(v => `<li class="watched-row"><button class="btn-text grow" data-act="open" data-id="${esc(v.video_id)}">${esc(v.title)}</button>
      <span class="faint">${fmt(v.duration_seconds)}</span>
      <button class="btn btn-sm" data-act="history-mark" data-id="${esc(v.video_id)}">Watched</button>
      <button class="btn-text" data-act="history-no" data-id="${esc(v.video_id)}">Not watched</button></li>`).join('')}</ul>
    ${list.length > shown.length ? `<p class="faint" style="font-size:12.5px">And ${plural(list.length - shown.length, 'more video')}.</p>` : ''}
    <div class="actions" style="margin-top:10px">${list.length > 1 ? `<button class="btn btn-sm btn-dark" data-act="history-mark-all">Mark all ${list.length} watched</button>
      <button class="btn-text" data-act="history-no-all">None of these</button>` : ''}</div></section>`;
}
// Weekly digest (GET /api/digest): the last 7 days, worked out on the server with Home's plan; also as Markdown
const digestQuery = () => `library=${S.lib || 0}&mins=${S.plan.mins}&days=${S.plan.days}&speed=${S.speed}`;
async function loadDigest(key) {
  S.digest = { key, loading: true };
  try { S.digest = { key, data: await api(`/api/digest?${digestQuery()}`) }; } catch (e) { S.digest = { key, error: e.message }; }
  if (route() === 'home') refresh();
}
function digestCard() {
  if (!videos().length) return '';
  const key = `${digestQuery()}&n=${S.loads}`;
  if (S.digest?.key !== key) loadDigest(key);   // sets the key at once, so a redraw doesn't fetch twice
  const d = S.digest?.data;
  const head = `<section class="section home-card" id="digest"><h2 class="h">This week${d ? ` <span class="faint" style="font-weight:400;font-size:13px">· ${shortDate(new Date(d.since + 'T00:00'))} to ${shortDate(new Date(d.until + 'T00:00'))}</span>` : ''}</h2>`;
  if (S.digest?.error) return head + `<p class="warn-text">${esc(S.digest.error)}</p></section>`;
  if (!d) return head + '<p class="faint">Loading…</p></section>';
  const stat = (n, label, sub) => `<div class="digest-stat"><b class="num">${n}</b><span>${label}</span><small class="faint">${sub}</small></div>`;
  const list = (title, vs) => vs.length ? `<details><summary class="faint" style="cursor:pointer">${title}</summary><ul class="rows">${vs.map(v =>
    `<li><button class="btn-text" style="height:auto;padding:2px 0;white-space:normal;text-align:left" data-act="open" data-id="${esc(v.video_id)}">${esc(v.title)}</button></li>`).join('')}</ul></details>` : '';
  return head + `<div class="digest-stats">
      ${stat(d.added.count, 'new', fmt(d.added.seconds))}
      ${stat(d.finished.count, 'finished', fmt(d.finished.seconds) + (d.skipped ? ` · ${d.skipped} skipped` : ''))}
      ${stat(fmt(d.left.seconds), 'left', d.left.finish ? `done by ${shortDate(new Date(d.left.finish + 'T00:00'))}` : 'all watched')}
    </div>
    ${list(`What you finished (${d.finished.count})`, d.finished.videos)}
    ${list(`New this week (${d.added.count})`, d.added.videos)}
    <div class="actions" style="margin-top:10px"><a class="btn btn-sm" href="/api/export/digest?${digestQuery()}" download>Download as Markdown</a></div>
  </section>`;
}
// Daily review: today's quiz questions from summaries of watched videos (storage.review_today), one at a time
function reviewCard() {
  const r = S.data.review;
  if (!r || !r.questions) return '';   // no watched video has a summary with questions yet
  const total = Math.min(r.per_day, r.done_today + r.items.length), it = r.items[0];
  const head = `<h2 class="h">Daily review${it ? ` <span class="faint" style="font-weight:400;font-size:13px">· question ${r.done_today + 1} of ${total}</span>` : ''}</h2>`;
  if (!it) return `<section class="section home-card" id="review">${head}<p class="note">${r.done_today
    ? `Done for today: ${plural(r.done_today, 'question')} answered. More tomorrow.`
    : 'Nothing to review today. Questions come back when they are due.'}</p></section>`;
  const shown = S.reviewShown === it.video_id + ':' + it.key;
  return `<section class="section home-card" id="review">${head}
    <p class="review-q">${esc(it.q)}</p>
    <p class="faint review-from">From <button class="btn-text" data-act="open" data-id="${esc(it.video_id)}">${esc(it.title)}</button>${it.new ? ' · new' : ''}</p>
    ${shown ? `<div class="review-a"><p>${esc(it.a)}</p>
        ${it.t != null ? `<button class="btn-text" data-act="play-at" data-id="${esc(it.video_id)}" data-t="${Math.floor(it.t)}">Watch the answer from ${clock(it.t)}</button>` : ''}</div>
      <div class="actions" style="margin-top:10px">
        <button class="btn btn-sm btn-dark" data-act="review-answer" data-knew="1">I knew it</button>
        <button class="btn btn-sm" data-act="review-answer" data-knew="0">Not yet</button></div>`
    : `<div class="actions" style="margin-top:10px"><button class="btn btn-sm" data-act="review-show">Show answer</button></div>`}
  </section>`;
}
// A goal form with typed changes: a background reload would wipe them
function unsavedGoalForm() {
  if (route() !== 'home' || !S.goalForm) return false;
  return ['#goal-title', '#goal-due'].some(sel => { const el = $(sel); return el && el.value !== el.dataset.old; });
}
// Time a video asks of you: a skim counts only its parts worth watching
const skimSeconds = v => (v.rating?.skim || []).reduce((t, r) => t + Math.max(0, r.end - r.start), 0);
const spendSeconds = v => v.rating?.verdict === 'skim' && skimSeconds(v) ? skimSeconds(v) : v.duration_seconds || 0;
// Best value: goal videos, then unfinished ones, then watch verdicts, then skims (only their parts), then unrated;
// AI skips are left out. The other orders keep the whole length of every video.
function buildSession() {
  const s = S.session, value = s.order === 'value';
  let pool = videos().filter(v => !isDone(v) && v.duration_seconds > 0 && (!s.cat || v.category === s.cat));
  if (value) {
    const goalIds = new Set((S.data.goals || []).filter(g => !g.reached_at).flatMap(g => goalVideos(g).map(v => v.video_id)));
    const rank = v => goalIds.has(v.video_id) ? 0 : v.status === 'in_progress' ? 1 : v.rating?.verdict === 'watch' ? 2 : v.rating?.verdict === 'skim' ? 3 : 4;
    pool = pool.filter(v => v.rating?.verdict !== 'skip' || rank(v) < 2)
      .sort((a, b) => rank(a) - rank(b) || (b.rating?.score ?? -1) - (a.rating?.score ?? -1));
  } else pool = s.order === 'progress'
    ? sortList(pool, 'order').sort((a, b) => (b.status === 'in_progress') - (a.status === 'in_progress'))
    : sortList(pool, s.order);
  const budget = Math.max(5, s.mins) * 60;
  let used = 0;
  const picked = [];
  for (const v of pool) {
    const t = (value ? spendSeconds(v) : v.duration_seconds) / S.speed;
    if (used + t <= budget) { picked.push(v); used += t; }
  }
  return { picked, pool: pool.length, used, value };
}
// What to do with a session video: skim its parts (each one plays from its start) or watch it, and why
function sessionNote(v) {
  const r = v.rating;
  if (!r) return '<div class="sess-note faint">Not rated yet</div>';
  const parts = r.verdict === 'skim' && skimSeconds(v);
  return `<div class="sess-note">${parts ? `<b>Skim</b> ${r.skim.map(x => `<button class="time-link" data-act="play-at" data-id="${esc(v.video_id)}" data-t="${x.start}">${clock(x.start)}–${clock(x.end)}</button>`).join(' ')}
    <span class="faint">(${fmt(skimSeconds(v) / S.speed)} of ${fmt(v.duration_seconds / S.speed)})</span>` : `<b>${v.status === 'in_progress' ? 'Continue' : r.verdict === 'skip' ? 'In your goal' : 'Watch'}</b>`} · ${esc(r.reason)}</div>`;
}
// Time the AI verdicts save on what is left: skipped videos, and the cut parts of skims
function verdictSavings() {
  const left = videos().filter(v => !isDone(v) && v.rating);
  const skips = left.filter(v => v.status === 'unwatched' && v.rating.verdict === 'skip');
  const cut = left.filter(v => v.rating.verdict === 'skim' && skimSeconds(v)).reduce((t, v) => t + (v.duration_seconds || 0) - skimSeconds(v), 0);
  return { seconds: skips.reduce((t, v) => t + (v.duration_seconds || 0), 0) + cut, skips };
}

async function setStatuses(ids, status) {
  const prev = ids.map(id => [id, byId(id)?.status]).filter(([, st]) => st);
  S.statusUndo.push(prev);
  await update(ids, { status });
}
async function statusUndo() {
  const last = S.statusUndo.pop();
  if (!last) return;
  const by = {};
  for (const [id, st] of last) (by[st] = by[st] || []).push(id);
  for (const [st, ids] of Object.entries(by)) await update(ids, { status: st });
  toast('Undone');
}
const isSummarised = id => (S.data.summarised || []).includes(id);
const isIndexed = id => (S.data.indexed || []).includes(id);
const hasTranscript = v => (v.details?.sources || []).length > 0;   // transcript_segments saved (captions or local)
// Bulk Rate/Summarise of a selection: leave out videos that already have one (said in the run's confirm),
// or ask before redoing them when all of them have one. Returns { ids, note } or null when cancelled.
function newOnly(ids, has, what, again) {
  const fresh = ids.filter(id => !has(id)), n = ids.length - fresh.length;
  if (!n) return { ids, note: '' };
  if (!fresh.length) return confirm(`${n === 1 ? 'The selected video is' : `All ${n} selected videos are`} already ${what}. ${again} again?`) ? { ids, note: '' } : null;
  return { ids: fresh, note: `${plural(n, 'selected video')} already ${what} ${n === 1 ? 'is' : 'are'} left out. To redo ${n === 1 ? 'it' : 'them'}, select only ${n === 1 ? 'it' : 'those'}.\n\n` };
}
async function startRate(ids, note = '') {
  if (!ids && S.lib) ids = videos().filter(v => !isDone(v) && !v.rating).map(v => v.video_id);   // only this library
  if (ids && !ids.length) { toast('Nothing to rate in this library'); return; }
  try {
    const est = await api('/api/rate/estimate', ids ? { ids } : {});
    if (!est.videos) { toast('Nothing to rate'); return; }
    if (!ids || ids.length > 1 || note) {
      const cost = est.cost === 0 ? 'free (local model)' : est.cost == null ? 'cost unknown for this model' : `about $${est.cost < 0.01 ? '0.01 or less' : est.cost.toFixed(2)}`;
      if (!confirm(`${note}Rate ${plural(est.videos, 'video')} with ${est.uses}?\n\n${est.with_transcript} with transcripts, ${est.videos - est.with_transcript} from title only.\n≈ ${Math.round(est.tokens_in / 1000)}k tokens in, ${cost}.`)) return;
    }
    await queued(await api('/api/rate', ids ? { ids } : {}), ids?.length === 1 ? 'Rating' : 'Rating run');
  } catch (e) { toast(e.message, true); }
}
async function startSummary(ids, note = '') {
  if (!ids?.length) { toast('Select at least one video', true); return; }
  try {
    const batches = [];
    for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
    const estimates = await Promise.all(batches.map(batch => api('/api/summarize/estimate', { ids: batch })));
    const count = estimates.reduce((n, e) => n + (e.videos || 0), 0);
    if (!count) { toast('Nothing to summarise'); return; }
    if (count > 1 || note) {
      const sum = estimates.reduce((n, e) => n + (e.cost || 0), 0);
      const unknown = estimates.some(e => e.cost == null);
      const cost = unknown ? 'cost unknown for this model' : sum === 0 ? 'free (local model)' : `about $${sum < 0.01 ? '0.01 or less' : sum.toFixed(2)}`;
      const uses = [...new Set(estimates.map(e => e.uses).filter(Boolean))].join(', ');
      if (!confirm(`${note}Summarise ${plural(count, 'video')} with ${uses}?\n\n≈ ${cost}. Local models take about 1–2 minutes per video.`)) return;
    }
    for (const batch of batches) await queued(await api('/api/summarize', { ids: batch }), batch.length === 1 ? 'Summarising' : 'Summaries');
  } catch (e) { toast(e.message, true); }
}
function playAt(id, t) {
  if (!byId(id)) return toast('This video was removed from YourTube with its playlist', true);   // old answers can cite it
  if (route() === 'video' && routeParam('id') !== id) { location.hash = `#/video?id=${encodeURIComponent(id)}${t ? `&t=${t | 0}` : ''}`; return; }
  openDrawer(id); if (t) seek(t);
}

// Sync tasks are labelled "Sync <url>" (dashboard /api/ingest)
const isSyncOf = (j, p) => j?.kind === 'sync' && [`Sync ${p.original_url}`, `Sync ${p.id}`].includes(j.label || '') || (j?.kind === 'sync' && (j.label || '').includes(`list=${p.id}`));
// Synced, and its latest sync didn't fail: then the button can say what a re-read does
function isPlaylistSynced(p) {
  const job = S.data?.job;
  if (!p.updated_at) return false;
  const last = (job?.recent || []).find(j => isSyncOf(j, p));
  return !(last && !last.ok && !last.stopped);
}

/* ---------------- playlists ---------------- */
function viewSources() {
  const g = S.ingest, job = S.data.job, pls = libPlaylists(), many = S.data.libraries.length > 1;
  const winChromium = S.data.platform === 'win32' && /^(chrome|chromium|edge|brave)$/.test(g.access);
  return `
  <section>
    <div class="eyebrow">Playlists</div>
    <h1 class="display">${plural(pls.length, 'playlist')}<em>${plural(videos().length, 'video')} in your library</em></h1>
    <p class="lede">Add playlists to your library and keep them in sync with YouTube.</p>
    <div class="policy">
      <div><b>Read-only ${tip('YourTube never adds, removes or reorders videos on YouTube.')}</b></div>
      <div><b>Multiple playlists ${tip('A video saved in two playlists appears once in your library and keeps one status.')}</b></div>
      <div><b>Removed videos ${tip('A removed video stays here as “no longer in playlist” until you mark it watched.')}</b></div>
    </div>
  </section>

  <section class="section card">
    <h2 class="h">Add or sync a playlist</h2>
    <div class="form-grid">
      <div><label class="field-label" for="i-url">Playlist or video link</label>
        <input id="i-url" type="text" data-input="i-url" value="${esc(g.url)}" placeholder="youtube.com/playlist?list=…, WL for Watch Later, or a single video link" style="width:100%"></div>
      <div><label class="field-label" for="i-access">Sign-in</label>
        <select id="i-access" data-change="i-access" style="width:100%">
          ${[...BROWSERS, ['public', 'None (public or unlisted)'], ['cookies', 'cookies.txt file']]
            .map(([k, l]) => `<option value="${k}" ${g.access === k ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>
      <div style="align-self:end"><button class="btn btn-dark" id="run" data-act="ingest">Sync</button></div>
    </div>
    ${many ? `<div style="margin-top:12px;max-width:320px"><label class="field-label" for="i-lib">Add new playlists and videos to</label>
      <select id="i-lib" data-change="i-lib" style="width:100%">${S.data.libraries.map(l => `<option value="${l.id}" ${(g.lib || S.lib || 1) === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>` : ''}
    ${g.access === 'cookies' ? `<div style="margin-top:12px"><label class="field-label" for="i-cookies">Path to cookies.txt</label>
      <input id="i-cookies" type="text" data-input="i-cookies" value="${esc(g.cookies)}" placeholder="C:\\Users\\you\\cookies.txt" style="width:100%"></div>` : ''}
    <p class="hint">${winChromium
      ? '<span class="warn-text">On Windows, Chrome-based browsers usually block reading their login.</span> If the sync fails, use Firefox or a cookies.txt export.'
      : `Sign-in help ${tip('Private playlists and Watch Later need a sign-in. Detect tries each browser signed in to YouTube until one can read the playlist. The Sync button on a playlist row syncs that playlist again with the sign-in it last used; to add another playlist, paste its link above. Syncing again keeps statuses, notes and categories.')}`}
      ${S.data.ai.ready_for.categorize && S.data.ai.auto_after_sync ? '<br>After each sync, the AI suggests categories for new unsorted videos.' : ''}</p>
    ${syncFailureCard(job)}
    <div id="job"></div>
  </section>

  ${viewDetailsCard()}
  ${historyCheckCard()}

  <section class="section">
    <h2 class="h">Your playlists</h2>
    ${pls.length ? `<div class="tbl-wrap"><table class="tbl tbl-cards">
      <thead><tr><th>Playlist</th>${many ? '<th>Library</th>' : ''}<th class="r">Videos</th><th class="r">Watch time</th><th>Last synced</th><th></th></tr></thead>
      <tbody>${pls.map(p => {
        const synced = isPlaylistSynced(p);
        const syncBtn = p.id === '_sample' ? '<span class="faint" style="font-size:12.5px">Made-up videos: nothing to sync</span>'
          : isSingle(p.id)
          ? '<span class="faint" style="font-size:12.5px">Videos added by link</span>'
          : isChannel(p.id) ? '<span class="faint" style="font-size:12.5px">Followed channel: new uploads come in by themselves</span>'
          : synced
          ? `<button class="btn btn-sm" data-act="resync" data-id="${esc(p.id)}" title="Reads the playlist again: adds new videos, flags removed ones. Nothing changes on YouTube.">Check for new videos</button>`
          : `<button class="btn btn-sm" data-act="resync" data-id="${esc(p.id)}">Sync</button>`;
        const syncCell = `<td class="muted" data-label="Last synced"${p.updated_at ? ` title="${esc(fmtFullDate(p.updated_at))}"` : ''}>${p.updated_at ? esc(fmtRelTime(p.updated_at)) : '—'}</td>`;
        const archived = !!p.archived_at && p.unfinished_videos === 0;
        const finished = (p.active_videos || 0) > 0 && p.unfinished_videos === 0;
        const cleanupStatus = archived ? `<div class="faint" style="font-size:12.5px">Archived ${esc(fmtFullDate(p.archived_at))}</div>`
          : finished ? '<div class="faint" style="font-size:12.5px">All watched</div>' : '';
        return `<tr>
        <td data-label="Playlist"><a href="#/" data-act="v-src" data-v="${esc(p.id)}" style="font-weight:500">${esc(p.title)}</a>
          ${cleanupStatus}
          ${p.access?.startsWith('browser:') ? `<div class="faint" style="font-size:12px">with your ${esc(p.access.slice(8).replace(/\b\w/g, c => c.toUpperCase()))} login</div>` : p.access === 'cookies' ? '<div class="faint" style="font-size:12px">with cookies.txt</div>' : ''}
          ${p.removed_videos ? `<div class="faint" style="font-size:12.5px">${p.removed_videos} removed on YouTube, kept in library</div>` : ''}</td>
        ${many ? p.id === '_sample' ? `<td data-label="Library">${esc(libName(p.library_id))}</td>` : `<td data-label="Library"><select data-change="pl-lib" data-id="${esc(p.id)}" aria-label="Library for ${esc(p.title)}" style="max-width:160px">
          ${S.data.libraries.filter(l => !l.sample).map(l => `<option value="${l.id}" ${p.library_id === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></td>` : ''}
        <td class="r" data-label="Videos">${p.active_videos || 0}</td>
        <td class="r" data-label="Watch time">${fmt(p.duration_seconds)}</td>
        ${syncCell}
        <td class="r" data-label="Actions" style="white-space:nowrap">${syncBtn}
          ${(p.active_videos || 0) >= 2 && p.active_videos <= 50 ? `<button class="btn-text" data-act="pl-path" data-id="${esc(p.id)}" title="Turn this playlist into a learning path">Learning path</button>` : ''}
          ${isChannel(p.id) ? `<a class="btn-text" href="https://www.youtube.com/channel/${encodeURIComponent(p.id.slice(9))}" target="_blank" rel="noopener">YouTube ↗</a>`
            : /^[\w-]+$/.test(p.id) && !isSingle(p.id) && p.id !== '_sample' ? `<a class="btn-text" href="https://www.youtube.com/playlist?list=${encodeURIComponent(p.id)}" target="_blank" rel="noopener">YouTube ↗</a>` : ''}
          ${finished && !archived && p.id !== '_sample' ? `<button class="btn-text" data-act="pl-archive" data-id="${esc(p.id)}" data-job-btn title="Keeps titles, status, notes, ratings and summaries; deletes transcripts, slide pictures and search data to free storage. Nothing changes on YouTube.">Archive</button>` : ''}
          ${p.id === '_sample' ? '<button class="btn-text" data-act="sample-remove">Remove the sample</button>'
            : `<button class="btn-text" data-act="pl-remove" data-id="${esc(p.id)}" data-job-btn aria-label="${archived ? 'Remove completely' : 'Remove'} ${esc(p.title)} from YourTube">${archived ? 'Remove completely' : 'Remove'}</button>`}</td>
      </tr>`;
      }).join('')}</tbody></table></div>` : `<p class="note">${S.lib && S.data.playlists.length ? `No playlists in ${esc(libName(S.lib))} yet. Add one above, or move one here from another library.` : 'No playlists yet. Add one above.'}</p>`}
  </section>
  ${viewChannels()}
  ${viewLibraries()}`;
}
// Followed channels (dashboard._check_channels): their new uploads come in by themselves and are processed per CHANNEL_AUTO
const CHANNEL_AUTO = [['summarize', 'Rate and summarise'], ['rate', 'Rate'], ['details', 'Fetch details only'], ['add', 'Just add']];
async function loadChannels() {
  S.channels = 'loading';
  try { S.channels = await api('/api/channels'); } catch (e) { S.channels = { error: e.message, channels: [] }; }
  if (['sources', 'knowledge'].includes(route())) refresh();
  if (S.drawer) renderDrawer();
}
// By channel ID when the video has one (a renamed channel still matches), else by name
const followedChannel = v => Array.isArray(S.channels?.channels) &&
  S.channels.channels.some(c => v.channel_id ? c.id === v.channel_id : c.title === v.channel);
function viewChannels() {
  const C = S.channels;
  if (C === undefined) loadChannels();
  const head = `<h2 class="h">Followed channels</h2>`;
  if (!C || C === 'loading') return `<section class="section card">${head}<p class="note">Loading…</p></section>`;
  const auto = (value, attrs) => `<select ${attrs} style="width:100%">${CHANNEL_AUTO.map(([k, l]) => `<option value="${k}" ${value === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const list = C.channels.length ? `<div class="tbl-wrap"><table class="tbl tbl-cards">
    <thead><tr><th>Channel</th><th class="r">Videos</th><th>New videos</th><th>Last checked</th><th></th></tr></thead>
    <tbody>${C.channels.map(c => `<tr><td data-label="Name"><a href="https://www.youtube.com/channel/${encodeURIComponent(c.id)}" target="_blank" rel="noopener">${esc(c.title)} ↗</a>
        ${c.last_error ? `<div class="faint" style="font-size:12px;color:var(--skip)">Last check failed: ${esc(c.last_error.slice(0, 120))}</div>` : ''}</td>
      <td class="r" data-label="Videos">${c.videos}</td>
      <td data-label="New videos">${auto(c.auto, `data-change="channel-auto" data-id="${esc(c.id)}" aria-label="What happens to new videos from ${esc(c.title)}"`)}</td>
      <td class="muted" data-label="Last checked">${c.last_checked ? esc(fmtRelTime(c.last_checked)) : 'Not yet'}</td>
      <td data-label="Actions"><span style="display:inline-flex;gap:10px;flex-wrap:wrap">
        <button class="btn-text" data-act="channel-import" data-id="${esc(c.id)}" data-title="${esc(c.title)}" data-job-btn title="Add all of its past videos and summarise them for its knowledge pages">Import all</button>
        ${c.videos ? `<a class="btn-text" href="#/knowledge?channel=${encodeURIComponent(c.id)}">Knowledge</a>
        <button class="btn-text" data-act="channel-ask" data-id="${esc(c.id)}">Ask</button>` : ''}
        <button class="btn-text" data-act="channel-unfollow" data-id="${esc(c.id)}" data-title="${esc(c.title)}">Unfollow</button></span></td></tr>`).join('')}</tbody></table></div>`
    : `<p class="note">No channels yet. Follow one below, or open a video and click Follow channel.</p>`;
  return `<section class="section card">${head}
    <p class="note">New uploads from these channels are added to your library by themselves${tip('Every few hours while the dashboard runs, YourTube reads the newest uploads of each channel (anonymously) and adds the new ones to a source named after the channel, then fetches their details and rates or summarises them as chosen. The videos already there when you follow are not added. Unfollowing keeps the videos.')}</p>
    ${list}
    ${(C.suggestions || []).length ? `<h3 style="font-size:14px;margin:18px 0 0">Suggested from what you watch</h3>
    <div class="tbl-wrap"><table class="tbl tbl-cards"><tbody>${C.suggestions.map(s => `<tr>
      <td data-label="Channel">${esc(s.channel)}<div class="faint" style="font-size:12px">${s.watched} watched of ${s.total} in your library</div></td>
      <td data-label="Actions" class="r"><span style="display:inline-flex;gap:10px;flex-wrap:wrap">
        <button class="btn-text" data-act="channel-follow" data-value="${esc(s.video_id)}" data-job-btn title="Add this channel's new uploads to your library by themselves">Follow</button>
        <button class="btn-text" data-act="channel-hide" data-name="${esc(s.channel)}">Not interested</button></span></td></tr>`).join('')}</tbody></table></div>
    <p class="hint">Channels with at least 3 videos you watched or are watching. Follow uses the New videos choice below.</p>` : ''}
    <div class="route" style="margin-top:14px"><label class="field-label" style="margin:0" for="ch-value">Follow</label>
      <input type="text" id="ch-value" placeholder="Channel link, @handle or a video link" style="width:100%"></div>
    <div class="route"><label class="field-label" style="margin:0" for="ch-auto">New videos</label>${auto('summarize', 'id="ch-auto"')}</div>
    <div class="actions"><button class="btn btn-sm btn-dark" data-act="channel-follow" data-job-btn>Follow</button></div>
    <div class="route" style="margin-top:14px"><label class="field-label" style="margin:0" for="ch-hours">Check every</label>
      <select id="ch-hours" data-change="channel-hours" style="width:100%">${C.hour_choices.map(h => `<option value="${h}" ${h === C.hours ? 'selected' : ''}>${h} hour${h === 1 ? '' : 's'}</option>`).join('')}</select></div>
    <p class="hint">${C.next_check ? `Next check ${esc(atTime(C.next_check))}. ` : ''}Checks run only while the dashboard runs (for example as a background service).
      ${C.channels.length ? '<button class="btn-text" style="height:auto;padding:0" data-act="channel-check" data-job-btn>Check now</button>' : ''}</p>
  </section>`;
}
function viewLibraries() {
  const libs = S.data.libraries;
  return `<section class="section card">
    <h2 class="h">Libraries</h2>
    <p class="note">Libraries ${tip('Separate areas such as Tech, Health and Personal. Each has its own playlists, categories, rating interests, time left and answers. Switch libraries at the top.')}</p>
    ${libs.map(l => `<div class="prov"><div style="display:flex;gap:8px;align-items:center;min-width:0">
        <input type="text" value="${esc(l.name)}" data-change="lib-rename" data-lib="${l.id}" aria-label="Library name" style="max-width:220px">
        <span class="faint" style="font-size:12.5px">${plural(l.playlists, 'playlist')}</span></div>
      ${l.id === 1 ? '<span class="faint" style="font-size:12.5px">First library</span>' : `<button class="btn-text" data-act="lib-delete" data-lib="${l.id}" ${l.playlists ? 'disabled title="Move its playlists to another library first"' : ''}>Delete</button>`}</div>`).join('')}
    <div class="actions"><input type="text" id="lib-new" placeholder="New library, e.g. Health" maxlength="40" style="width:240px">
      <button class="btn btn-sm" data-act="lib-create">Create</button></div>
  </section>`;
}

function fromValue(value, count, fallback) { return Math.min(count || 1, Math.max(1, +(value || fallback))); }
function viewDetailsCard() {
  const vs = videos(), counts = {};
  for (const v of vs) if (v.details) counts[v.details.status] = (counts[v.details.status] || 0) + 1;
  const need = vs.filter(needsDetails).length, off = vs.filter(v => !wantsTranscript(v)).length, running = !!S.data.job.running;
  return `
  <section class="section card">
    <h2 class="h">Video details and transcripts</h2>
    <p class="note">Video details ${tip('Descriptions, chapters and captions enable search and summaries. They are fetched without your sign-in, one video every few seconds. Music categories are excluded; change this on Categories.')}</p>
    <div class="det-counts">
      <span><b>${counts.done || 0}</b>with transcript</span>
      <span><b>${counts.no_captions || 0}</b>no captions</span>
      <span><b>${(counts.music || 0) + off}</b>music / left out</span>
      <span><b>${counts.unavailable || 0}</b>unavailable</span>
      <span><b>${need}</b>still to fetch</span>
    </div>
    <div class="actions">
      <button class="btn btn-dark btn-sm" data-act="details-fetch" data-job-btn ${!need ? 'disabled' : ''}>${need ? `Fetch details for ${plural(Math.min(need, 200), 'video')}` : 'All fetched'}</button>
      ${need > 200 ? `<span class="faint" style="font-size:12.5px">200 per run (about ${Math.round(200 * 5 / 60)} min). Run again for the rest.</span>`
        : need ? `<span class="faint" style="font-size:12.5px">About ${Math.max(1, Math.round(need * 5 / 60))} min</span>` : ''}
      <a class="btn-text" href="#/settings/sync">Sync settings →</a>
    </div>
    ${viewAsr()}
    ${viewVisuals()}
  </section>`;
}
function viewVisuals() {
  const P = S.visPlan, running = !!S.data.job.running;
  if (!P || P === 'loading') { loadVisPlan(); return '<div class="asr-box"><h3>Slides and whiteboards</h3><p class="note">Checking…</p></div>'; }
  if (P.error) return '';
  const suggested = videos().filter(v => v.visual?.hint && v.has_visuals == null && !isDone(v));
  return `<div class="asr-box">
    <h3>Slides and whiteboards</h3>
    <p class="note">Reads what videos <b>show</b>: slides, code, terminals, diagrams and whiteboards.
      Only the video picture is downloaded (no audio), anonymously; it is deleted after reading, and small thumbnails are kept for a slide strip.
      Mark videos in their panel, switch on <b>Slides</b> for a category, or accept the suggestions below.</p>
    ${!P.available ? `<div class="banner"><span>Needs Pillow and ffmpeg: <code>bash setup/setup.sh --local-ai</code>.</span></div>`
      : P.engine === 'local' && !P.model_ok ? `<div class="banner"><span>The vision model (${esc(P.model || 'none')}) isn't ready in Ollama or can't read images. <a href="#/settings/local">Choose one in Local AI settings</a>.</span></div>` : ''}
    <div class="actions">
      ${P.videos ? `<button class="btn btn-dark btn-sm" data-act="vis-run" data-job-btn ${!P.available || (P.engine === 'local' && !P.model_ok) ? 'disabled' : ''}>Read slides for ${plural(P.videos, 'video')}</button>
        <span class="faint" style="font-size:12.5px">${fmt(P.seconds)} of video · about ${Math.max(1, Math.round(P.minutes))} min${P.engine !== 'local' && P.cost != null ? ` · about $${Number(P.cost).toFixed(4)} to ${esc(S.data.ai.providers[P.engine]?.label || P.engine)}` : ` with ${esc(P.model)}`}</span>${P.sends ? `<p class="hint">${esc(P.sends)}</p>` : ''}`
        : '<span class="faint" style="font-size:12.5px">No videos marked yet.</span>'}
    </div>
    ${suggested.length ? `<div class="actions" style="margin-top:10px"><button class="btn btn-sm" data-act="vis-mark-suggested" data-ids="${esc(suggested.map(v => v.video_id).join(','))}">Mark ${plural(suggested.length, 'suggested video')}</button>
      <span class="faint" style="font-size:12.5px">${suggested.slice(0, 3).map(v => `${esc(v.title.slice(0, 40))} (${esc(v.visual.hint)})`).join(' · ')}${suggested.length > 3 ? ' …' : ''}</span></div>` : ''}
  </div>`;
}
async function loadVisPlan() {
  if (S.visPlan === 'loading') return;
  S.visPlan = 'loading';
  try { S.visPlan = await api('/api/visuals/plan'); } catch (e) { S.visPlan = { error: e.message }; }
  if (route() === 'sources') refresh();
}
function viewAsr() {
  const P = S.asrPlan, running = !!S.data.job.running;
  if (!P || P === 'loading') { loadAsrPlan(); return '<div class="asr-box"><h3>Local transcription</h3><p class="note">Checking…</p></div>'; }
  if (P.error) return '';
  const where = P.device === 'cuda' ? 'on your GPU' : 'on the CPU';
  return `<div class="asr-box">
    <h3>Transcription</h3>
    <p class="note">For videos with <b>no captions</b>, or captions in the <b>wrong script</b> (for example English speech written in Devanagari).
      ${P.engine === 'local' ? 'Whisper runs on this computer;' : `Audio is uploaded to ${esc(S.data.ai.providers[P.engine]?.label || P.engine)} for transcription;`} only the original-language audio is downloaded, anonymously, and it is deleted right after.
      Where captions exist, both are kept and you choose per video.</p>
    ${P.engine === 'local' && !P.available ? `<div class="banner"><span>Needs faster-whisper. Install it with <code>bash setup/setup.sh --local-ai</code>.</span></div>`
      : P.videos ? `<div class="actions">
          <button class="btn btn-dark btn-sm" data-act="asr-run" data-job-btn>Transcribe ${plural(P.videos, 'video')}</button>
          <span class="faint" style="font-size:12.5px">${P.no_captions} without captions · ${P.wrong_script} wrong script · ${fmt(P.audio_s)} of audio ·
            about ${Math.max(1, Math.round(P.minutes))} min ${P.engine === 'local' ? `${where} (${esc(P.model)})` : `with ${esc(S.data.ai.providers[P.engine]?.label || P.engine)} · about $${Number(P.cost || 0).toFixed(4)}`}</span>${P.sends ? `<p class="hint">${esc(P.sends)}</p>` : ''}</div>`
      : '<p class="hint">Nothing to transcribe: every fetched video has usable captions. Fetch details for more videos first.</p>'}
  </div>`;
}
async function loadAsrPlan() {
  if (S.asrPlan === 'loading') return;
  S.asrPlan = 'loading';
  try { S.asrPlan = await api('/api/asr/plan'); } catch (e) { S.asrPlan = { error: e.message }; }
  if (route() === 'sources') refresh();
}
function fmtDate(s) {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T') + 'Z');
  return isNaN(d) ? s : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function fmtFullDate(s) {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z'));
  return isNaN(d) ? s : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fmtRelTime(s) {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z'));
  if (isNaN(d)) return s;
  const now = new Date();
  const diffSec = Math.floor((now.getTime() - d.getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))} m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} h ago`;
  if (diffSec < 86400 * 2) return 'yesterday';
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} d ago`;
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(undefined, sameYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
}
// Job times are local ISO strings from the server, unlike SQLite's UTC timestamps
const fmtLocal = s => { const d = new Date(s || ''); return isNaN(d) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
// Which step a running task is on, from its log: a sync reads, sorts, saves, then may fetch details and update the index
const STAGES = [[/^Step 1/m, 'Reading the playlist'], [/^Step 2/m, 'Sorting into categories'], [/^Step [3-5]/m, 'Saving'],
  [/^AI suggestions/m, 'AI sorting'], [/^Video details/m, 'Fetching details'], [/meaning index/m, 'Updating the search index']];
function jobStage(job) {
  let at = -1, label = '';
  for (const [re, name] of STAGES) {
    const m = [...(job.log || '').matchAll(new RegExp(re.source, 'gm'))].pop();
    if (m && m.index > at) { at = m.index; label = name; }
  }
  return label;
}
const lastError = log => ((log || '').split('\n').reverse().find(l => /^\s*(Error|Unexpected error)/.test(l)) || '').trim().slice(0, 160);
function syncFailureCard(job) {
  if (!job || job.kind !== 'sync' || job.running || job.ok || job.stopped || job.dismissed) return '';
  const lines = (job.log || '').split('\n');
  const cause = lines.find(line => /^\s*Cause:\s*/i.test(line))?.replace(/^\s*Cause:\s*/i, '').trim() || lastError(job.log) || 'The sync did not complete.';
  const fix = lines.find(line => /^\s*Fix:\s*/i.test(line))?.replace(/^\s*Fix:\s*/i, '').trim();
  return `<div class="banner warn" style="display:block"><b>Sync failed</b><p style="margin:6px 0">${esc(cause)}</p>${fix ? `<p style="margin:6px 0"><b>Fix:</b> ${esc(fix)}</p>` : ''}
    <div class="actions"><button class="btn btn-sm btn-dark" data-act="job-retry" data-id="${job.id}">Try again</button><button class="btn btn-sm" data-act="job-dismiss" data-id="${job.id}">Dismiss</button>
    <details><summary class="btn-text" style="cursor:pointer">See details</summary><pre class="log">${esc(lines.filter(Boolean).slice(-40).join('\n'))}</pre></details></div></div>`;
}
function renderJobs() {
  const box = $('#jobs'), job = S.data?.job;
  if (!box || !job) return;
  // waiting: due as soon as a lane is free; atNight: night-queue tasks (the scheduled channel check is shown on Playlists)
  const waiting = (job.queue || []).filter(t => !t.not_before).length, last = job.recent?.[0];
  const atNight = (job.queue || []).filter(t => t.not_before && t.kind !== 'channels').length;
  const active = (job.lanes || []).filter(l => l.running);
  const stopping = !!job.stopping || S.stopPending;
  const flash = !job.running && last && S.flash?.id === last.id && Date.now() < S.flash.until;
  if (flash) setTimeout(renderJobs, S.flash.until - Date.now() + 50);
  const pill = active.length
    ? `<button class="jobpill run" data-act="jobs-toggle" aria-expanded="${!!S.jobsOpen}" title="${active.map(l => esc(l.label)).join(', ')}${waiting ? ` (+${waiting} waiting)` : ''}"><span class="spin"></span><span class="jl">${active.length} running</span>${waiting ? `<b>+${waiting}<span class="jw"> waiting</span></b>` : ''}</button>`
    : flash ? `<button class="jobpill ${last.ok && !last.stopped ? 'ok' : 'bad'}" data-act="jobs-toggle"><span class="jl">${last.stopped ? 'Stopped' : last.ok ? 'Finished' : 'Failed'}: ${esc(last.label)}</span></button>`
    : atNight ? `<button class="jobpill idle" data-act="jobs-toggle" title="Tasks waiting for the night queue" aria-label="Tasks waiting for the night queue">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="flex:none"><path d="M13 9.8A5.5 5.5 0 0 1 6.2 3 5.5 5.5 0 1 0 13 9.8z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>
        <b>${atNight}</b><span class="jw">at night</span></button>`
    : job.recent?.length ? `<button class="jobpill idle" data-act="jobs-toggle" title="Tasks">Tasks</button>` : '';
  const row = (t, state, action) => `<div class="jobrow"><span class="st st-${state}">${{ run: 'Running', stopping: 'Stopping…', wait: 'Waiting', later: 'Later', ok: 'Finished', bad: 'Failed', stop: 'Stopped' }[state]}</span>
      <span class="jl" title="${esc(t.label)}">${esc(t.label)}</span>${action}</div>`;
  const panel = S.jobsOpen ? `<div class="jobpanel" role="dialog" aria-label="Tasks">
      ${active.length ? active.map(l => `<div><div class="faint" style="font-size:11.5px">${esc(({youtube:'YouTube',local:'This computer',cloud:'Cloud'})[l.lane] || l.lane)}</div>${row(l, l.stopping ? 'stopping' : 'run', l.stopping ? '<button class="btn-text" disabled>Stopping…</button>' : `<button class="btn-text" data-act="job-stop-one" data-task="${l.id}">Stop</button>`)}<pre class="log" data-task="${l.id}">${esc(l.log || '')}</pre></div>`).join('') : '<p class="note faint" style="margin:0 0 6px">Nothing running.</p>'}
      ${(job.queue || []).map(t => row({ ...t, label: `${t.not_before ? `${atTime(t.not_before)} · ` : ''}${({youtube:'YouTube',local:'This computer',cloud:'Cloud'})[t.lane] || t.lane}: ${t.label}` },
        t.not_before ? 'later' : 'wait', `<span style="display:flex;gap:8px">${t.not_before ? `<button class="btn-text" data-act="job-run-now" data-task="${t.id}">Run now</button>` : ''}<button class="btn-text" data-act="job-drop" data-task="${t.id}">Remove</button></span>`)).join('')}
      ${(job.recent || []).length ? `<div class="faint" style="font-size:11.5px;margin:10px 0 4px">Recent</div>` + job.recent.map(t => row(t, t.stopped ? 'stop' : t.ok ? 'ok' : 'bad',
        `<span class="faint" style="font-size:11.5px">${esc(fmtLocal(t.finished_at))}</span>`)).join('') : ''}
    </div>` : '';
  const html = pill + panel;
  // Rebuilt on every update: keep where the reader was in the panel and in each task's log
  const panelTop = $('.jobpanel', box)?.scrollTop;
  const logs = {};
  box.querySelectorAll('.log[data-task]').forEach(el => { logs[el.dataset.task] = { top: el.scrollTop, atBottom: el.scrollHeight - el.scrollTop - el.clientHeight < 24 }; });
  box.innerHTML = html;
  if (panelTop && $('.jobpanel', box)) $('.jobpanel', box).scrollTop = panelTop;
  box.querySelectorAll('.log[data-task]').forEach(el => { const p = logs[el.dataset.task]; el.scrollTop = !p || p.atBottom ? el.scrollHeight : p.top; });
}
function updateLogJump(box) {
  const log = $('.log', box), btn = $('[data-act="log-latest"]', box);
  if (!log || !btn) return;
  const isUp = (log.scrollHeight - log.scrollTop - log.clientHeight) >= 24;
  btn.style.display = isUp ? '' : 'none';
}
function attachLogScroll(log) {
  if (!log || log.dataset.hasScroll) return;
  log.dataset.hasScroll = '1';
  log.addEventListener('scroll', () => {
    const box = log.closest('#job');
    if (!box) return;
    S.logPos = { id: Number(box.dataset.jobId), top: log.scrollTop, atBottom: log.scrollHeight - log.scrollTop - log.clientHeight < 24 };
    updateLogJump(box);
  }, { passive: true });
}
function setLogText(el, text) {
  let offsets = null;
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    const range = sel.getRangeAt(0);
    if (el.contains(range.startContainer) && el.contains(range.endContainer)) {
      try {
        const pre = range.cloneRange();
        pre.selectNodeContents(el);
        pre.setEnd(range.startContainer, range.startOffset);
        const start = pre.toString().length;
        pre.setEnd(range.endContainer, range.endOffset);
        const end = pre.toString().length;
        offsets = { start, end };
      } catch (_) {}
    }
  }
  el.textContent = text;
  if (offsets && el.firstChild) {
    try {
      const node = el.firstChild, len = node.textContent.length;
      const r = document.createRange();
      r.setStart(node, Math.min(offsets.start, len));
      r.setEnd(node, Math.min(offsets.end, len));
      sel.removeAllRanges();
      sel.addRange(r);
    } catch (_) {}
  }
}
function updateJob() {
  const box = $('#job'), all = S.data?.job;
  if (!box || !all) return;
  const myKinds = route() === 'categories' ? ['discover', 'suggest'] : route().startsWith('settings') ? ['pull', 'embed'] : route() === 'knowledge' ? ['knowledge'] : ['sync', 'details', 'asr', 'visual', 'history'];
  // The top-level fields follow the newest task in any lane; show this page's own running task instead.
  const lane = (all.lanes || []).filter(l => l.running && myKinds.includes(l.kind)).sort((a, b) => b.id - a.id)[0];
  const job = lane ? { ...all, ...lane } : all;
  const mine = !!lane || myKinds.includes(job.kind) || (!job.kind && !route().startsWith('settings') && !['categories', 'knowledge'].includes(route()));
  const waiting = (job.queue || []).filter(t => myKinds.includes(t.kind));
  const waitLine = waiting.length ? `<p class="note" style="margin-top:12px">Waiting in the queue: ${waiting.map(t => esc(t.label)).join(', ')}. ${all.running ? `Starts after “${esc(all.label)}”.` : ''}</p>` : '';
  if (!mine || (!job.log && !job.running) || (job.dismissed && !job.running)) {
    box.innerHTML = waitLine;
    delete box.dataset.jobId;
    return;
  }
  const text = JOB_TEXT[job.kind] || JOB_TEXT.sync;
  const stopping = !!job.stopping || S.stopPending;
  const stage = job.running ? jobStage(job) : '';
  const head = job.running ? `<span class="status-line"><span class="spin"></span>${stage ? `<b style="font-weight:600">${esc(stage)}</b>&nbsp;·&nbsp;` : ''}${stopping ? 'Stopping…' : text[0]} ${stopping ? '<button class="btn-text" disabled>Stopping…</button>' : `<button class="btn-text" data-act="job-stop" data-task="${job.id}">Stop</button>`}</span>`
    : `<div class="done-banner ${job.stopped ? 'bad' : job.ok ? 'ok' : 'bad'}"><b>${job.stopped ? `Stopped: ${esc(job.label || '')}` : job.ok ? 'Finished' : 'Failed'}</b>
        <span>${esc(fmtLocal(job.finished_at))}${!job.ok && !job.stopped ? ` · ${esc(lastError(job.log))}` : ''}</span>
        <button class="btn-text" data-act="job-dismiss" data-id="${job.id}" style="margin-left:auto">Close</button></div>`;
  const oldLog = box.dataset.jobId === String(job.id) ? $('.log', box) : null;
  // A rebuilt box (re-render, or another task shown meanwhile) returns to where the reader was.
  const pos = S.logPos?.id === job.id ? S.logPos : null;
  const atBottom = oldLog ? (oldLog.scrollHeight - oldLog.scrollTop - oldLog.clientHeight < 24) : pos ? pos.atBottom : true;
  const oldScrollTop = oldLog ? oldLog.scrollTop : pos ? pos.top : 0;
  const same = oldLog && $('.job-head', box);
  let log = oldLog;
  if (same) {
    const headEl = $('.job-head', box);
    if (headEl && headEl.innerHTML !== head) headEl.innerHTML = head;
    const waitEl = $('.job-wait', box);
    if (waitEl && waitEl.innerHTML !== waitLine) waitEl.innerHTML = waitLine;
    const newLog = job.log || '';
    if (log.textContent !== newLog) setLogText(log, newLog);
  } else {
    box.dataset.jobId = String(job.id);
    box.innerHTML = `<div class="job-head" style="margin-top:18px">${head}</div><div class="job-wait">${waitLine}</div><div class="log-wrap"><pre class="log">${esc(job.log || '')}</pre><button type="button" class="btn btn-sm log-latest" data-act="log-latest" style="display:none">Jump to latest ↓</button></div>`;
    log = $('.log', box);
  }
  if (log) {
    attachLogScroll(log);
    if (atBottom) log.scrollTop = log.scrollHeight;
    else log.scrollTop = oldScrollTop;
    updateLogJump(box);
  }
}
async function pollJob() {
  if (S.polling) return;
  S.polling = true;
  try {
    for (;;) {
      const job = await api('/api/job');
      const seen = S.data.job?.recent?.[0]?.id ?? 0, last = job.recent?.[0];
      S.data.job = job;
      if (last && last.id !== seen) await taskFinished(last);
      updateJob(); renderJobs();
      if (!job.running && !dueSoon(job)) break;
      await sleep(1000);
    }
  } catch (e) { toast(e.message, true); } finally { S.polling = false; }
}
async function taskFinished(t) {
  const text = JOB_TEXT[t.kind] || JOB_TEXT.sync;
  if (['details', 'sync', 'asr', 'visual', 'remove'].includes(t.kind)) { S.detailCache = {}; S.asrPlan = null; S.visPlan = null; }  // transcripts or slides changed
  if (t.kind === 'summarize' || t.kind === 'remove') S.summaryCache = {};
  if (t.kind === 'accuracy') { S.accuracy = {}; S.accuracyAll = undefined; }
  if (['course', 'summarize', 'remove'].includes(t.kind)) { S.courses = {}; S.paths = {}; }
  if (['summarize', 'knowledge', 'remove'].includes(t.kind)) { S.knowledge.list = null; S.knowledge.pages = {}; }
  if (!S.data.job.running) S.busy = {};
  if (t.kind === 'pull' || t.kind === 'embed') S.local = null;        // new model downloaded, or index status changed
  if (['pull', 'embed', 'sync', 'details', 'asr', 'visual', 'rate', 'summarize', 'remove', 'prune'].includes(t.kind)) S.indexStatus = undefined;   // searchable text changed
  if (['backup', 'prune', 'archive', 'remove'].includes(t.kind)) S.storage = null;   // sizes changed
  S.usage = undefined;   // any task may have called a cloud AI
  if (t.kind === 'channels') S.channels = undefined;
  S.flash = { id: t.id, until: Date.now() + 15000 };
  S.stopPending = false;
  if (!t.stopped) toast(t.ok ? text[1] : text[2], !t.ok);
  // The reload below rebuilds the page; focusout never fires on a removed box, so save a note being typed first
  const typing = document.activeElement?.id === 'd-notes' ? $('#d-notes').selectionStart : null;
  saveNotes();
  if (document.activeElement?.classList.contains('course-note')) await saveCourseNote(document.activeElement);
  const job = S.data.job; await load({ keepEdits: true }); S.data.job = job;
  if (typing !== null) { const ta = $('#d-notes'); if (ta) { ta.focus(); ta.setSelectionRange(typing, typing); } }
}
// Category edits not saved yet, which a background reload would wipe
function unsavedCategoryEdits() {
  if (route() !== 'categories') return false;
  const tax = S.data.taxonomy || {}, words = v => v.split(',').map(w => w.trim()).filter(Boolean).join(',');
  return !!$('#new-cat-name')?.value.trim() || $$('[data-change="rename"]').some(i => i.value.trim() !== i.dataset.old)
    || $$('.kw').some(ta => words(ta.value) !== (tax[ta.dataset.name] || []).join(','));
}
// After asking the server to start a task: say whether it started or is waiting, then follow the queue
async function queued(res, what) {
  const n = res.night, later = n && `${plural(n.videos, 'video')} longer than ${S.data.ai.night.minutes} min ${n.videos === 1 ? 'waits' : 'wait'} for ${atTime(n.at)} (night queue).`;
  toast(n?.only ? `${what}: ${later}` : (res.position ? `${what} queued. It starts after: ${res.after.join(', ')}` : `${what} started`) + (n ? `. ${later}` : ''));
  await refreshJob();
}
const atTime = iso => { const d = new Date(iso || ''); return isNaN(d) ? '' : d.toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' }); };
async function refreshJob() {
  try { S.data.job = await api('/api/job'); } catch (e) { return; }
  updateJob(); renderJobs(); pollJob();
}
async function startAi(path, body = {}) {
  try {
    const res = await api(path, body);
    if (route() !== 'categories') location.hash = '#/categories';
    await queued(res, path.endsWith('discover') ? 'Category proposal' : 'Category suggestions');
  } catch (e) { toast(e.message, true); }
}
async function runIngest(url) {
  const g = S.ingest;
  const browser = BROWSERS.some(([k]) => k === g.access) ? g.access : null;
  try {
    await queued(await api('/api/ingest', { url, access: browser ? 'browser' : g.access, browser, cookies_file: g.cookies, library: g.lib || S.lib || 1 }), `Sync of ${url}`);
  } catch (e) { toast(e.message, true); }
}
async function runResync(playlistId) {
  const g = S.ingest, p = S.data.playlists.find(x => x.id === playlistId);
  const browser = BROWSERS.some(([k]) => k === g.access) ? g.access : null;
  // playlists synced before access was stored use the form's choice once; the server then remembers it
  const body = p?.access ? { playlist_id: playlistId } : { playlist_id: playlistId, access: browser ? 'browser' : g.access, browser, cookies_file: g.cookies };
  try { await queued(await api('/api/ingest', body), `Sync of ${p?.title || playlistId}`); await load(); }
  catch (e) { toast(e.message, true); }
}

/* ---------------- categories ---------------- */
function viewCategories() {
  if (!S.lib) return `<section><div class="eyebrow">Categories</div><h1 class="display">Choose a library<em>each library has its own categories</em></h1>
    <p class="lede">Choose a library to edit its categories.</p>
    <div class="chips" style="margin-top:16px">${S.data.libraries.map(l => `<button class="chip" data-act="lib-go" data-lib="${l.id}">${esc(l.name)}</button>`).join('')}</div></section>`;
  const counts = {};
  for (const v of videos()) counts[v.category] = (counts[v.category] || 0) + 1;
  const tax = S.data.taxonomy, ai = S.data.ai, notes = ai.category_notes || {}, presets = new Set(ai.presets || []);
  const manual = Object.keys(counts).filter(c => !(c in tax) && c !== FALLBACK() && c !== 'Uncategorized');
  const fb = (counts[FALLBACK()] || 0) + (counts.Uncategorized || 0);
  const pending = videos().filter(v => v.suggestion).length;
  // Mirrors storage.videos_for_ai('unsorted'): unlocked, unsorted, no suggestion waiting, not already "no match" for these categories
  const unsortedOpen = videos().filter(v => !v.category_locked && !v.suggestion && (v.category === FALLBACK() || v.category === 'Uncategorized'));
  const noMatch = unsortedOpen.filter(v => v.ai_no_match === S.data.tax_key).length, toSort = unsortedOpen.length - noMatch;
  const running = !!S.data.job.running;
  return `
  <section>
    <div class="eyebrow">Categories</div>
    <h1 class="display">${plural(Object.keys(tax).length + manual.length, 'category')}<em>${fb ? `${fb} unsorted` : 'everything sorted'}</em></h1>
    <p class="lede">Categories sort your videos. Keywords sort instantly on this computer; the AI sorts the rest and, for videos that fit nothing, proposes new categories for you to accept.</p>
    <div class="actions">
      <button class="btn btn-dark btn-sm" data-act="reclassify">Save and re-sort</button>
      <button class="btn btn-sm" data-act="add-cat">Add category</button>
      ${ai.ready_for.categorize ? Object.keys(tax).length
        ? `<button class="btn btn-sm" data-act="ai-suggest" data-job-btn ${!toSort ? 'disabled' : ''} title="${toSort ? '' : noMatch ? 'The AI found no category for the rest' : 'Every unsorted video already has a suggestion or was set by hand'}">${toSort ? `Sort ${plural(toSort, 'unsorted video')} with AI` : !fb ? 'Nothing to sort' : noMatch ? 'The AI found no category for the rest' : 'Unsorted videos already have suggestions'}</button>`
        : `<button class="btn btn-sm" data-act="ai-discover" data-job-btn ${!ai.interests ? 'disabled title="Write your interests in About you first"' : ''}>Create categories from my interests</button>`
        : `<a class="btn-text" href="#/settings/routing">Set up AI sorting →</a>`}
      ${pending ? `<a class="btn-text" href="#/" data-act="v-status" data-v="suggested">Review ${plural(pending, 'suggestion')} →</a>` : ''}
    </div>
    ${!Object.keys(tax).length ? `<p class="note" style="margin-top:10px">No categories yet. ${ai.interests ? 'Create categories from your interests with AI, or add your own.' : '<a href="#/settings/about">Write your interests in About you first →</a> to create categories, or add your own.'}</p>`
      : ai.interests ? '<p class="hint" style="margin-top:8px">AI proposals follow your learning interests from About you.</p>' : ''}
    <div id="job"></div>
  </section>
    ${ai.proposal ? viewProposal(ai.proposal, tax, counts) : ''}
  <section class="section">
    ${ai.proposal ? '<h2 class="h">Current categories</h2>' : ''}
    ${S.addingCat ? viewAddCategoryRow() : ''}
    ${Object.keys(tax).map(n => `<div class="cat-row">
      <div><label class="field-label">Category name</label><input type="text" value="${esc(n)}" title="${esc(n)}" data-change="rename" data-old="${esc(n)}" aria-label="Category name">
        <div class="meta"><a href="#/" data-act="v-cat" data-v="${esc(n)}">${plural(counts[n] || 0, 'video')}</a></div>
        <div class="cat-opts">
          <label class="keep"><input type="checkbox" data-change="preset" data-name="${esc(n)}" ${presets.has(n) ? 'checked' : ''}> Protect from AI ${tip('When you ask the AI to propose categories, this one stays exactly as it is (name and keywords). Untick to let the AI merge or rename it.')}</label>
          <label class="keep"><input type="checkbox" data-change="transcripts" data-name="${esc(n)}" ${S.data.transcripts[n] !== false ? 'checked' : ''}> Fetch transcripts ${tip('Download captions for videos in this category, for search, summaries and ratings. Turn off for music or other videos where words do not matter.')}</label>
          <label class="keep"><input type="checkbox" data-change="visual-cat" data-name="${esc(n)}" ${S.data.visual_categories[n] ? 'checked' : ''}> Read slides ${tip('Also read slides, whiteboards and code shown on screen (local AI, downloads the video briefly). For lectures and tutorials.')}</label>
        </div></div>
      <div><label class="field-label" for="kw-${n.replace(/[^\w-]/g, '_')}">Keywords</label><textarea id="kw-${n.replace(/[^\w-]/g, '_')}" class="kw" data-name="${esc(n)}" rows="4" placeholder="Separate keywords with commas">${esc(tax[n].join(', '))}</textarea>
        ${notes[n] ? `<div class="field-label">Category note ${tip(notes[n])}</div>` : ''}</div>
      <div>${isCombined(n) ? `<button class="btn-text" data-act="split-topics" data-name="${esc(n)}">Split into topics</button>` : ''}<button class="btn-text" data-act="del-cat" data-name="${esc(n)}">Delete</button></div>
    </div>`).join('')}
    ${manual.map(n => `<div class="cat-row">
      <div><b style="font-weight:500;overflow-wrap:anywhere" title="${esc(n)}">${esc(n)}</b><div class="meta"><a href="#/" data-act="v-cat" data-v="${esc(n)}">${plural(counts[n], 'video')}</a> · set by hand</div></div>
      <p class="field-label" style="padding-top:6px">No keywords ${tip('This category only holds videos you moved here yourself.')}</p>
      <div><button class="btn-text" data-act="adopt-cat" data-name="${esc(n)}">Add keywords</button><button class="btn-text" data-act="del-cat" data-name="${esc(n)}">Delete</button></div>
    </div>`).join('')}
  </section>`;
}
function viewAddCategoryRow() {
  return `
  <div class="cat-row cat-row-add" id="cat-add-row">
    <div>
      <label class="field-label" for="new-cat-name">Category name</label>
      <input type="text" id="new-cat-name" placeholder="Category name" aria-label="Category name" autofocus>
      <div id="new-cat-err" class="hint warn-text" role="alert" style="margin-top:4px;display:none"></div>
    </div>
    <div>
      <label class="field-label" for="new-cat-kw">Keywords</label>
      <textarea id="new-cat-kw" class="cat-add-kw" rows="4" placeholder="Separate keywords with commas (optional)" aria-label="Keywords for new category"></textarea>
    </div>
    <div class="cat-add-actions">
      <button class="btn btn-dark btn-sm" data-act="save-add-cat">Save</button>
      <button class="btn-text" data-act="cancel-add-cat">Cancel</button>
    </div>
  </div>`;
}
function viewProposal(p, tax, counts) {
  const proposed = new Set(p.categories.map(c => c.name));
  const dropped = Object.keys(tax).filter(n => !proposed.has(n) && !(S.data.ai.presets || []).includes(n));
  const rows = p.categories.map((c, i) => ({ ...c, i }));
  const fresh = rows.filter(c => !c.existing), changed = rows.filter(c => c.existing && (c.added || []).length),
    same = rows.filter(c => c.existing && !(c.added || []).length);
  return `
  <section class="section card">
    <h2 class="h">${p.for_videos ? `New categories for ${plural(p.for_videos, 'video')} that fit none` : 'Proposed changes'}</h2>
    <p class="note">${p.model ? esc(p.model) + ' suggests ' : ''}${plural(fresh.length, 'new category')}${changed.length ? ` and new keywords for ${plural(changed.length, 'category')}` : ''}.
      ${tip('Nothing changes until you apply. Untick anything you do not want. Categories you protect stay exactly as they are; near-copies of existing categories were merged into them as keywords.')}</p>
    <div id="proposal" style="margin-top:8px">
      ${fresh.length ? `<h3 class="field-label" style="margin-top:14px">New categories</h3>` + fresh.map(c => `<div class="prop-row" data-i="${c.i}">
        <label class="prop-add"><input type="checkbox" class="p-on" checked> Add</label>
        <div><input type="text" class="p-name" value="${esc(c.name)}" title="${esc(c.name)}" style="width:100%;font-weight:500" aria-label="Name of the new category">
          ${c.description ? `<div class="meta" style="font-size:12.5px;color:var(--ink-3);margin-top:6px">${esc(c.description)}</div>` : ''}</div>
        <div><label class="field-label">Keywords</label><textarea class="p-kw" rows="3" aria-label="Keywords for ${esc(c.name)}">${esc(c.keywords.join(', '))}</textarea></div>
      </div>`).join('') : '<p class="note" style="margin-top:12px">No new categories: your current ones already cover these videos.</p>'}
      ${changed.length ? `<h3 class="field-label" style="margin-top:22px">New keywords for existing categories</h3>` + changed.map(c => `<div class="prop-changed" data-i="${c.i}">
        <label class="prop-add"><input type="checkbox" class="p-on" checked> Add</label>
        <div><b style="font-weight:500">${esc(c.name)}</b> <span class="faint" style="font-size:12.5px">${plural(counts[c.name] || 0, 'video')}</span><div>${c.added.map(k => `<span class="kw-chip">+ ${esc(k)}</span>`).join('')}</div></div>
      </div>`).join('') : ''}
      ${same.length ? `<details style="margin-top:18px"><summary class="note" style="cursor:pointer">${plural(same.length, 'category')} unchanged</summary>
        <p class="note faint" style="margin-top:6px">${same.map(c => esc(c.name)).join(' · ')}</p></details>` : ''}
      ${dropped.length && !p.for_videos ? `<div style="margin-top:20px"><span class="field-label">Categories the AI left out</span>
        ${dropped.map(n => `<label class="check" style="margin-top:8px"><input type="checkbox" class="p-drop" value="${esc(n)}">
          <span>Remove <b style="font-weight:500">${esc(n)}</b> <span class="faint">(${plural(counts[n] || 0, 'video')} go back to automatic sorting)</span></span></label>`).join('')}
        <p class="hint">Unticked ones stay as they are.</p></div>` : ''}
    </div>
    <div class="actions">
      <button class="btn btn-dark btn-sm" data-act="prop-apply">Apply changes</button>
      <button class="btn btn-sm" data-act="prop-dismiss">Discard proposal</button>
    </div>
  </section>`;
}
function collectProposal() {
  // Only additions are sent: categories not listed stay exactly as they are (the server keeps them)
  const p = S.data.ai.proposal, categories = [];
  for (const row of $$('#proposal .prop-row, #proposal .prop-changed')) {
    if (!$('.p-on', row).checked) continue;
    const c = p.categories[+row.dataset.i];
    if (row.classList.contains('prop-row'))
      categories.push({ name: $('.p-name', row).value.trim() || c.name, description: c.description,
        keywords: $('.p-kw', row).value.split(',').map(x => x.trim()).filter(Boolean) });
    else categories.push({ name: c.name, keywords: c.keywords });   // existing category plus its new keywords
  }
  return { categories, remove: $$('#proposal .p-drop').filter(x => x.checked).map(x => x.value) };
}

/* ---------------- search ---------------- */
const SEARCH_KINDS = [['all', 'Everything'], ['transcript', 'Transcripts'], ['slide', 'Slides'], ['chapter', 'Chapters'], ['title', 'Titles'],
  ['summary', 'AI summaries'], ['notes', 'My notes'], ['description', 'Descriptions']];
const KIND_LABEL = { title: 'Title', chapter: 'Chapter', transcript: 'Transcript', slide: 'On screen', summary: 'AI summary', notes: 'Your notes', description: 'Description' };
// Snippets arrive with \x02…\x03 around matches: escape first, then highlight
const hl = s => esc(s).replace(/\x02/g, '<mark>').replace(/\x03/g, '</mark>');
// Search and Ask say when the meaning index is behind (it updates on click unless automatic updates are on)
async function loadIndexStatus() {
  S.indexStatus = 'loading';
  try { S.indexStatus = await api('/api/embed/status'); } catch (e) { S.indexStatus = {}; }
  $$('.index-note').forEach(el => { el.innerHTML = indexNote(); });
}
function indexNote() {
  const E = S.indexStatus;
  if (E === undefined) { loadIndexStatus(); return ''; }
  if (E === 'loading' || !E.available || !(E.pieces > E.embedded)) return '';
  return ` ${plural(E.pieces - E.embedded, 'piece')} not in the meaning index yet, so meaning-based results miss them.
    <button class="btn-text" style="height:auto;padding:0" data-act="embed-run" data-job-btn>Update index</button>`;
}
function viewSearch() {
  const sr = S.search;
  const indexed = videos().filter(v => v.details?.status === 'done').length;
  return `
  <section>
    <div class="eyebrow">Search</div>
    <h1 class="display">Find it again<em>Search your library</em></h1>
    <p class="lede">Search titles, transcripts, chapters, summaries and notes across your library.</p>
    <label class="field-label" for="sq">Search ${tip('Search titles, chapters, transcripts, AI summaries and your notes. Use quotes for an exact phrase; words of 3+ letters match inside longer words.')}</label>
    <input type="search" id="sq" class="search-big" value="${esc(sr.q)}" placeholder="e.g. neo4j setup, &quot;plan mode&quot;, lora">
    <div class="chips" style="margin-top:14px">${SEARCH_KINDS.map(([k, l]) =>
      `<button class="chip ${sr.kind === k ? 'on' : ''}" data-act="s-kind" data-v="${k}">${l}</button>`).join('')}
      <span style="flex:1"></span>
      <label class="check" style="align-items:center">
        <input type="checkbox" data-change="s-meaning" ${sr.meaning ? 'checked' : ''} style="margin:0"><span class="note">By meaning</span></label></div>
    <p class="hint">By meaning ${tip('Find pieces with similar meaning, even when they use different words or another language. Results are ordered by closeness, so check the top matches.')}</p>
    <p class="hint">${indexed} of ${plural(videos().length, 'video')} have transcripts. ${indexed < videos().length ? '<a href="#/sources">Fetch details</a> to search inside more.' : ''}<span class="index-note">${indexNote()}</span></p>
  </section>
  <div id="sresults"></div>`;
}
function renderSearchResults() {
  const box = $('#sresults'), sr = S.search;
  if (!box) return;
  if (!sr.q.trim()) { box.innerHTML = ''; return; }
  if (!sr.res) { box.innerHTML = '<p class="note" style="margin-top:24px"><span class="spin" style="display:inline-block"></span> Searching…</p>'; return; }
  if (sr.res.short) { box.innerHTML = '<div class="empty">Type at least 3 letters.</div>'; return; }
  const here = new Set(videos().map(v => v.video_id));
  const list = sr.res.results.filter(r => here.has(r.video_id));
  if (!list.length) { box.innerHTML = `<div class="empty">No matches for “${esc(sr.q)}”.</div>`; return; }
  const off = sr.meaning && sr.res.mode === 'keyword' ? ' · meaning index is off, so these are keyword matches (Settings → AI → download the embedding model)' : '';
  const exact = list.filter(r => r.exact).length, words = sr.q.trim().split(/\s+/).length > 1;
  const shown = list.slice(0, sr.limit);
  box.innerHTML = `<div class="list-sum"><span>Showing ${shown.length} of ${plural(list.length, 'match')}${list.length >= 50 ? ' (top 50 returned by search)' : ''}${sr.meaning ? ' · by meaning' : ''}${words && exact ? ` · ${exact} with the exact phrase` : ''}${off}</span></div>` + shown.map((r, i) => {
    const v = byId(r.video_id);
    const divider = words && exact && i === exact ? `<div class="list-sum" style="margin-top:18px"><span>${sr.meaning ? 'Related by meaning' : 'With the words apart'}</span></div>` : '';
    return `${divider}<div class="s-row">
      <button class="thumb-btn" data-act="open" data-id="${esc(v.video_id)}" tabindex="-1" aria-hidden="true">${thumb(v)}</button>
      <div style="min-width:0">
        <div class="tri-head">${v.rating ? badge(v) : ''}${isDone(v) ? `<span class="vb vb-none">${STATUS_LABEL[v.status]}</span>` : ''}</div>
        <button class="tri-title" data-act="open" data-id="${esc(v.video_id)}">${esc(v.title)}</button>
        <div class="tri-meta">${esc(v.channel || '')} · <span class="cat-chip" title="${esc(v.category)}">${esc(v.category)}</span> · ${fmt((v.duration_seconds || 0) / S.speed)} at ${sx(S.speed)}${r.matches > r.hits.length ? ` · ${r.matches} matches` : ''}</div>
        <ul class="hits">${r.hits.map(h => `<li><button class="hit" data-act="play-at" data-id="${esc(v.video_id)}" data-t="${h.t == null ? 0 : Math.floor(h.t)}">
          <span class="k">${KIND_LABEL[h.kind]}${h.t != null ? `<time>${clock(h.t)}</time>` : ''}</span><span>${hl(h.snippet)}</span></button></li>`).join('')}</ul>
      </div>
    </div>`;
  }).join('') + (list.length > sr.limit ? `<div class="more"><button class="btn" data-act="search-more">Show ${Math.min(50, list.length - sr.limit)} more</button></div>` : '');
}
async function runSearch() {
  const sr = S.search, seq = ++sr.seq;
  if (!sr.q.trim()) { sr.res = null; renderSearchResults(); return; }
  sr.res = null; renderSearchResults();
  try {
    const res = await api(`/api/search?q=${encodeURIComponent(sr.q)}${sr.kind !== 'all' ? `&kinds=${sr.kind}` : ''}${sr.meaning ? '&meaning=1' : ''}`);
    if (seq === sr.seq) { sr.res = res; renderSearchResults(); }   // ignore answers to older keystrokes
  } catch (e) { if (seq === sr.seq) { sr.res = { results: [], short: false }; toast(e.message, true); renderSearchResults(); } }
}

/* ---------------- ask ---------------- */
const MODE_LABEL = { hybrid: 'meaning + keywords', keyword: 'keywords only (meaning index off)' };
const askLabel = x => `${x.title}${x.t != null ? ' @ ' + clock(x.t) : ''}`;
function askScope(f) {
  const vid = f?.video_ids?.length === 1 ? f.video_ids[0] : null;
  return [vid && `about “${byId(vid)?.title || vid}”`, f?.categories?.length && f.categories.join(', '),
    f?.playlists?.length && f.playlists.map(playlistName).join(', '), f && f.include_done === false && 'unwatched only'].filter(Boolean).join(' · ');
}
function viewAsk() {
  const a = S.ask, ai = S.data.ai, ready = ai.ready_for.ask, th = a.thread, follow = th.length > 0;
  const local = ai.providers[ai.tasks.ask || ai.tasks.rate || ai.provider]?.local;
  const box = `<div class="ask-box">
      <label class="field-label" for="aq">${follow ? 'Follow-up' : 'Question'}</label>
      <input type="text" id="aq" class="search-big" value="${esc(a.q)}" maxlength="1000" ${a.busy ? 'disabled' : ''}
        placeholder="${follow ? 'Ask a follow-up, e.g. “and where does he show the code?”' : a.video ? 'Ask about this video' : 'e.g. How do I fine-tune a big model on one GPU?'}">
      <button class="btn btn-dark" data-act="ask-go" ${a.busy || !ready ? 'disabled' : ''}>${a.busy ? '<span class="spin" style="display:inline-block"></span>' : follow ? 'Ask' : 'Ask'}</button>
    </div>`;
  const vid = a.video && byId(a.video);
  return `
  <section>
    <div class="eyebrow">Ask</div>
    <h1 class="display">Ask your library<em>Get answers from your videos</em></h1>
    <p class="lede">Ask a question and follow cited moments back to your videos.</p>
    ${follow ? `<div class="ask-filters"><button class="btn btn-sm" data-act="ask-new">+ New question</button>
        ${askScope(th[0].filters) ? `<span class="note faint">Within: ${esc(askScope(th[0].filters))}</span>` : ''}</div>` : `${box}
    <div class="ask-filters">
      ${vid ? `<span class="chip on" style="max-width:100%"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Only: ${esc(vid.title)}</span>
          <button class="btn-text" data-act="ask-unscope" aria-label="Ask across the whole library" style="color:inherit;height:auto;padding:0 0 0 4px">✕</button></span>`
        : `<label class="field-label">Category <select data-change="ask-cat"><option value="">All categories</option>
        ${categoryNames().map(c => `<option value="${esc(c)}" ${a.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      </label>${libPlaylists().length > 1 ? `<label class="field-label">Playlist <select data-change="ask-src"><option value="">All playlists</option>
        ${libPlaylists().map(p => `<option value="${esc(p.id)}" ${a.src === p.id ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select></label>` : ''}
      <label class="check" style="align-items:center"><input type="checkbox" data-change="ask-done" ${a.done ? 'checked' : ''} style="margin:0"><span class="note">Include watched</span> ${tip('Include videos marked watched or skipped in the answer.')}</label>`}
    </div>
    <p class="hint">${ready ? `Answer model: ${esc(ai.uses.ask)}${local ? ' · Runs on this computer' : ''}.` : 'Set up an AI for questions in Settings → AI.'} ${tip("Answers use your videos' transcripts, slides, chapters, summaries and notes. Click a citation number to play that moment.")}<span class="index-note">${indexNote()}</span></p>`}
  </section>
  <div class="ask">
    <div id="aresult">${askResult()}${follow ? `<div style="margin-top:22px">${box}</div>` : ''}</div>
    <aside class="hist">${askHistory()}</aside>
  </div>`;
}
function askTurn(r, last) {
  const src = Object.fromEntries(r.sources.map(x => [x.n, x]));
  const cite = n => src[n] ? `<button class="cite" data-act="play-at" data-id="${esc(src[n].video_id)}" data-t="${Math.floor(src[n].t || 0)}" title="${esc(askLabel(src[n]))}">${n}</button>` : '';
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const body = r.answer.split(/\n\s*\n/).map(par => `<p>${par.split(/(\[\d+\])/).map(x => /^\[\d+\]$/.test(x) ? cite(+x.slice(1, -1)) : inline(x).replace(/\n/g, '<br>')).join('')}</p>`).join('');
  const cited = r.sources.filter(x => x.cited);
  const ch = r.checked || {};
  const fixes = [ch.moved && `${plural(ch.moved, 'citation')} moved to a better-matching excerpt`, ch.dropped && `${plural(ch.dropped, 'invalid citation')} removed`].filter(Boolean);
  return `<article class="answer">
    <h2>${esc(r.question)}</h2>
    ${r.standalone ? `<p class="kv-line" style="margin:-6px 0 10px">Searched for: ${esc(r.standalone)}</p>` : ''}
    <div class="body">${body}</div>
    ${cited.length ? `<div class="cited-row">${cited.map(x => `<button class="chip" data-act="play-at" data-id="${esc(x.video_id)}" data-t="${Math.floor(x.t || 0)}" title="${esc(askLabel(x))}"><b style="color:var(--accent)">${x.n}</b><span>${esc(askLabel(x))}</span></button>`).join('')}</div>` : ''}
    <p class="kv-line">${[r.model, MODE_LABEL[r.mode], r.seconds != null ? r.seconds + ' s' : '', ...fixes, r.created_at ? 'asked ' + r.created_at.slice(0, 16) : ''].filter(Boolean).map(esc).join(' · ')}</p>
    ${r.sources.length ? `<details class="srcs" ${last ? 'open' : ''}><summary class="field-label" style="margin:16px 0 6px;cursor:pointer">Sources (${r.sources.length} excerpts sent to the AI)</summary>
    ${r.sources.map(x => `<button class="src ${x.cited ? '' : 'uncited'}" data-act="play-at" data-id="${esc(x.video_id)}" data-t="${Math.floor(x.t || 0)}">
      <span class="n">${x.n}</span><span style="min-width:0"><span class="t">${esc(x.title)}${x.t != null ? `<time>${clock(x.t)}</time>` : ''}</span>
      <span class="faint" style="font-size:12px">${KIND_LABEL[x.kind] || esc(x.kind)}${x.cited ? '' : ' · not cited'}</span>
      <span class="x">${esc(x.text)}</span></span></button>`).join('')}</details>` : ''}
  </article>`;
}
function askResult() {
  const a = S.ask, th = a.thread;
  const busy = a.busy ? `<p class="note" style="margin-top:24px"><span class="spin" style="display:inline-block"></span> ${th.length ? 'Working out the follow-up, reading' : 'Reading'} your videos and writing an answer…</p>` : '';
  if (!th.length) return busy;
  return th.map((r, i) => askTurn(r, i === th.length - 1)).join('<hr class="ask-sep">') + busy + `
    <div class="actions" style="margin-top:14px">
      <button class="btn btn-sm" data-act="ask-copy">Copy</button>
      <a class="btn btn-sm" href="/api/export/ask?id=${th[0].id}" download>Export note</a>
      <button class="btn btn-sm" data-act="ask-del" data-ask="${th[0].id}">Delete${th.length > 1 ? ' conversation' : ''}</button>
    </div>`;
}
function renderAskPop() {
  const a = S.ask, root = $('#ask-pop-root'), fab = $('#ask-fab'), full = route() === 'ask';
  fab.hidden = full;
  if (!a.open || full) { root.innerHTML = ''; return; }
  const vid = a.video && byId(a.video), title = vid?.title;
  const th = a.thread, busy = a.busy;
  const latest = th[th.length - 1];
  const turns = th.map(r => askTurn(r, false)).join('<hr class="ask-sep">');
  root.innerHTML = `<section class="ask-pop" role="dialog" aria-label="Ask your library" aria-modal="true">
    <header class="ask-pop-head"><strong>Ask your library</strong><span class="ask-pop-scope">${vid ? `Only: ${esc(title)}` : 'This library'}</span>
      ${vid ? '<button class="btn" data-act="ask-unscope" aria-label="Remove video scope">✕</button>' : ''}
      <button class="btn" data-act="ask-new">New</button>
      <a class="btn" href="#/ask${latest ? `?id=${latest.id}` : ''}" data-act="ask-full">Open full page</a>
      <button class="btn" data-act="ask-close" aria-label="Close Ask">Close</button></header>
    <div class="ask-pop-body" id="ask-pop-body">${turns || (!busy ? '<p class="ask-pop-empty">Ask a question about your videos.</p>' : '')}${busy ? '<p class="note" style="margin-top:18px"><span class="spin" style="display:inline-block"></span> Reading your videos and writing an answer…</p>' : ''}</div>
    <div class="ask-pop-input"><input id="aq" type="text" value="${esc(a.q)}" maxlength="1000" ${busy ? 'disabled' : ''} aria-label="Question" placeholder="${th.length ? 'Ask a follow-up' : vid ? 'Ask about this video' : 'Ask your library'}">
      <button class="btn btn-dark" data-act="ask-go" ${busy || !S.data.ai.ready_for.ask ? 'disabled' : ''}>${busy ? 'Working…' : 'Ask'}</button></div>
  </section>`;
  if (!busy) $('#aq')?.focus({ preventScroll: true });
}
function askHistory() {
  const a = S.ask, items = a.hist || [], open = a.thread[0]?.thread_id;
  return `<h4>Earlier questions</h4>
    <input type="search" id="ahq" value="${esc(a.hq)}" placeholder="Filter" aria-label="Filter earlier questions">
    ${a.hist == null ? '<p class="note faint">Loading…</p>' : !items.length ? `<p class="note faint">${a.hq ? 'No matches.' : 'Your questions and answers are kept here.'}</p>`
      : items.map(h => `<a href="#/ask?id=${h.id}" class="${open === h.id ? 'on' : ''}">${esc(h.question)}<small>${esc((h.created_at || '').slice(0, 16))}${h.follow_ups ? ` · ${plural(h.follow_ups, 'follow-up')}` : ''}${h.filters?.video_ids?.length === 1 ? ` · ${esc(askScope(h.filters))}` : ''}</small></a>`).join('')}`;
}
function renderAsk() {
  if (route() !== 'ask') { renderAskPop(); return; }
  const y = scrollY; renderView(); scrollTo(0, y);
}
async function loadAskHistory() {
  try { S.ask.hist = (await api(`/api/ask/history?q=${encodeURIComponent(S.ask.hq)}`)).items; } catch (e) { S.ask.hist = []; }
  const side = $('.hist');
  if (route() === 'ask' && side) {
    const focused = document.activeElement?.id === 'ahq', pos = $('#ahq')?.selectionStart;
    side.innerHTML = askHistory();
    if (focused) { const f = $('#ahq'); f.focus(); f.setSelectionRange(pos, pos); }
  }
}
async function openAsk(id) {
  try { S.ask.thread = (await api(`/api/ask/item?id=${id}`)).thread; S.ask.q = ''; } catch (e) { S.ask.thread = []; toast(e.message, true); }
  renderAsk();
}
function askAbout(id) {
  Object.assign(S.ask, { video: id, thread: [], q: '', open: true });
  closeDrawer();
  renderAskPop();
  $('#aq')?.focus({ preventScroll: true });
}
async function runAsk() {
  const a = S.ask, q = ($('#aq')?.value || a.q).trim(), last = a.thread[a.thread.length - 1];
  if (!q || a.busy) return;
  a.q = q; a.busy = true;
  renderAsk();
  $('.ask-sep:last-of-type, #aresult .note')?.scrollIntoView({ block: 'nearest' });
  try {
    const inLib = S.lib ? (libPlaylists().map(p => p.id).length ? libPlaylists().map(p => p.id) : ['_none_']) : [];
    const filters = a.video ? { video_ids: [a.video] }
      : { categories: a.cat ? [a.cat] : [], playlists: a.src ? [a.src] : inLib, include_done: a.done };
    const r = await api('/api/ask', last ? { question: q, follow_up_of: last.id } : { question: q, filters });
    a.thread = [...a.thread, r]; a.q = '';
    if (route() === 'ask') history.replaceState(null, '', `#/ask?id=${r.id}`);
  } catch (e) { toast(e.message, true); }
  a.busy = false;
  renderAsk();
  if (a.thread.length > 1) $$('.answer').pop()?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  loadAskHistory();
}

/* ---------------- knowledge ---------------- */
// Pages of the whole library, or of one followed channel (#/knowledge?channel=UC…, knowledge.page_key)
const kScope = (sep = '&') => routeParam('channel') ? `${sep}channel=${encodeURIComponent(routeParam('channel'))}` : '';
const kChannel = () => routeParam('channel') && (S.channels?.channels || []).find(c => c.id === routeParam('channel'));
async function buildKnowledge(category) {
  try {
    const lib = S.lib || 1;
    const res = await api('/api/knowledge/build', { category, library: lib, channel: routeParam('channel') || undefined });
    await queued(res, `Knowledge page: ${category}`);
  } catch (e) {
    toast(e.message, true);
  }
}

async function buildAllKnowledge() {
  try {
    const lib = S.lib || 1;
    const res = await api('/api/knowledge/build-all', { library: lib, channel: routeParam('channel') || undefined });
    await queued(res, 'Knowledge pages: build all');
  } catch (e) {
    toast(e.message, true);
  }
}

async function loadKnowledgeList() {
  if (S.knowledge.loadingList) return;
  S.knowledge.loadingList = true;
  try {
    const lib = S.lib || 1;
    const res = await api(`/api/knowledge?library=${lib}${kScope()}`);
    S.knowledge.list = res.categories || [];
  } catch (e) {
    S.knowledge.list = { error: e.message };
  } finally {
    S.knowledge.loadingList = false;
  }
  if ((route() === 'knowledge' && !routeParam('category')) || route() === 'home') refresh();
}

async function loadKnowledgePage(cat) {
  if (S.knowledge.loadingPage === cat) return;
  S.knowledge.loadingPage = cat;
  try {
    const lib = S.lib || 1;
    const res = await api(`/api/knowledge/page?library=${lib}&category=${encodeURIComponent(cat)}${kScope()}`);
    S.knowledge.pages[cat] = res;
  } catch (e) {
    S.knowledge.pages[cat] = { error: e.message };
  } finally {
    S.knowledge.loadingPage = null;
  }
  if (route() === 'knowledge' && routeParam('category') === cat) refresh();
}

function viewKnowledgeList() {
  const lib = S.lib || 1;
  const list = S.knowledge.list;
  const ai = S.data.ai;
  const curLang = ai.language || 'English';
  const buildAllCount = Array.isArray(list) ? list.filter(c => c.page === 'stale' || (c.page === 'none' && c.summarised >= 3) || c.wrong_language).length : 0;
  return `
  <section>
    <div class="eyebrow">Knowledge</div>
    <h1 class="display">Knowledge base<em>${kChannel() ? `Topic pages from ${esc(kChannel().title)}` : 'Topic pages from your summaries'}</em></h1>
    <p class="lede">Study pages combining notes, minutes, and quotes across your videos, citing every moment.</p>
    ${buildAllCount ? `<div class="actions"><button class="btn btn-dark" data-act="knowledge-build-all" ${!ai.ready_for.summarize ? 'disabled' : ''}>Build all (${buildAllCount})</button></div>` : ''}
    ${!S.lib ? `<div class="banner"><span>Knowledge pages belong to a single library. Showing pages for <b>${esc(libName(1) || 'Library 1')}</b>. Pick a specific library above to switch.</span></div>` : ''}
    ${Array.isArray(S.channels?.channels) && S.channels.channels.length ? `<label class="field-label" style="max-width:360px">Pages from
      <select data-change="knowledge-scope"><option value="">The whole library</option>
      ${S.channels.channels.map(c => `<option value="${esc(c.id)}" ${routeParam('channel') === c.id ? 'selected' : ''}>Channel: ${esc(c.title)}</option>`).join('')}</select></label>`
      : S.channels === undefined ? (loadChannels(), '') : ''}
    ${!ai.ready_for.summarize ? `<div class="banner"><span>Set up an AI for summaries in Settings to build knowledge pages.</span><a class="btn btn-sm" href="#/settings/routing">Set up AI</a></div>` : ''}
    <div id="job"></div>
  </section>

  <section class="section">
    ${list === null ? '<p class="note"><span class="spin" style="display:inline-block"></span> Loading topics…</p>'
      : list.error ? `<p class="note warn-text">Could not load topics: ${esc(list.error)}</p>`
      : !list.length ? '<div class="empty"><p>No topics are available for study yet.</p><a class="btn btn-dark" href="#/categories">Review categories</a></div>'
      : `<div class="tbl-wrap"><table class="tbl tbl-cards">
          <thead>
            <tr>
              <th>Topic</th>
              <th>Summaries</th>
              <th>Status</th>
              <th class="r">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${list.map(c => {
              const hasPage = c.page && c.page !== 'none';
              const isStale = c.page === 'stale';
              const isReady = c.page === 'ready';
              const sumText = `${c.summarised} of ${c.videos} summarised`;
              const statusBadge = isReady
                ? `<span class="tag" style="color:var(--watch);border-color:color-mix(in srgb, var(--watch) 40%, transparent)">Ready</span>`
                : isStale
                ? `<span class="tag" style="color:var(--accent);border-color:color-mix(in srgb, var(--accent) 40%, transparent)">Stale</span>`
                : `<span class="faint" style="font-size:12.5px">No page</span>`;
              const builtDate = c.built_at ? `<div class="faint" style="font-size:11.5px;margin-top:2px">${isStale ? 'Built ' : ''}${esc(fmtDate(c.built_at))}</div>` : '';
              return `<tr>
                <td data-label="Topic">
                  ${hasPage
                    ? `<a href="#/knowledge?category=${encodeURIComponent(c.category)}${kScope()}" style="font-weight:600">${esc(c.category)}</a>`
                    : `<span style="font-weight:600">${esc(c.category)}</span>`}
                </td>
                <td data-label="Summaries" style="font-size:13.5px">${esc(sumText)}</td>
                <td data-label="Status">${statusBadge}${c.wrong_language ? `<div class="faint lang-note" style="font-size:11.5px;margin-top:2px">In ${esc(c.language)}</div>` : ''}${builtDate}</td>
                <td class="r" data-label="Actions">
                  <div style="display:inline-flex;gap:6px;align-items:center;justify-content:flex-end">
                    <button class="btn btn-sm" data-act="knowledge-summarize-five" data-cat="${esc(c.category)}" ${!ai.ready_for.summarize || c.summarised >= c.videos ? 'disabled' : ''}>Summarise 5</button>
                    ${hasPage ? `<a class="btn btn-sm" href="#/knowledge?category=${encodeURIComponent(c.category)}${kScope()}">Open</a>` : ''}
                    ${isStale ? `<button class="btn btn-sm btn-dark" data-act="knowledge-build" data-cat="${esc(c.category)}" ${!c.summarised || !ai.ready_for.summarize ? 'disabled' : ''} title="${!c.summarised ? 'Summarise at least one video in this category first' : !ai.ready_for.summarize ? 'Set up an AI for summaries first' : 'Update knowledge page'}">Update</button>`
                      : c.wrong_language ? `<button class="btn btn-sm btn-dark" data-act="knowledge-build" data-cat="${esc(c.category)}" ${!c.summarised || !ai.ready_for.summarize ? 'disabled' : ''} title="${!c.summarised ? 'Summarise at least one video in this category first' : !ai.ready_for.summarize ? 'Set up an AI for summaries first' : `Rebuild knowledge page in ${curLang}`}">Redo in ${esc(curLang)}</button>`
                      : isReady ? `<button class="btn btn-sm btn-text" data-act="knowledge-build" data-cat="${esc(c.category)}" ${!c.summarised || !ai.ready_for.summarize ? 'disabled' : ''} title="${!c.summarised ? 'Summarise at least one video in this category first' : !ai.ready_for.summarize ? 'Set up an AI for summaries first' : 'Rebuild knowledge page'}">Rebuild</button>`
                      : c.summarised >= 3 ? `<button class="btn btn-sm btn-dark" data-act="knowledge-build" data-cat="${esc(c.category)}" ${!ai.ready_for.summarize ? 'disabled' : ''} title="Build knowledge page">Build</button>` : ''}
                  </div>
                  ${!c.summarised && !hasPage ? `<div class="faint" style="font-size:11.5px;margin-top:4px">Summarise videos first</div>` : ''}
                </td>
              </tr>`;
            }).join('')}
          </tbody>
        </table></div>`}
  </section>
  ${Array.isArray(list) && list.length ? (list.some(c => c.page && c.page !== 'none')
    ? `<details class="section"><summary class="h" style="cursor:pointer">How this works</summary><ol class="note"><li>Pick a category you're studying.</li><li>Summarise at least 3 of its videos.</li><li>Build its page.</li></ol></details>`
    : `<section class="section card"><h2 class="h">Start here</h2><ol class="note"><li>Pick a category you're studying.</li><li>Summarise at least 3 of its videos.</li><li>Build its page.</li></ol></section>`)
    : ''}`;
}

async function summarizeKnowledgeFive(category) {
  try {
    const ch = routeParam('channel'), candidates = videos().filter(v => v.category === category && !isDone(v) && (!ch || srcEntry(v, `_channel-${ch}`))).sort((a, b) => (a.status === 'unwatched' ? 0 : 1) - (b.status === 'unwatched' ? 0 : 1));
    const done = new Set(S.data.summarised || []);
    const selected = candidates.filter(v => !done.has(v.video_id)).slice(0, 5).map(v => v.video_id);
    if (!selected.length) { toast('No unsummarised unwatched videos in this category'); return; }
    await startSummary(selected);
  } catch (e) { toast(e.message, true); }
}

function viewKnowledgePage(cat) {
  const lib = S.lib || 1;
  const data = S.knowledge.pages[cat];
  const ai = S.data.ai;
  const exportUrl = `/api/export/knowledge?library=${encodeURIComponent(lib)}&category=${encodeURIComponent(cat)}${kScope()}`;

  if (!data) {
    return `
    <section>
      <div style="margin-bottom:14px"><a href="#/knowledge${kScope('?')}" class="btn-text" style="padding-left:0">← Back</a></div>
      <div class="eyebrow">Knowledge page</div>
      <h1 class="display">${esc(cat)}</h1>
      <p class="note" style="margin-top:20px"><span class="spin" style="display:inline-block"></span> Loading page…</p>
      <div id="job"></div>
    </section>`;
  }

  if (data.error) {
    return `
    <section>
      <div style="margin-bottom:14px"><a href="#/knowledge${kScope('?')}" class="btn-text" style="padding-left:0">← Back</a></div>
      <div class="eyebrow">Knowledge page</div>
      <h1 class="display">${esc(cat)}</h1>
      <p class="note warn-text" style="margin-top:20px">Could not load knowledge page: ${esc(data.error)}</p>
      <div id="job"></div>
    </section>`;
  }

  if (!data.page) {
    return `
    <section>
      <div style="margin-bottom:14px"><a href="#/knowledge${kScope('?')}" class="btn-text" style="padding-left:0">← Back</a></div>
      <div class="eyebrow">Knowledge page</div>
      <h1 class="display">${esc(cat)}</h1>
      <p class="lede">Build a study page from this topic’s video summaries.</p>
      <div class="actions" style="margin-top:16px">
        <button class="btn btn-dark btn-sm" data-act="knowledge-build" data-cat="${esc(cat)}" ${!ai.ready_for.summarize ? 'disabled' : ''}>Build page</button>
      </div>
      <div id="job"></div>
    </section>`;
  }

  const p = data.page;
  const curLang = ai.language || 'English';
  const sources = data.sources || [];
  const srcMap = Object.fromEntries(sources.map(s => [s.n, s]));
  const catItem = (S.knowledge.list || []).find(c => c.category === cat);
  const isStale = catItem?.page === 'stale';

  const renderCite = n => {
    const s = srcMap[n];
    if (!s) return `<span class="cite" style="cursor:default" title="Source ${n}">${n}</span>`;
    const at = s.t != null ? ` @ ${clock(s.t)}` : '';
    const title = `${s.title}${at}`;
    return `<button class="cite" data-act="play-at" data-id="${esc(s.video_id)}" data-t="${Math.floor(s.t || 0)}" title="${esc(title)}">${s.n}</button>`;
  };

  return `
  <section>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px">
      <a href="#/knowledge${kScope('?')}" class="btn-text" style="padding-left:0">← Back</a>
      <div style="display:flex;gap:8px;align-items:center">
        <a class="btn btn-sm" href="${esc(exportUrl)}" download>Export note</a>
        <button class="btn btn-sm ${isStale ? 'btn-dark' : ''}" data-act="knowledge-build" data-cat="${esc(cat)}" ${!ai.ready_for.summarize ? 'disabled' : ''} title="${isStale ? 'Update page with newest summaries' : 'Rebuild page'}">${isStale ? 'Update' : 'Rebuild'}</button>
      </div>
    </div>
    <div class="eyebrow">Knowledge page${!S.lib ? ` · ${esc(libName(1) || 'Library 1')}` : ''}</div>
    <h1 class="display">${esc(cat)}</h1>
    <p class="kv-line" style="margin-top:6px">
      ${[p.created_at ? 'Built ' + fmtDate(p.created_at) : '', data.model ? 'Model: ' + data.model : '', isStale ? 'Update available (summaries changed)' : ''].filter(Boolean).map(esc).join(' · ')}
    </p>
    ${otherLang(data.language) ? `<div class="kv-line lang-note" style="margin-top:6px">Page in ${esc(data.language)} · <button class="btn-text" style="padding:0;height:auto" data-act="knowledge-build" data-cat="${esc(cat)}" data-job-btn>Redo in ${esc(curLang)}</button></div>` : ''}
    ${p.shortened ? `<p class="note faint" style="margin-top:8px">Older videos were shortened to fit the model.</p>` : ''}
    <div id="job"></div>
  </section>

  <article class="knowledge-page">
    ${p.overview ? `<div style="margin-bottom:28px;color:var(--ink)">${esc(p.overview)}</div>` : ''}

    ${(p.sections || []).map(sec => `
      <section style="margin-top:28px">
        <h2 class="h" style="font-size:18px;margin-bottom:12px;padding-top:12px;border-top:1px solid var(--line)">${esc(sec.heading)}</h2>
        <ul style="list-style:disc;padding-left:22px;margin:0 0 16px;line-height:1.65">
          ${(sec.points || []).map(pt => `
            <li style="margin-bottom:8px">
              <span>${esc(pt.text)}</span> ${(pt.cites || []).map(renderCite).join(' ')}
            </li>
          `).join('')}
        </ul>
      </section>
    `).join('')}

    ${p.open_questions?.length ? `
      <section style="margin-top:32px">
        <h3 class="h" style="font-size:17px;margin-bottom:8px;padding-top:16px;border-top:1px solid var(--line)">Open questions</h3>
        <p class="note faint" style="margin-bottom:10px">Things the videos disagree on or leave unanswered:</p>
        <ul style="list-style:disc;padding-left:22px;margin:0 0 16px;font-size:14.5px;line-height:1.6">
          ${p.open_questions.map(q => `<li style="margin-bottom:6px">${esc(q)}</li>`).join('')}
        </ul>
      </section>
    ` : ''}

    ${sources.length ? `
      <details class="srcs" style="margin-top:32px">
        <summary class="field-label" style="cursor:pointer;font-weight:600">Sources (${sources.length} excerpts from ${new Set(sources.map(s => s.video_id)).size} videos)</summary>
        ${sources.map(s => `
          <button class="src" data-act="play-at" data-id="${esc(s.video_id)}" data-t="${Math.floor(s.t || 0)}">
            <span class="n">${s.n}</span>
            <span style="min-width:0">
              <span class="t">${esc(s.title)}${s.t != null ? `<time>${clock(s.t)}</time>` : ''}</span>
              <span class="x">${esc(s.text)}</span>
            </span>
          </button>
        `).join('')}
      </details>
    ` : ''}
  </article>`;
}

/* ---------------- setup guide ---------------- */
async function loadGuide() {
  try {
    const r = await fetch('/docs/setup');
    S.guide = r.ok ? await r.text() : `Could not load the guide (${r.status}).`;
  } catch (e) { S.guide = 'Could not load the guide: ' + e.message; }
  if (route() === 'help') refresh();
}
function viewSetup() {
  const win = S.data.platform === 'win32';
  return `
  <section>
    <p class="lede">Setup scripts and guide ${tip('Download a setup script, place it in the YourTube folder (the one with dashboard.py), and run it. The local AI option also installs Ollama and a model that fits the computer. The script asks before installing anything system-wide.')}</p>
    <div class="dl-grid">
      <a class="dl" href="/download/setup.sh" download><b>⬇ setup.sh</b><span>Linux and macOS · <code>bash setup.sh --local-ai</code></span></a>
      <a class="dl" href="/download/setup.ps1" download><b>⬇ setup.ps1</b><span>Windows PowerShell · <code>-LocalAI</code> · not yet tested</span></a>
      <a class="dl" href="/download/SETUP.md" download><b>⬇ SETUP.md</b><span>This full guide as a Markdown file</span></a>
    </div>
    ${win ? '<p class="hint">You are on Windows: use setup.ps1.</p>' : ''}
  </section>
  <article class="guide">${S.guide ? md(S.guide) : '<p class="note">Loading the guide…</p>'}</article>`;
}
function viewLogs() {
  const shown = S.logs ? `<p class="note" style="margin-top:10px">Current log file: <code>${esc(S.logs.path)}</code></p><pre class="log">${esc((S.logs.lines || []).join('\n') || 'No recent problems found.')}</pre>` : '';
  return `<section class="section card"><h2 class="h">Logs</h2><p class="note">Log file: <code>logs/yourtube.log</code>. Recent warnings and errors can help diagnose problems.</p>
    <div class="actions"><button class="btn btn-sm" data-act="logs-show">Show recent problems</button><a class="btn btn-sm" href="/download/yourtube.log" download>Download log</a></div>${shown}</section>`;
}
// Small Markdown renderer for docs/SETUP.md: headings, code blocks, tables, lists, rules, paragraphs.
// Text is escaped before any markup is added, so the guide can't inject HTML.
function md(src) {
  const inline = t => {
    // Code spans become placeholders first, so bold or links around them still match
    const codes = [];
    let h = esc(t).replace(/`([^`]+)`/g, (m, c) => `\u0000${codes.push(c) - 1}\u0000`);
    h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:]|$)/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|#[^)\s]*)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]*[^\s<).,:;])/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
    return h.replace(/\u0000(\d+)\u0000/g, (m, n) => `<code>${codes[n]}</code>`);
  };
  const lines = src.replace(/\r/g, '').split('\n'), out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const code = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      out.push(`<div class="codeblock"><pre>${esc(code.join('\n'))}</pre><button class="btn btn-sm copy" data-act="copy-code">Copy</button></div>`);
      continue;
    }
    if (/^#{1,3} /.test(line)) { const n = line.match(/^#+/)[0].length; out.push(`<h${n}>${inline(line.slice(n + 1))}</h${n}>`); i++; continue; }
    if (/^---+\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^\|/.test(line)) {
      const rows = [];
      for (; i < lines.length && /^\|/.test(lines[i]); i++) rows.push(lines[i]);
      const cells = r => r.replace(/^\||\|\s*$/g, '').split('|').map(c => c.trim());
      const body = rows.filter((r, k) => k !== 1 || !/^\|[\s:|-]+\|?\s*$/.test(r));
      out.push(`<div class="tbl-wrap"><table class="tbl"><thead><tr>${cells(body[0]).map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>
        <tbody>${body.slice(1).map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*]|\d+\.) /.test(line)) {
      const ordered = /^\s*\d+\./.test(line), items = [];
      for (; i < lines.length && /^\s*([-*]|\d+\.) /.test(lines[i]); i++) items.push(lines[i].replace(/^\s*([-*]|\d+\.) /, ''));
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(t => `<li>${inline(t)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para = [];
    for (; i < lines.length && lines[i].trim() && !/^(```|#{1,3} |\||---|\s*([-*]|\d+\.) )/.test(lines[i]); i++) para.push(lines[i]);
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return out.join('\n');
}

/* ---------------- AI settings ---------------- */
// The summaries model when it is a local one of 4B parameters or fewer (by its name, like "qwen3.5:4b"), else ''
function smallSummaryModel(ai) {
  const via = t => ai.tasks[t] || (ai.task_follows?.[t] ? via(ai.task_follows[t]) : ai.provider);
  const p = ai.providers[via('summarize')], b = p?.local && /[:\-](\d+(?:\.\d+)?)b\b/i.exec(p.model || '');
  return b && +b[1] <= 4 ? p.model : '';
}
function viewAI() {
  const ai = S.data.ai;
  const sameAs = name => {
    const f = ai.task_follows?.[name], p = f ? ai.tasks[f] || ai.provider : ai.provider;
    return `Same as ${f ? esc(ai.task_labels[f].split(' ')[0].toLowerCase()) : 'default'}${p !== 'none' && ai.providers[p] ? ` (${esc(ai.providers[p].label)})` : ''}`;
  };
  const pick = (name, value, allowSame) => `<select data-ai-route="${name}" aria-label="${esc(name === 'provider' ? 'Default' : ai.task_labels[name])} AI" style="width:100%">
      ${allowSame ? `<option value="" ${!value ? 'selected' : ''}>${sameAs(name)}</option>`
        : `<option value="none" ${value === 'none' ? 'selected' : ''}>Off (keywords only)</option>`}
      ${Object.entries(ai.providers).map(([k, p]) => `<option value="${k}" ${value === k ? 'selected' : ''} ${p.ready ? '' : 'disabled'}>${esc(p.label)}${p.ready ? ` · ${esc(p.model)}` : p.blocked ? ' (blocked: local only)' : ' (not set up)'}</option>`).join('')}
    </select>`;
  const cloud = providerCards(Object.entries(ai.providers).filter(([, p]) => !p.local)) + usageCard() + `
  <section class="section card">
    <h2 class="h">Daily budget</h2>
    <div class="route" style="margin-top:8px"><label class="field-label" style="margin:0" for="daily-cap">Daily budget (USD)</label>
      <input id="daily-cap" type="number" min="0" max="1000" step="0.5" value="${ai.daily_cap ?? ''}" data-change="daily-cap" aria-label="Daily budget (USD)" placeholder="No cap" style="width:100%"></div>
    <p class="hint">Applies to all cloud AI (Claude included) and resets at local midnight; leave empty for no cap.</p>
  </section>`;
  const media = ai.media_tasks || {};
  const pickMedia = (t, meta) => `<select id="media-${esc(t)}" data-media-task="${esc(t)}" aria-label="${esc(meta.label)} runs on" style="width:100%">
      ${meta.providers.map(k => { const p = ai.providers[k], ready = k === 'local' || p?.ready;
        return `<option value="${esc(k)}" ${(meta.selected || 'local') === k ? 'selected' : ''} ${ready ? '' : 'disabled'}>${esc(k === 'local' ? 'This computer' : p?.label || k)}${ready ? '' : ' (add a key in Cloud AI)'}</option>`; }).join('')}
    </select>`;
  const helperCell = t => t in (ai.helpers || {})
    ? `<select data-helper-task="${esc(t)}" aria-label="Helper for ${esc(media[t]?.label || ai.task_labels[t])}" style="width:100%">${helperOptions(t, mainOf(t, ai), ai.helpers[t])}</select>`
    : '<span class="faint" style="font-size:12.5px">—</span>';
  const row = (label, main, t) => `<div class="route route3"><span class="field-label" style="margin:0">${esc(label)}</span>${main}${t ? helperCell(t) : '<span></span>'}</div>`;
  const routing = `
  <section class="section card">
    <h2 class="h">Which AI does what</h2>
    <p class="hint">Each task runs on its AI. A <b>helper</b> works at the same time on big batches so they finish sooner: a cloud AI next to a local one, or this computer next to a cloud AI. ${tip('A smaller or local model often works well for categories. Ratings read whole transcripts, so a larger context window can help. Questions use the ratings choice unless you choose another model. Cloud runs show what is sent and the most they can cost before they start.')}</p>
    <div class="route route3 route-head"><span></span><span class="field-label" style="margin:0">Runs on</span><span class="field-label" style="margin:0">Helper</span></div>
    ${row('Default', pick('provider', ai.provider, false))}
    ${Object.entries(ai.task_labels).map(([t, label]) => row(label, pick(t, ai.tasks[t] || '', true), t)).join('')}
    ${Object.entries(media).map(([t, meta]) => row(meta.label, pickMedia(t, meta), t)).join('')}
    ${smallSummaryModel(ai) ? `<p class="banner" style="margin-top:12px">Summaries run on ${esc(smallSummaryModel(ai))}, a small model. Small models get some facts wrong (about 1 in 10 in a check against the videos). A cloud model or an 8B+ local model is more accurate.</p>` : ''}
    <p class="hint" id="media-sends">${esc(mediaSends(ai, Object.fromEntries(Object.entries(media).map(([t, m]) => [t, m.selected || 'local']))))}</p>
    <label class="check" style="margin-top:12px"><input type="checkbox" data-change="auto-index" ${ai.auto_index ? 'checked' : ''}>
      <span>Update the meaning index automatically after each task</span></label>
    <p class="hint">Off: Search and Ask show how much is not indexed yet, with an Update index button. On: every sync, details fetch, transcription, rating and summary is followed by an index update${tip('With a cloud embedding AI each update is a paid call and counts toward its rate limit, which is why it is off by default.')}.</p>
    <div class="actions"><button class="btn btn-dark btn-sm" data-act="ai-save-routes">Save</button></div>
  </section>
  <section class="section card">
    <h2 class="h">Night queue</h2>
    <label class="check" style="margin-top:8px"><input type="checkbox" data-change="night" id="night-on" ${ai.night.on ? 'checked' : ''}>
      <span>Rate and summarise long videos at night</span></label>
    <div class="route"><label class="field-label" style="margin:0" for="night-min">Longer than (minutes)</label>
      <input type="number" id="night-min" data-change="night" min="10" max="1440" step="5" value="${ai.night.minutes}" style="width:100%"></div>
    <div class="route"><label class="field-label" style="margin:0" for="night-at">Start at</label>
      <input type="time" id="night-at" data-change="night" value="${esc(ai.night.start)}" style="width:100%"></div>
    <div class="route"><label class="field-label" style="margin:0" for="night-end">End at</label>
      <input type="time" id="night-end" data-change="night" value="${esc(ai.night.end)}" style="width:100%"></div>
    <p class="hint">Long videos use a big share of a cloud AI's limits. With this on, Rate and Summarise run the shorter videos now and queue the long ones for the night, so daytime work isn't held up. At the end time a night task stops, and the videos it hasn't done wait for the next night. The task list shows them with <b>Run now</b>. ${tip('The dashboard must be running at night (for example as a background service: bash setup/service.sh install). Waiting tasks are kept if it is stopped or restarted; one whose start time passed while it was off runs if the night is still on, else the next night.')}</p>
  </section>`;
  return { cloud, routing };
}
// Settings → Cloud AI: what the cloud AIs were sent (llm.record_usage), today and over the last 30 days
async function loadUsage() {
  S.usage = 'loading';
  try { S.usage = await api('/api/ai/usage'); } catch (e) { S.usage = { error: e.message }; }
  if (route() === 'settings/cloud') refresh();
}
const tokens = n => n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n || 0);
function usageCard() {
  const U = S.usage, ai = S.data.ai;
  if (U === undefined) loadUsage();
  const head = `<h2 class="h">Usage</h2>`;
  if (!U || U === 'loading') return `<section class="section card">${head}<p class="note">Loading…</p></section>`;
  if (U.error) return `<section class="section card">${head}<p class="note">Could not load usage: ${esc(U.error)}</p></section>`;
  const label = t => ai.task_labels[t] || ai.media_tasks?.[t]?.label || (t === 'default' ? 'Other' : t);
  const money = r => r.unpriced === r.calls ? 'price unknown' : `$${r.cost < 0.01 && r.cost > 0 ? '<0.01' : r.cost.toFixed(2)}${r.unpriced ? ' + unpriced' : ''}`;
  const sum = rows => rows.reduce((t, r) => ({ calls: t.calls + r.calls, tokens_in: t.tokens_in + r.tokens_in, tokens_out: t.tokens_out + r.tokens_out,
    cost: t.cost + r.cost, unpriced: t.unpriced + r.unpriced, estimated: t.estimated + r.estimated }), { calls: 0, tokens_in: 0, tokens_out: 0, cost: 0, unpriced: 0, estimated: 0 });
  const cells = (r, name) => `<td data-label="Task">${name}</td><td class="r" data-label="Calls">${r.calls}</td>
    <td class="r" data-label="Tokens in">${r.estimated && r.tokens_in ? '≈ ' : ''}${tokens(r.tokens_in)}</td><td class="r" data-label="Tokens out">${r.estimated && r.tokens_out ? '≈ ' : ''}${tokens(r.tokens_out)}</td>
    <td class="r" data-label="Cost">${money(r)}</td>`;
  const table = (title, rows) => rows.length ? `<h3 style="font-size:14px;margin:18px 0 0">${title}</h3>
    <div class="tbl-wrap"><table class="tbl tbl-cards"><thead><tr><th>Task · model</th><th class="r">Calls</th><th class="r">Tokens in</th><th class="r">Tokens out</th><th class="r">Cost</th></tr></thead>
      <tbody>${rows.map(r => `<tr>${cells(r, `${esc(label(r.task))} <span class="faint">· ${esc(r.model)}</span>`)}</tr>`).join('')}</tbody>
      ${rows.length > 1 ? `<tfoot><tr>${cells(sum(rows), 'All')}</tr></tfoot>` : ''}</table></div>`
    : `<h3 style="font-size:14px;margin:18px 0 0">${title}</h3><p class="note">No cloud AI calls.</p>`;
  return `<section class="section card">${head}
    <p class="hint">Every call to a cloud AI, as the service reported it. ${tip('≈ marks counts estimated from the text length, for services that report none (Gemini embeddings). Costs use approximate list prices; models without one show price unknown. Models on this computer are free and not counted. Check the provider console for the exact bill.')}</p>
    ${table('Today', U.today)}${table('Last 30 days', U.days30)}
    <h3 style="font-size:14px;margin:18px 0 0">Rate limits</h3>
    ${(U.limits || []).length ? `<ul class="note" style="margin:6px 0 0;padding-left:18px">${U.limits.map(l =>
        `<li>${esc(l.service)}: one request every ${l.seconds} s</li>`).join('')}</ul>`
      : '<p class="note">No AI has asked us to slow down since the dashboard started.</p>'}
    <p class="hint">When a cloud AI replies that its limit is reached, calls to it are spaced out, then sped up again as they succeed. ${tip('Learned while the dashboard runs and forgotten when it restarts. A used-up daily quota is different: the task stops and Retry picks it up later.')}</p>
    <div class="actions"><button class="btn btn-sm" data-act="usage-refresh">Refresh</button></div></section>`;
}
function providerCards(providers) {
  const edit = S.ai.provider;
  return `<section class="section card"><h2 class="h">${providers.some(([, p]) => p.local) ? 'Local AI providers' : 'Cloud AI providers'}</h2>
    ${providers.map(([k, p]) => `<div class="prov"><div><span class="dot ${p.ready ? 'ok' : ''}"></span><b style="font-weight:500">${esc(p.label)}</b>
      <span class="faint" style="font-size:12.5px">${p.ready ? ' · ' + esc(p.model) : p.local ? ' · runs on this computer, free' : ' · needs an API key'}</span></div>
      <button class="btn btn-sm" data-act="ai-edit" data-p="${k}">${edit === k ? 'Close' : p.ready ? 'Edit' : 'Set up'}</button></div>${edit === k ? aiEditor(k, p) : ''}`).join('')}</section>`;
}
function viewGeneral() {
  const ai = S.data.ai;
  return `
  <section class="section card">
    <h2 class="h">Display</h2>
    <div class="route" style="margin-top:8px"><label class="field-label" style="margin:0">Playback speed</label>
      <select data-change="speed" aria-label="Playback speed" style="width:100%">${SPEEDS.map(x => `<option value="${x}" ${x === S.speed ? 'selected' : ''}>${sx(x)}${x === 1 ? ' (normal)' : ''}</option>`).join('')}</select></div>
    <div class="route"><label class="field-label" style="margin:0">Theme</label>
      <select data-change="theme" aria-label="Theme" style="width:100%">${[['auto', 'Match this computer'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<option value="${k}" ${S.theme === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <label class="check" style="margin-top:12px"><input type="checkbox" data-change="show-descriptions" ${ai.show_descriptions ? 'checked' : ''}>
      <span>Show descriptions in the video panel</span></label>
    <p class="hint">Descriptions are collapsed by default in each video panel.</p>
    <p class="hint">Display options ${tip('Watch times use this speed by default; the Home page can change it too. Display settings are saved in this browser.')}</p>
  </section>
  ${remoteCard()}
  <section class="section card">
    <h2 class="h">Developer</h2>
    <label class="check" style="margin-top:8px"><input type="checkbox" data-change="developer" ${ai.developer ? 'checked' : ''}>
      <span>Developer mode</span></label>
    <p class="hint">Adds a Developer card to Settings → Storage: where every data file lives, each database table with its rows and size, and which protections are on. It shows paths only; it never opens or sends your keys or cookies.</p>
  </section>
  <section class="section card">
    <h2 class="h">API reference</h2>
    <p class="note">Every endpoint the dashboard uses, with a Try it out button. It works offline and needs this same access.</p>
    <div class="actions"><a class="btn btn-sm" href="/docs/api" target="_blank" rel="noopener">Open the API reference ↗</a></div>
  </section>`;
}
// Open from my phone (GET/POST /api/remote): one Tailscale name added to the allowed hosts; the token stays required
async function loadRemote() {
  S.remote = 'loading';
  try { S.remote = await api('/api/remote'); } catch (e) { S.remote = { error: e.message }; }
  if (route().startsWith('settings')) refresh();
}
function remoteCard() {
  if (S.remote === undefined) loadRemote();
  const r = S.remote, port = location.port || '8765';
  const head = '<section class="section card" id="remote"><h2 class="h">Open from my phone</h2>';
  if (!r || r === 'loading') return head + '<p class="faint">Loading…</p></section>';
  if (r.error) return head + `<p class="warn-text">${esc(r.error)}</p></section>`;
  if (!r.local) return head + `<p class="note">On for <b>${esc(r.host)}</b>. Phone access is turned on or off on the computer running YourTube.</p></section>`;
  if (!r.host) return head + `
    <p class="note">Use YourTube on your phone, at home or away, while this computer does the work. It goes through <b>Tailscale</b>, a free private network between your own devices; the access link is still needed. Off until you turn it on.</p>
    <ol class="remote-steps">
      <li>Install Tailscale on this computer and on your phone, signed in to the same account, and turn on <b>HTTPS certificates</b> in the Tailscale admin console (DNS page).</li>
      <li>On this computer, run <code>tailscale serve --bg ${esc(port)}</code>. <b>Never use <code>tailscale funnel</code></b>: it puts the dashboard on the public internet.</li>
      <li>Turn it on here with this computer's Tailscale name.</li>
    </ol>
    <div class="route" style="margin-top:10px"><label class="field-label" for="remote-host" style="margin:0">Tailscale name</label>
      <input id="remote-host" type="text" value="${esc(r.detected || '')}" placeholder="my-pc.tail1234.ts.net" autocomplete="off" spellcheck="false" style="width:100%"></div>
    ${r.detected ? '' : '<p class="hint">Tailscale was not found on this computer, or is not signed in. The name is shown in the Tailscale app, under this computer.</p>'}
    <div class="actions" style="margin-top:10px"><button class="btn btn-sm btn-dark" data-act="remote-on">Turn on</button></div></section>`;
  return head + `
    <p class="note">On for <b>https://${esc(r.host)}</b> (with <code>tailscale serve --bg ${esc(port)}</code> running on this computer).</p>
    <p class="note" style="margin-top:8px">Open this link <b>once</b> on your phone; after that the phone remembers it. It holds your access token: send it only to your own phone.</p>
    <div class="remote-link"><input id="remote-link" type="text" readonly value="${esc(r.link || '')}" aria-label="Access link for the phone">
      <button class="btn btn-sm" data-act="remote-copy">Copy</button></div>
    <p class="hint">Then use your browser's <b>Install app</b> (Android) or <b>Share → Add to Home Screen</b> (iPhone) to open it like an app.</p>
    <div class="actions" style="margin-top:10px"><button class="btn btn-sm" data-act="remote-off">Turn off</button></div></section>`;
}
function viewScoring() {
  const ai = S.data.ai, formula = ratingFormula(ai.rating_formula || {});
  return `<section class="section card">
    <h2 class="h">How scores are calculated</h2>
    <p class="hint">Score formula ${tip('Quality combines depth, time value and freshness. Fit adjusts the result with an interest penalty or bonus.')}</p>
    <div class="ai-grid">
      ${[['depth','Depth weight'],['value','Time value weight'],['freshness','Freshness weight']].map(([key,label]) => `<div><label class="field-label" for="formula-${key}">${label} (%)</label><input id="formula-${key}" type="number" min="0" max="100" step="1" data-formula="${key}" value="${Math.round(formula[key]*100)}"></div>`).join('')}
      <div><label class="field-label" for="formula-interest_penalty">Interest penalty</label><input id="formula-interest_penalty" type="number" min="0" max="5" step="0.1" data-formula="interest_penalty" value="${formula.interest_penalty}"></div>
      <div><label class="field-label" for="formula-interest_bonus">Interest bonus</label><input id="formula-interest_bonus" type="number" min="0" max="2" step="0.1" data-formula="interest_bonus" value="${formula.interest_bonus}"></div>
    </div>
    <div class="kv-line" id="formula-example">Example: ${formulaExample(formula)}</div>
    <div class="actions"><button class="btn btn-dark btn-sm" data-act="formula-save">Save</button><button class="btn btn-sm" data-act="formula-reset">Reset to default</button></div>
  </section>
  ${tasteCard()}`;
}
// Decisions recorded for a future taste model (storage.event_counts); about TASTE_NEEDED make it worth building
const TASTE_NEEDED = 300;
function tasteCard() {
  const t = S.data.taste || { decisions: 0, opened: 0 };
  const pct = Math.min(100, Math.round(t.decisions / TASTE_NEEDED * 100));
  return `<section class="section card"><h2 class="h">Learning from your choices</h2>
    <p class="note">YourTube keeps a record of what you open, finish, skip and re-sort, so it can later learn your taste from what you do, not only from what you wrote under About you. It stays on this computer and is never sent to an AI or anywhere else.</p>
    <div class="kv-line" style="margin-top:8px"><b>${plural(t.decisions, 'decision')}</b> recorded (finished, skipped, or taken back)${t.opened ? `, ${plural(t.opened, 'video')} opened` : ''}${t.since ? ` since ${esc(shortDate(new Date(t.since.replace(' ', 'T') + 'Z')))}` : ''}.</div>
    <div class="meter" style="margin-top:8px" role="img" aria-label="${pct}% of the decisions needed"><i style="width:${pct}%"></i></div>
    <p class="hint">Recommendations from your choices need about ${TASTE_NEEDED} decisions to beat the AI ratings; until then the AI ratings are used as they are.</p>
  </section>`;
}
function viewAbout() {
  const ai = S.data.ai;
  const langs = ai.languages || [];
  const curLang = ai.language || 'English';
  const redo = S.data.other_language || {};
  const redoSummaries = redo.summaries?.length || 0, redoRatings = redo.ratings?.length || 0;
  const otherNote = (redoSummaries || redoRatings) ? `<div class="kv-line">${[redoSummaries ? plural(redoSummaries, 'summary') : '', redoRatings ? plural(redoRatings, 'rating') : ''].filter(Boolean).join(' and ')} are in another language. <button class="btn-text" style="padding:0;height:auto" data-act="redo-language">Redo in ${esc(curLang)}</button></div>` : '';
  const customLang = (curLang && !langs.includes(curLang)) ? curLang : null;
  const langOptions = [
    ...(customLang ? [`<option value="${esc(customLang)}" selected>${esc(customLang)} (custom)</option>`] : []),
    ...langs.map(l => `<option value="${esc(l)}" ${curLang === l ? 'selected' : ''}>${esc(l)}</option>`)
  ].join('');
  const interests = ai.interests || '';
  const currentInterests = S.about.current ?? interests;
  const voiceAvailable = !!S.data.voice;
  const voiceHint = "Voice input needs local transcription. Run: bash setup/setup.sh --local-ai";
  return `<section class="section card">
    <h2 class="h">About you${S.data.libraries.length > 1 ? ` · ${esc(S.lib ? libName(S.lib) : libName(1))}` : ''}</h2>
    ${S.data.libraries.length > 1 ? `<p class="note">Library-specific interests ${tip(`Ratings judge each video against its library's goals.${S.lib ? '' : ` “All libraries” is selected: this edits ${libName(1)}.`}`)}</p>` : ''}
    <div class="ai-grid">
      <div class="full" style="padding:14px;border:1px solid var(--line);border-radius:8px;background:var(--sunken)">
        <label class="field-label" for="ai-look">What are you looking for?</label>
        <textarea id="ai-look" rows="3" placeholder="Say or type it in your own words: what you want to learn, your level, what to skip, and why">${esc(S.about.look)}</textarea>
        <div class="actions" style="margin-top:8px">
          <button type="button" class="btn btn-sm" data-act="voice-rec" aria-label="Record your answer" ${voiceAvailable ? '' : `disabled title="${esc(voiceHint)}"`}>${S.about.recording ? `<span class="rec-dot" aria-hidden="true"></span>■ Stop ${clock(S.about.seconds)}` : '🎙 Record'}</button>
          ${!voiceAvailable ? `<span class="hint" title="${esc(voiceHint)}">Voice unavailable · Run <code>bash setup/setup.sh --local-ai</code></span>` : ''}
          <button type="button" class="btn btn-dark btn-sm" data-act="interests-draft" ${!S.about.look.trim() || S.about.recording ? 'disabled' : ''}>${S.about.drafting ? '<span class="spin" style="display:inline-block"></span> Writing…' : 'Write my interests with AI'}</button>
        </div>
        <div class="hint warn-text" role="status" aria-live="polite" style="margin-top:6px">${esc(S.about.error)}</div>
        ${S.about.suggestion ? `<div style="margin-top:12px;padding:12px;background:var(--raised);border:1px solid var(--line);border-radius:8px"><div class="field-label">Suggested interests</div><pre style="white-space:pre-wrap;font:inherit;margin:6px 0 10px">${esc(S.about.suggestion)}</pre><div class="actions"><button type="button" class="btn btn-dark btn-sm" data-act="interests-use">Use this</button><button type="button" class="btn btn-sm" data-act="interests-edit">Edit</button><button type="button" class="btn-text" data-act="interests-discard">Discard</button></div></div>` : ''}
      </div>
      <div class="full">
        <div style="display:flex;justify-content:space-between;align-items:baseline">
          <label class="field-label" for="ai-interests">Learning interests ${tip('Ratings favour videos that fit these interests.')}</label>
          <span id="ai-interests-count" class="hint" style="font-size:12px">${currentInterests.length} / 2000</span>
        </div>
        <textarea id="ai-interests" rows="3" placeholder="e.g. Building AI agents and RAG in Python, system design for interviews. Not interested in crypto or AI news hype.">${esc(currentInterests)}</textarea>
        <div id="ai-interests-err" class="hint warn-text" style="margin-top:4px;display:none"></div>
      </div>
      <div><label class="field-label" for="ai-lang">Response language</label>
        <select id="ai-lang">${langOptions}</select>
        ${otherNote}</div>
      <div></div>
    </div>
    <div class="actions"><button class="btn btn-dark btn-sm" data-act="ai-save-prefs">Save</button></div>
  </section>`;
}
const SETTINGS_PAGES = [['general', 'General'], ['about', 'About you'], ['routing', 'AI by task'], ['cloud', 'Cloud AI'], ['local', 'Local AI'], ['sync', 'Sync and details'], ['storage', 'Storage'], ['scoring', 'Scoring']];
function settingsNav(cur) {
  const descriptions = {
    general: 'Choose how the dashboard looks and how watch times are shown.',
    about: 'Set the learning interests used to rate videos and shape suggestions.',
    routing: 'Choose which AI handles each task and whether it has a helper.',
    cloud: 'Set up cloud AI providers for tasks that use online models.',
    local: 'Check local models and tools available on this computer.',
    sync: 'Choose what YourTube fetches when playlists are synced.',
    storage: 'See what YourTube keeps on this computer, and manage backups, caches and exports.',
    scoring: 'Adjust how video ratings weigh depth, value, freshness and fit, and check how accurate the AI is.'
  };
  return `<div class="eyebrow">Settings</div><h1 class="display">Settings<em>${SETTINGS_PAGES.find(([k]) => k === cur)?.[1] || 'General'}</em></h1>
    <p class="lede">${descriptions[cur] || descriptions.general}</p>
    <div class="settings-layout"><nav class="settings-side" aria-label="Settings sections">${SETTINGS_PAGES.map(([k, label]) => `<a class="${cur === k ? 'on' : ''}" href="#/settings/${k}"${cur === k ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav><div class="settings-content">`;
}
function settingsContent(section) {
  if (section === 'general') return viewGeneral() + '</div></div>';
  if (section === 'about') return viewAbout() + '</div></div>';
  if (section === 'scoring') return viewScoring() + accuracyCard() + '</div></div>';
  if (section === 'sync') return viewSyncSettings() + '</div></div>';
  if (section === 'storage') return viewStorage() + '</div></div>';
  const ai = viewAI();
  return (section === 'cloud' ? ai.cloud : section === 'local' ? viewLocal() + providerCards(Object.entries(S.data.ai.providers).filter(([, p]) => p.local)) : ai.routing) + '</div></div>';
}
function storageBytes(bytes) {
  bytes = Number(bytes) || 0;
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024, i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[i]}`;
}
function storageDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value || 'Unknown date') : date.toLocaleString();
}
async function loadStorage() {
  try {
    S.storage = await api('/api/files');
    if (S.data.ai.developer) S.storage.developer = await api('/api/files/developer').catch(e => ({ error: e.message }));
  }
  catch (e) { S.storage = { error: e.message }; }
  if (route() === 'settings/storage') refresh();
}
function viewStorage() {
  const data = S.storage;
  if (!data) return '<section class="section card"><p class="note">Loading storage details…</p></section>';
  if (data.error) return `<section class="section card"><p class="warn-text">${esc(data.error)}</p><button class="btn btn-sm" data-act="storage-refresh">Try again</button></section>`;
  const areas = (data.areas || []).map(a => `<tr><td data-label="Area">${esc(a.label)}</td><td class="r" data-label="Size">${storageBytes(a.bytes)}</td><td class="r" data-label="Files">${Number(a.files) || 0}</td><td class="r" data-label="Action">${a.clearable ? `<button class="btn btn-sm" data-act="storage-clear" data-key="${esc(a.key)}" data-label="${esc(a.label)}">Clear</button>` : '—'}</td></tr>`).join('');
  const backups = (data.backups || []).map(b => `<tr><td data-label="Date">${esc(storageDate(b.created))}</td><td class="r" data-label="Size">${storageBytes(b.bytes)}</td><td class="r" data-label="Videos">${Number(b.videos) || 0}</td><td class="r" data-label="Actions" style="white-space:nowrap"><button class="btn btn-sm" data-act="storage-restore" data-name="${esc(b.name)}" data-date="${esc(storageDate(b.created))}">Restore</button> <button class="btn btn-sm" data-act="storage-delete" data-area="backups" data-name="${esc(b.name)}">Delete</button></td></tr>`).join('');
  const exports = (data.exports || []).map(x => `<tr><td data-label="Name">${esc(x.name)}</td><td data-label="Date">${esc(storageDate(x.created))}</td><td class="r" data-label="Size">${storageBytes(x.bytes)}</td><td class="r" data-label="Actions" style="white-space:nowrap"><a class="btn btn-sm" href="/files/exports/${encodeURIComponent(x.name)}" download>Download</a> <button class="btn btn-sm" data-act="storage-delete" data-area="exports" data-name="${esc(x.name)}">Delete</button></td></tr>`).join('');
  const playlists = (data.playlists || []).map(p => `<tr><td data-label="Playlist"><a href="#/sources">${esc(p.title)}</a></td><td class="r" data-label="Videos">${Number(p.videos) || 0}</td><td class="r" data-label="Size">${storageBytes(p.bytes)}</td><td data-label="Status">${p.archived ? 'Archived' : ''}</td></tr>`).join('');
  return `<section class="section card storage-card"><h2 class="h">On this computer</h2><p class="note">Data folder: <code>${esc(data.data_dir || '')}</code></p>
    <div class="tbl-wrap"><table class="tbl tbl-cards"><thead><tr><th>Area</th><th class="r">Size</th><th class="r">Files</th><th class="r">Action</th></tr></thead><tbody>${areas || '<tr><td colspan="4">No storage areas found.</td></tr>'}</tbody></table></div></section>
    ${viewStorageDatabase(data)}${data.developer ? viewStorageDeveloper(data) : ''}
    <section class="section card storage-card"><h2 class="h">By playlist</h2><p class="note">Transcripts, search pieces and vectors per playlist (estimate). A video in two playlists counts in both. Finished playlists can be archived on the Playlists page to free this space.</p>
    <div class="tbl-wrap"><table class="tbl tbl-cards"><thead><tr><th>Playlist</th><th class="r">Videos</th><th class="r">Size</th><th>Status</th></tr></thead><tbody>${playlists || '<tr><td colspan="4">No playlists yet.</td></tr>'}</tbody></table></div></section>
    <section class="section card storage-card"><h2 class="h">Backups</h2><p class="note">A backup includes your library and taxonomy, but not API keys.</p><div class="actions"><button class="btn btn-dark btn-sm" data-act="storage-backup">Back up now</button></div>
    <div class="tbl-wrap"><table class="tbl tbl-cards"><thead><tr><th>Date</th><th class="r">Size</th><th class="r">Videos</th><th class="r">Actions</th></tr></thead><tbody>${backups || '<tr><td colspan="4">No backups yet.</td></tr>'}</tbody></table></div></section>
    <section class="section card storage-card"><h2 class="h">Exports</h2><div class="tbl-wrap"><table class="tbl tbl-cards"><thead><tr><th>Name</th><th>Date</th><th class="r">Size</th><th class="r">Actions</th></tr></thead><tbody>${exports || '<tr><td colspan="4">No exports yet.</td></tr>'}</tbody></table></div></section>`;
}
function viewStorageDeveloper(data) {
  const dev = data.developer;
  if (dev.error) return `<section class="section card storage-card"><h2 class="h">Developer</h2><p class="warn-text">${esc(dev.error)}</p></section>`;
  const p = dev.protection || {};
  const pathRow = (label, path) => `<tr><td data-label="What">${esc(label)}</td><td data-label="Path"><code>${esc(path)}</code></td><td class="r" data-label="Action"><button class="btn btn-sm" data-act="storage-copy-path" data-path="${esc(path)}">Copy</button></td></tr>`;
  const paths = [pathRow('Data folder', data.data_dir || ''), ...(data.areas || []).map(a => pathRow(a.label, a.path || ''))].join('');
  const tables = (dev.tables || []).map(t => `<tr><td data-label="Table"><code>${esc(t.name)}</code></td><td class="r" data-label="Rows">${t.rows == null ? '—' : Number(t.rows).toLocaleString()}</td><td class="r" data-label="Size">${t.bytes == null ? 'size unknown' : storageBytes(t.bytes)}</td></tr>`).join('');
  const on = v => v ? 'on' : 'off';
  return `<section class="section card storage-card"><h2 class="h">Developer</h2>
    <p class="note">Protections: access token ${on(p.token)} · listening on ${esc(p.host || '')} · POST header check ${on(p.post_header)} · ${plural(Number(p.keys) || 0, 'API key')} stored (hidden) · local only ${on(p.local_only)}</p>
    ${dev.can_open ? '<div class="actions"><button class="btn btn-sm" data-act="storage-open-folder">Open data folder</button></div>' : '<p class="note">Open data folder works only from a browser on this computer, outside Docker. Use Copy instead.</p>'}
    <div class="tbl-wrap"><table class="tbl tbl-cards"><thead><tr><th>What</th><th>Path</th><th class="r">Action</th></tr></thead><tbody>${paths}</tbody></table></div>
    <div class="tbl-wrap"><table class="tbl tbl-cards"><thead><tr><th>Table</th><th class="r">Rows</th><th class="r">Size</th></tr></thead><tbody>${tables || '<tr><td colspan="3">No tables.</td></tr>'}</tbody></table></div></section>`;
}
function viewStorageDatabase(data) {
  const all = data.database || [];
  if (!all.length) return '';
  const parts = all.filter(g => g.key !== 'free'), free = all.find(g => g.key === 'free');
  const known = parts.every(g => g.bytes != null), most = Math.max(0, ...parts.map(g => Number(g.bytes) || 0));
  const rows = parts.map(g => `<tr><td data-label="Part">${esc(g.label)}</td>${known ? `<td data-label="Share"><div class="storage-bar"><span style="width:${most ? Math.round(g.bytes / most * 1000) / 10 : 0}%"></span></div></td>` : ''}<td class="r" data-label="Size">${known ? storageBytes(g.bytes) : 'size unknown'}</td><td class="r" data-label="Rows">${Number(g.rows || 0).toLocaleString()} rows</td></tr>`).join('');
  const old = Number(data.other_vectors) || 0;
  return `<section class="section card storage-card"><h2 class="h">Inside the database</h2>
    ${known ? '' : '<p class="note">This SQLite build can’t measure sizes; row counts only.</p>'}
    <div class="tbl-wrap"><table class="tbl tbl-cards"><tbody>${rows}</tbody></table></div>
    ${known && free?.bytes > 0 ? `<p class="note">Free space inside the file: ${storageBytes(free.bytes)}</p>` : ''}
    ${old > 0 ? `<p class="note">Vectors from embedding models you no longer use: ${storageBytes(old)}.</p><div class="actions"><button class="btn btn-sm" data-act="storage-prune" data-size="${esc(storageBytes(old))}">Drop old vectors</button></div>` : ''}</section>`;
}
function viewSyncSettings() {
  const ai = S.data.ai;
  return `<section class="section card"><h2 class="h">Sync and details</h2>
    <label class="check" style="margin-top:12px"><input type="checkbox" data-change="details-after-sync" ${S.data.details_after_sync ? 'checked' : ''}>
      <span>Fetch details for new videos after each sync ${tip('Fetch descriptions, chapters and captions for up to 50 new videos per sync.')}</span></label>
    <label class="check" style="margin-top:10px"><input type="checkbox" data-change="use-descriptions" ${S.data.use_descriptions ? 'checked' : ''}>
      <span>Use descriptions in search and AI ${tip('Descriptions are included with captions. Turn this off if they are mostly links and sponsor text.')}</span></label>
    <label class="check" style="margin-top:10px"><input type="checkbox" id="ai-auto" ${ai.auto_after_sync ? 'checked' : ''}>
      <span>Suggest categories for new videos after each sync ${tip('After each playlist sync, suggest categories for new unsorted videos.')}</span></label>
    <div class="actions"><button class="btn btn-dark btn-sm" data-act="ai-save-prefs">Save</button></div>
  </section>`;
}
async function loadLocal() {
  try { S.local = await api('/api/local/status'); } catch (e) { S.local = { error: e.message }; }
  if (route().startsWith('settings/')) refresh();
}
function viewLocal() {
  const L = S.local, ai = S.data.ai, running = !!S.data.job.running;
  if (!L) return `<section class="section card"><h2 class="h">Local AI on this computer</h2><p class="note"><span class="spin" style="display:inline-block"></span> Checking this computer…</p></section>`;
  if (L.error) return `<section class="section card"><h2 class="h">Local AI on this computer</h2><p class="note warn-text">${esc(L.error)}</p></section>`;
  const row = (ok, label, detail) => `<div class="prov"><div><span class="dot ${ok ? 'ok' : ''}"></span><b style="font-weight:500">${label}</b>
    <span class="faint" style="font-size:12.5px"> · ${esc(detail)}</span></div><span></span></div>`;
  const have = new Set((L.ollama.models || []).map(m => m.name));
  const current = ai.providers.ollama.model;
  const useBtn = name => current === name && ai.provider === 'ollama'
    ? '<span class="vb vb-watch">In use</span>'
    : `<button class="btn btn-sm" data-act="local-use" data-model="${esc(name)}">Use</button>`;
  return `
  <section class="section card">
    <h2 class="h">Local AI on this computer</h2>
    <p class="note">Local AI ${tip('Run models on your own machine with Ollama: free, private and works offline. Run bash setup/setup.sh --local-ai (Windows: setup/setup.ps1 -LocalAI) to set up Ollama and a suitable model.')} <a href="#/help">Setup guide and downloads →</a></p>
    <div style="margin-top:8px">
      ${row(L.gpu.ok, 'GPU', L.gpu.detail)}
      ${row(L.memory.ok, 'Memory', L.memory.detail)}
      ${row(L.ollama.ok, 'Ollama', L.ollama.detail)}
      ${row(L.ffmpeg.ok, 'ffmpeg', L.ffmpeg.detail)}
      ${row(L.whisper.ok, 'Speech-to-text', L.whisper.detail)}
    </div>
    ${!L.ollama.installed ? `<div class="banner"><span>Install Ollama: <code>curl -fsSL https://ollama.com/install.sh | sh</code> (macOS and Windows: ollama.com/download), then click Check again.</span></div>`
      : !L.ollama.running ? `<div class="banner"><span>Ollama is installed but not running. Start it with <code>ollama serve</code>.</span></div>` : ''}
    ${L.ollama.running ? `
      <h3 style="font-size:14px;margin:22px 0 4px">Models</h3>
      ${(L.ollama.models || []).map(m => `<div class="prov"><div><b style="font-weight:500">${esc(m.name)}</b>
        <span class="faint" style="font-size:12.5px"> · ${m.size_gb} GB${m.params ? ' · ' + esc(m.params) : ''}${m.quant ? ' · ' + esc(m.quant) : ''}</span></div>${useBtn(m.name)}</div>`).join('')}
      ${L.recommended.filter(r => !have.has(r.model)).map(r => `<div class="prov"><div>${r.best ? '<span class="vb vb-watch" style="margin-right:6px">Best fit</span>' : ''}<b style="font-weight:500">${esc(r.model)}</b>
        <span class="faint" style="font-size:12.5px"> · ${esc(r.size)} · ${esc(r.why)}${r.fits_gpu ? '' : ' Too big for this GPU: runs partly on the CPU.'}</span></div>
        <button class="btn btn-sm ${r.best ? 'btn-dark' : ''}" data-act="local-pull" data-model="${esc(r.model)}" data-job-btn>Download</button></div>`).join('')}
      <div class="actions"><label class="field-label" for="local-model">Model name</label><input type="text" id="local-model" placeholder="e.g. gemma4:e2b" style="width:260px">
        <button class="btn btn-sm" data-act="local-pull" data-job-btn>Download</button></div>` : ''}
    <div class="route" style="margin-top:14px"><label class="field-label" style="margin:0">Speech model</label>
      <select data-change="asr-model" aria-label="Speech model" style="width:100%">${[['auto', 'Auto: large-v3-turbo on a GPU, small on the CPU'], ['large-v3-turbo', 'large-v3-turbo (best; ~1.6 GB)'],
        ['small', 'small (faster on CPU; ~0.5 GB)'], ['medium', 'medium (~1.5 GB)']].map(([k, l]) => `<option value="${k}" ${ai.asr_model === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    ${L.ollama.running ? `<div class="route"><label class="field-label" style="margin:0">Slide model</label>
      <select data-change="vision-model" aria-label="Slide model" style="width:100%"><option value="" ${!ai.vision_model ? 'selected' : ''}>Same as the text model${ai.providers.ollama.model ? ` (${esc(ai.providers.ollama.model)})` : ''}</option>
        ${(L.ollama.models || []).map(m => `<option value="${esc(m.name)}" ${ai.vision_model === m.name ? 'selected' : ''} ${m.vision ? '' : 'disabled'}>${esc(m.name)}${m.vision ? '' : ' (no image support)'}</option>`).join('')}</select></div>
    <div class="route"><label class="field-label" style="margin:0">Frame quality</label>
      <select data-change="visual-height" aria-label="Frame quality" style="width:100%">${[[480, '480p (default, smaller downloads)'], [720, '720p (small text, ~2× download)']].map(([k, l]) => `<option value="${k}" ${ai.visual_height === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}
    ${viewEmbed(L, running)}
    <label class="check" style="margin-top:16px"><input type="checkbox" data-change="local-only" ${ai.local_only ? 'checked' : ''}>
      <span><b style="font-weight:500">Local only</b></span> ${tip('Never send anything to a cloud AI (Claude, Gemini or hosted open-weight models).')}</label>
    <div class="actions"><button class="btn-text" data-act="local-check">Check again</button></div>
    <div id="job"></div>
  </section>`;
}
function viewEmbed(L, running) {
  const E = L.embed;
  if (!E) return '';
  const pct = E.pieces ? Math.round(E.embedded / E.pieces * 100) : 0;
  const state = !L.ollama.running ? 'Ollama is not running: questions and search use keywords only.'
    : !E.installed ? `${E.model} isn't downloaded yet: questions and search use keywords only.`
    : !E.pieces ? 'Nothing to index yet: sync a playlist and fetch details.'
    : E.embedded >= E.pieces ? `All ${E.pieces} pieces indexed.` : `${E.embedded} of ${E.pieces} pieces indexed (${pct}%). The rest are added with Update index${S.data.ai.auto_index ? ' or after the next task' : ''}.`;
  const known = E.choices.some(c => c.model === E.model) ? E.choices : [{ model: E.model, size: '', why: 'Your choice.', installed: E.installed }, ...E.choices];
  return `
    <h3 style="font-size:14px;margin:22px 0 4px">Meaning-based search</h3>
    <p class="note">Meaning index ${tip('Ask and Search → By meaning finds pieces by what they mean, in any language, using a small embedding model. It updates when you click Update index, or after each task if that is turned on in Settings → Which AI does what.')}</p>
    <div class="prov"><div><span class="dot ${E.installed && E.embedded >= E.pieces && E.pieces ? 'ok' : ''}"></span><b style="font-weight:500">Index</b>
      <span class="faint" style="font-size:12.5px"> · ${esc(state)}</span></div><span></span></div>
    ${E.pieces ? `<div class="progress" style="margin:6px 0 4px"><i style="width:${pct}%"></i></div>` : ''}
    ${L.ollama.running ? known.map(c => `<div class="prov"><div>${c.model === E.model ? '<span class="vb vb-watch" style="margin-right:6px">In use</span>' : ''}<b style="font-weight:500">${esc(c.model)}</b>
      <span class="faint" style="font-size:12.5px">${c.size ? ' · ' + esc(c.size) : ''} · ${esc(c.why)}</span></div>
      <span style="display:flex;gap:6px">${!c.installed ? `<button class="btn btn-sm ${c.model === E.model ? 'btn-dark' : ''}" data-act="local-pull" data-model="${esc(c.model)}" data-job-btn>Download</button>` : ''}
        ${c.model !== E.model && c.installed ? `<button class="btn btn-sm" data-act="embed-use" data-model="${esc(c.model)}">Use</button>` : ''}</span></div>`).join('') : ''}
    ${L.ollama.running && E.installed ? `<div class="actions">
      <button class="btn btn-sm" data-act="embed-run" data-job-btn>Update index</button>
      <button class="btn btn-sm" data-act="embed-rebuild" data-job-btn title="Embed every piece again, e.g. after an Ollama or model update">Rebuild</button></div>` : ''}`;
}
function aiEditor(k, p) {
  const models = [...new Set([...(p.models || []), ...(S.ai.models[k] || [])])];
  const keyNote = p.key_source === 'saved' ? 'A key is saved. Leave blank to keep it.'
    : p.key_source === 'env' ? `Using ${esc(p.env)} from your environment.` : p.needs_key ? 'Required.' : 'Optional for local servers.';
  return `<div class="ai-grid" style="padding:4px 0 18px">
    <div><label class="field-label" for="ai-model">Model</label>
      <input id="ai-model" type="text" list="ai-models" value="${esc(p.model)}" placeholder="${p.local ? 'e.g. llama3.1:8b' : 'model name'}">
      <datalist id="ai-models">${models.map(m => `<option value="${esc(m)}">`).join('')}</datalist>
      ${p.kind === 'openai' || p.kind === 'ollama' ? `<button class="btn-text" style="padding:0;margin-top:4px" data-act="ai-models" data-p="${k}">List models from server</button>` : ''}</div>
    ${p.kind === 'openai' || p.kind === 'ollama' ? `<div><label class="field-label" for="ai-base">Server URL</label>
      <input id="ai-base" type="text" value="${esc(p.base_url)}" placeholder="${p.kind === 'ollama' ? 'http://localhost:11434' : 'https://…/v1'}"></div>` : '<div></div>'}
    ${p.kind === 'ollama' ? `<div><label class="field-label" for="ai-ctx">Context size (tokens)</label>
      <input id="ai-ctx" type="number" min="2048" max="131072" step="1024" value="${p.num_ctx}">
      <div class="hint" style="margin-top:6px">Context size ${tip('How much transcript the model reads at once. Larger values use more memory; 8192 suits a 4 GB GPU.')}</div></div><div></div>` : ''}
    <div class="full"><label class="field-label" for="ai-key">API key</label>
      <input id="ai-key" type="password" autocomplete="off" value="${esc(S.ai.key)}" data-input="ai-key" placeholder="${p.key_source ? '••••••••' : ''}">
      <div class="hint" style="margin-top:6px">${keyNote} Stored only in <code>settings.json</code> on this computer.
        ${p.key_source === 'saved' ? `<button class="btn-text" style="padding:0;height:auto" data-act="ai-clear-key" data-p="${k}">Remove saved key</button>` : ''}</div></div>
    ${p.local ? `<p class="hint full" style="margin:0">Install ${k === 'ollama' ? '<a href="https://ollama.com" target="_blank" rel="noopener">Ollama</a>, then run <code>ollama pull llama3.1:8b</code>' : 'LM Studio, load a model and start its local server'}. Smaller models make more mistakes.</p>` : ''}
    <div class="actions full" style="margin-top:0">
      <button class="btn btn-dark btn-sm" data-act="ai-save" data-p="${k}">Save</button>
      <button class="btn btn-sm" data-act="ai-test" data-p="${k}">Save and test</button>
      <span id="ai-status" class="status-line"></span>
    </div>
  </div>`;
}
function aiEditorBody(k) {
  const config = {};
  if ($('#ai-model')) config.model = $('#ai-model').value;
  if ($('#ai-base')) config.base_url = $('#ai-base').value;
  if ($('#ai-ctx')) config.num_ctx = +$('#ai-ctx').value;
  if ($('#ai-key') && $('#ai-key').value.trim()) config.api_key = $('#ai-key').value.trim();
  const body = { edit: k, config };
  // The first AI you set up becomes the default
  if (S.data.ai.provider === 'none' || !S.data.ai.providers[S.data.ai.provider]) body.provider = k;
  return body;
}
function aiPrefsBody() {
  const body = {};
  if ($('#ai-interests')) body.interests = $('#ai-interests').value;
  if ($('#ai-lang')) body.language = $('#ai-lang').value;
  if ($('#ai-auto')) body.auto_after_sync = $('#ai-auto').checked;
  return body;
}
// The AI a task runs on: the media choice, its own choice, the task it follows, or the default (from the page's selects when given)
function mainOf(t, ai, live) {
  if (ai.media_tasks?.[t]) return live?.media?.[t] ?? (ai.media_tasks[t].selected || 'local');
  const own = live ? live.tasks[t] : ai.tasks[t];
  if (own) return own;
  const f = ai.task_follows?.[t];
  return f ? mainOf(f, ai, live) : (live ? live.provider : ai.provider);
}
// A helper must sit on the other side of the main AI (cloud next to local, local next to cloud) and be set up
function helperOptions(t, main, value) {
  const ai = S.data.ai, meta = ai.media_tasks?.[t];
  const isLocal = k => k === 'local' || !!ai.providers[k]?.local;
  const keys = (meta ? meta.providers : Object.keys(ai.providers))
    .filter(k => k !== main && isLocal(k) !== isLocal(main) && (k === 'local' || (ai.providers[k]?.ready && !ai.providers[k]?.blocked)));
  const name = k => k === 'local' ? 'This computer' : ai.providers[k].label;
  return `<option value="none">None</option>` + keys.map(k => `<option value="${esc(k)}" ${value === k ? 'selected' : ''}>${esc(name(k))}</option>`).join('');
}
function mediaSends(ai, chosen) {
  const label = k => ai.providers[k]?.label || k;
  const parts = [chosen.transcribe !== 'local' && `audio to ${label(chosen.transcribe)}`, chosen.slides !== 'local' && `slide frames to ${label(chosen.slides)}`,
    chosen.embed !== 'local' && `all indexed text to ${label(chosen.embed)}`].filter(Boolean);
  return parts.length ? `Sent to the cloud: ${parts.join('; ')}. Audio is deleted here after upload.` : 'Transcription, slide reading and the search index run on this computer; nothing is uploaded.';
}
function liveRoutes() {
  const tasks = {}, media = {};
  for (const sel of $$('[data-ai-route]')) if (sel.dataset.aiRoute !== 'provider') tasks[sel.dataset.aiRoute] = sel.value || null;
  for (const sel of $$('[data-media-task]')) media[sel.dataset.mediaTask] = sel.value;
  return { provider: $('[data-ai-route="provider"]')?.value, tasks, media };
}
// After a "Runs on" change: offer only helpers that fit the new choice (a helper that no longer fits goes back to None)
function refreshHelpers() {
  const live = liveRoutes();
  for (const sel of $$('[data-helper-task]')) {
    const t = sel.dataset.helperTask, keep = sel.value;
    sel.innerHTML = helperOptions(t, mainOf(t, S.data.ai, live), keep);
    if (![...sel.options].some(o => o.value === keep)) sel.value = 'none';
  }
  const sends = $('#media-sends');
  if (sends) sends.textContent = mediaSends(S.data.ai, live.media);
}
function aiRoutesBody() {
  const tasks = {};
  for (const sel of $$('[data-ai-route]')) if (sel.dataset.aiRoute !== 'provider') tasks[sel.dataset.aiRoute] = sel.value || null;
  for (const sel of $$('[data-media-task]')) tasks[sel.dataset.mediaTask] = sel.value;
  const helpers = Object.fromEntries($$('[data-helper-task]').map(sel => [sel.dataset.helperTask, sel.value === 'none' ? null : sel.value]));
  return { provider: $('[data-ai-route="provider"]').value, tasks, helpers };
}
const selectedMediaProvider = (ai, task) => ai.media_tasks?.[task]?.selected || 'local';
async function confirmEstimate(path, title) {
  const estimate = await api(path);
  if (estimate.engine === 'local' && !estimate.cost) return true;   // nothing leaves this computer
  if (estimate.cost == null) return confirm(`${title}. ${estimate.sends || ''} Cost estimate unavailable. Continue?`);
  return confirm(`${title}. Estimated cost: $${Number(estimate.cost).toFixed(4)}. ${estimate.sends || ''} Continue?`);
}
async function saveAi(body) {
  const r = await api('/api/ai/settings', body);
  S.data.ai = r.ai; S.ai.key = '';
  return r.ai;
}

function collectTax() {
  const t = {};
  for (const ta of $$('.kw')) t[ta.dataset.name] = ta.value.split(',').map(s => s.trim()).filter(Boolean);
  return t;
}
async function saveTax(t) { S.data.taxonomy = (await api('/api/taxonomy', { taxonomy: t })).taxonomy; }
async function saveNewCategory() {
  const nameInput = $('#new-cat-name');
  const name = (nameInput?.value || '').trim();
  const errEl = $('#new-cat-err');
  if (!name) {
    if (errEl) { errEl.textContent = 'Category name is required'; errEl.style.display = 'block'; }
    nameInput?.focus();
    return;
  }
  const t = collectTax();
  const lower = name.toLowerCase();
  const existing = new Set([
    ...Object.keys(t).map(k => k.toLowerCase()),
    ...videos().map(v => (v.category || '').toLowerCase()),
    (FALLBACK() || '').toLowerCase(),
    'uncategorized'
  ]);
  if (existing.has(lower)) {
    if (errEl) { errEl.textContent = 'That category already exists'; errEl.style.display = 'block'; }
    nameInput?.focus();
    return;
  }
  if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }
  const kw = ($('#new-cat-kw')?.value || '').split(',').map(s => s.trim()).filter(Boolean);
  t[name] = kw;
  const saveBtn = $('[data-act="save-add-cat"]');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving…'; }
  let saved = false;
  try {
    await saveTax(t); saved = true;
    const r = await api('/api/presets', { name, preset: true });
    S.data.ai.presets = r.presets;
    S.addingCat = false;
    refresh();
    toast(`Added "${name}"`);
  } catch (err) {
    // undo the half-done add so Save can be retried without the duplicate check blocking it
    if (saved) { delete t[name]; try { await saveTax(t); } catch {} }
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save'; }
    if (errEl) { errEl.textContent = err.message; errEl.style.display = 'block'; }
    toast(err.message, true);
  }
}

/* ---------------- drawer ---------------- */
// The video on screen: in the panel, or on its full page (#/video?id=); both use the same element ids
const shownVideo = () => S.drawer || (route() === 'video' && routeParam('id')) || null;
const embedHtml = (v, start = 0) => isSample(v.video_id)
  ? '<div class="embed embed-sample"><p>A made-up sample video, so there is nothing to play. On a real video the player is here, and clicking a time in the summary or transcript jumps to that moment.</p></div>'
  : `<div class="embed"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.video_id)}?rel=0${start ? `&start=${start | 0}` : ''}" title="${esc(v.title)}"
      referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`;
function videoControls(v) {
  const cats = categoryNames();
  if (!cats.includes(v.category)) cats.unshift(v.category);
  return `<div class="vc"><div class="vc-row"><div class="seg" id="d-status" role="group" aria-label="Status">${Object.entries(STATUS_LABEL).map(([k, l]) => `<button data-act="set-status" data-id="${esc(v.video_id)}" data-status="${k}" class="${v.status === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select id="d-cat" data-change="d-cat" data-id="${esc(v.video_id)}" aria-label="Category">${cats.map(c => `<option value="${esc(c)}" ${c === v.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new">New category…</option></select></div>
    <div class="kv-line" id="d-cat-note">${catNote(v)}</div><div id="d-sug">${drawerSug(v)}</div></div>`;
}
// Verdict and TL;DR: the summary's TL;DR once it is loaded, else the rating's
function quickTake(v) {
  const r = v.rating, tldr = S.summaryCache[v.video_id]?.summary?.tldr || r?.tldr;
  return `${r ? `<div class="qt-verdict">${badge(v)}<span class="muted">${esc(r.reason)}${r.miss ? `<br><b>You'd miss:</b> ${esc(r.miss)}` : ''}</span></div>` : ''}${tldr ? `<p class="tldr">${esc(tldr)}</p>` : ''}`;
}
const notesBox = (v, rows = 6) => `<textarea id="d-notes" rows="${rows}" aria-label="Notes" placeholder="Takeaways, timestamps, follow-ups…">${esc(v.notes || '')}</textarea>
  <div class="kv-line">Notes save when you click away.</div>`;
// Panel sections start closed; open/closed is remembered on this computer for every video
const SECTIONS_KEY = 'ytkb.sections';
const secOpen = k => { let o = {}; try { o = JSON.parse(localStorage[SECTIONS_KEY] || '{}'); } catch (e) {} return `data-sec="${k}" ${o[k] ? 'open' : ''}`; };
const section = (k, label, body) => `<details class="qsec" ${secOpen(k)}><summary>${label}</summary><div class="qsec-body">${body}</div></details>`;
function renderDrawer() {
  const box = $('#drawer'), v = S.drawer && byId(S.drawer);
  if (!v) { box.innerHTML = ''; S.drawer = null; return; }
  const d = v.duration_seconds || 0;
  const i = S.visible.findIndex(x => x.video_id === v.video_id);
  const html = `
  <div class="scrim" data-act="close"></div>
  <aside class="drawer" role="dialog" aria-label="Video details" data-id="${esc(v.video_id)}">
    <div class="drawer-top">
      <button class="btn icon-btn" data-act="step" data-dir="-1" ${i > 0 ? '' : 'disabled'} aria-label="Previous video">↑</button>
      <button class="btn icon-btn" data-act="step" data-dir="1" ${i >= 0 && i < S.visible.length - 1 ? '' : 'disabled'} aria-label="Next video">↓</button>
      <span class="grow">${i >= 0 ? `${i + 1} of ${S.visible.length}` : ''}</span>
      <button class="btn-text" data-act="ask-video" data-id="${esc(v.video_id)}" title="Ask a question answered from this video only">Ask</button>
      ${isSample(v.video_id) ? '' : `<a class="btn-text" href="${esc(v.url)}" target="_blank" rel="noopener">YouTube ↗</a>`}
      <a class="btn btn-sm" href="#/video?id=${encodeURIComponent(v.video_id)}" data-act="close" title="Summary, transcript, rating, notes and activity on one page">Open full page</a>
      <button class="btn icon-btn" data-act="close" aria-label="Close">✕</button>
    </div>
    <div class="drawer-body">
      ${embedHtml(v)}
      <div><h3>${esc(v.title)}</h3><div class="by">${esc(v.channel || 'Unknown channel')}
        ${isSample(v.video_id) ? '' : S.channels === undefined ? (loadChannels(), '') : followedChannel(v) ? '<span class="faint"> · Following</span>'
          : ` · <button class="btn-text" style="height:auto;padding:0" data-act="channel-follow" data-value="${esc(v.video_id)}" data-job-btn title="Add this channel's new uploads to your library by themselves">Follow channel</button>`}
        ${d ? `<span class="faint"> · ${fmt(d)}, ${fmt(d / S.speed)} at ${sx(S.speed)}</span>` : ''}</div></div>
      ${videoControls(v)}
      <div id="d-take" class="qt">${quickTake(v)}</div>
      ${drawerCourse(v)}
      <div class="qsecs">
        ${section('summary', 'Summary', `<div id="d-summary">${drawerSummary(v)}</div>`)}
        ${section('rating', `Rating${v.rating ? ` <span class="faint">· why ${v.rating.score.toFixed(1)}</span>` : ''}`, `<div id="d-rating">${drawerRating(v)}</div>`)}
        ${section('notes', `Notes${v.notes ? ' <span class="faint">· written</span>' : ''}`, notesBox(v))}
        ${section('details', 'Transcript and details', `<div id="d-details">${drawerDetails(v)}</div><div id="d-slides" style="margin-top:14px">${drawerSlides(v)}</div>`)}
        ${section('activity', 'Activity', `<div id="d-activity">${drawerActivity(v)}</div>`)}
      </div>
      <div class="kv-line">In: ${v.sources.map(s => `${esc(playlistName(s.id))}${s.removed ? ' (removed on YouTube)' : ''}`).join(' · ') || 'no playlist'}</div>
    </div>
  </aside>`;
  const old = box.querySelector('.drawer');
  if (old && old.dataset.id === v.video_id) {
    // Same video redrawn (a background task finished): keep the playing video and the scroll position.
    // The player is never moved in the DOM, because moving an iframe reloads it.
    const scroll = old.scrollTop, embed = old.querySelector('.embed');
    const t = document.createElement('div'); t.innerHTML = html;
    old.querySelector('.drawer-top').replaceWith(t.querySelector('.drawer-top'));
    const body = old.querySelector('.drawer-body');
    [...body.children].forEach(c => c !== embed && c.remove());
    body.append(...[...t.querySelector('.drawer-body').children].filter(c => !c.classList.contains('embed')));
    old.scrollTop = scroll;
  } else box.innerHTML = html;
  loadSummary(v.video_id);
  loadActivity(v.video_id);
}
// What ran on the video (storage.video_activity), reloaded on every redraw so a finished task shows up
const ACTIVITY_LABEL = { details: 'Details fetched', asr: 'Transcribed', visual: 'Slides read', rate: 'Rated', summarize: 'Summarised', index: 'Added to meaning index' };
const VIDEO_TABS = [['summary', 'Summary'], ['transcript', 'Transcript'], ['rating', 'Rating'], ['notes', 'Notes'], ['activity', 'Activity']];
function viewVideo(id) {
  const v = id && byId(id);
  if (!v) return '<div class="empty"><h2>Video not found</h2><p>It may have been removed from YourTube with its playlist.</p><a class="btn" href="#/">Back to the library</a></div>';
  const tab = S.videoTab || 'summary', d = v.duration_seconds || 0;
  const panel = {
    summary: () => `${drawerCourse(v)}<div id="d-summary">${drawerSummary(v)}</div>`,
    transcript: () => `<div id="d-details">${drawerDetails(v)}</div><div id="d-slides" style="margin-top:18px">${drawerSlides(v)}</div>`,
    rating: () => `<div id="d-rating">${drawerRating(v)}</div>`,
    notes: () => notesBox(v, 14),
    activity: () => `<div id="d-activity">${drawerActivity(v)}</div>`,
  }[tab]();
  return `<div class="video-page" data-id="${esc(v.video_id)}">
    ${embedHtml(v, +routeParam('t') || 0)}
    <div class="vp-head">
      <div class="eyebrow">${esc(v.channel || 'Unknown channel')}${d ? ` · ${fmt(d)} · ${fmt(d / S.speed)} at ${sx(S.speed)}` : ''}</div>
      <h1 class="vp-title">${esc(v.title)}</h1>
      ${videoControls(v)}
      <div id="d-take" class="qt">${quickTake(v)}</div>
      <div class="vp-actions">
        <button class="btn-text" data-act="ask-video" data-id="${esc(v.video_id)}">Ask about this video</button>
        <a class="btn-text" href="/api/export/markdown?id=${encodeURIComponent(v.video_id)}" download>Export note</a>
        ${isSample(v.video_id) ? '' : `<a class="btn-text" href="${esc(v.url)}" target="_blank" rel="noopener">Open on YouTube ↗</a>`}
        <span class="faint">In: ${v.sources.map(s => esc(playlistName(s.id)) + (s.removed ? ' (removed on YouTube)' : '')).join(' · ') || 'no playlist'}</span>
      </div>
    </div>
    <div class="lesson-tabs" role="tablist" aria-label="Video">${VIDEO_TABS.map(([k, label]) => `<button role="tab" aria-selected="${k === tab}" class="lesson-tab${k === tab ? ' on' : ''}" data-act="video-tab" data-tab="${k}">${label}${k === 'notes' && v.notes ? ' ·' : ''}</button>`).join('')}</div>
    <div class="vp-panel" role="tabpanel">${panel}</div>
  </div>`;
}
function drawerActivity(v) {
  const rows = S.activity?.id === v.video_id ? S.activity.rows : null;
  const cost = c => c == null ? '' : ` · ${c > 0 && c < 0.01 ? '<$0.01' : `$${c.toFixed(2)}`}`;
  return `${!rows ? '<div class="kv-line">Loading…</div>' : !rows.length ? '<div class="kv-line">Nothing has run on this video yet.</div>'
      : `<ul class="activity">${rows.map(r => `<li class="${r.ok ? '' : 'failed'}"><time title="${esc(fmtFullDate(r.at))}">${fmtDate(r.at)}</time>
          <span><b>${esc(ACTIVITY_LABEL[r.kind] || r.kind)}</b>${r.ok ? '' : ' · failed'}${r.model ? ` <span class="faint">· ${esc(r.model)}</span>` : ''}${r.tokens_in != null
            ? ` <span class="faint">· ${tokens(r.tokens_in)} in, ${tokens(r.tokens_out)} out${cost(r.cost)}</span>` : ''}${r.note ? `<br><span class="faint">${esc(r.note)}</span>` : ''}</span></li>`).join('')}</ul>`}`;
}
async function loadActivity(id) {
  try { S.activity = { id, rows: (await api(`/api/video/activity?id=${encodeURIComponent(id)}`)).activity }; } catch (e) { return; }
  if (shownVideo() === id && $('#d-activity')) $('#d-activity').innerHTML = drawerActivity(byId(id));
}
function drawerRating(v) {
  const r = v.rating;
  const cur = S.data.ai.language || 'English';
  const sc = S.summaryCache[v.video_id], hasSummary = sc === undefined || sc === 'loading' || !!sc?.summary;   // only show the rating's own notes once we know there is no summary
  if (!r) return S.data.ai.ready_for.rate
    ? `<div class="kv-line">Not rated yet. <button class="btn-text" style="padding:0;height:auto" data-act="rate-one" data-id="${esc(v.video_id)}" data-job-btn>Rate this video</button></div>`
    : '<div class="kv-line">Not rated yet.</div>';
  const factorLabels = { depth: 'Depth', fit: 'Fit', value: 'Time value', freshness: 'Freshness' };
  const calc = r.calc;
  const breakdown = r.breakdown || {};
  // Quality uses the weights divided by their sum (rater.compute_score), so show those shares
  const wsum = calc ? ['depth', 'value', 'freshness'].reduce((a, k) => a + (calc.formula?.[k] || 0), 0) || 1 : 1;
  const pct = k => Math.round((calc?.formula?.[k] || 0) / wsum * 100);
  const calcLine = calc ? `${calc.score} = quality ${calc.quality} (depth ${breakdown.depth?.score ?? '—'} × ${pct('depth')}% + value ${breakdown.value?.score ?? '—'} × ${pct('value')}% + freshness ${breakdown.freshness?.score ?? '—'} × ${pct('freshness')}%) + interest ${calc.interest}` : '';
  return `<div class="rate-box">
    ${v.rating && otherLang(v.rating.language) ? `<div class="kv-line lang-note">Rating in ${esc(v.rating.language)} · <button class="btn-text" style="padding:0;height:auto" data-act="rate-one" data-id="${esc(v.video_id)}" data-job-btn>Redo in ${esc(cur)}</button></div>` : ''}
    <div class="tri-head"><span class="score-big">${r.score.toFixed(1)}</span>${badge(v).replace(/<b>.*?<\/b>/, '')}
      <span class="muted" style="font-size:13px">${esc(r.reason)}</span></div>
    ${r.miss ? `<div class="kv-line"><b>You'd miss by only reading:</b> ${esc(r.miss)}</div>` : ''}
    <div id="why-score" class="field-label">Why this score</div>
    ${Object.keys(breakdown).filter(k => factorLabels[k]).length ? `<div class="score-factors">${['depth','fit','value','freshness'].filter(k => breakdown[k]).map(k => `<div class="factor"><div><b>${factorLabels[k]}</b><span>${breakdown[k].score}/10</span></div><div class="factor-track"><i style="width:${Math.max(0,Math.min(10,+breakdown[k].score||0))*10}%"></i></div>${breakdown[k].why ? `<small>${esc(breakdown[k].why)}</small>` : ''}</div>`).join('')}</div>${calcLine ? `<div class="kv-line">${esc(calcLine)}</div>` : ''}` : `<div class="kv-line">Rate again for a score breakdown.</div>`}
    ${!hasSummary && r.minutes?.length ? `<div class="field-label">Minutes</div><ul>${r.minutes.map(m => `<li><button class="chap" data-act="seek" data-t="${m.t}"><time>${clock(m.t)}</time><span><b>${esc(m.topic)}</b>${(m.notes || []).map(n => `<small class="minute-note">${esc(n)}</small>`).join('')}</span></button></li>`).join('')}</ul>` : ''}
    ${!hasSummary && r.takeaways?.length ? `<div class="field-label">Takeaways</div><ul class="bullets">${r.takeaways.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${r.skim.length ? `<div class="ranges">${r.skim.map(x => `<button class="range" data-act="seek" data-t="${x.start}" title="${esc(x.why)}">${clock(x.start)}–${clock(x.end)} ${esc(x.why)}</button>`).join('')}</div>` : ''}
    ${!hasSummary && r.points.length && !(r.minutes || []).length ? `<ul>${r.points.map(p => p.t != null
      ? `<li><button class="chap" data-act="seek" data-t="${p.t}"><time>${clock(p.t)}</time><span>${esc(p.text)}</span></button></li>`
      : `<li class="chap" style="cursor:default"><time></time><span>${esc(p.text)}</span></li>`).join('')}</ul>` : ''}
    <div class="kv-line">${r.basis === 'metadata' ? 'Rated from title and description only' : r.basis === 'summary' ? 'Rated from the summary' : 'Rated from the transcript'} · ${esc(r.model || '')}
      · <button class="btn-text" style="padding:0;height:auto;font-size:12.5px" data-act="rate-one" data-id="${esc(v.video_id)}" data-job-btn>Rate again</button></div>
  </div>`;
}
// A course is paced by parts a week or minutes a day; both pace selects use the same options.
const COURSE_PACES = [
  ...[1, 2, 3, 4, 5, 6, 7].map(n => [`w${n}`, `${n} part${n > 1 ? 's' : ''} a week`]),
  ...[15, 20, 30, 45, 60, 90, 120].map(n => [`d${n}`, `${n} min a day`]),
];
const courseOptions = selected => COURSE_PACES.map(([v, l]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${l}</option>`).join('');
const coursePace = (value, c) => String(value || '').startsWith('d')
  ? { per_week: c?.per_week || 2, daily_minutes: +String(value).slice(1) }
  : { per_week: +String(value || '').slice(1) || c?.per_week || 2, daily_minutes: null };
const selectedCoursePace = c => c?.daily_minutes != null ? `d${c.daily_minutes}` : `w${c?.per_week || 2}`;
// Minutes a day: walk the parts in order, starting a new day when the current one would go over the budget.
// A day always gets at least one part. Returns arrays of part indexes.
function courseDays(parts, minutes, speed) {
  const days = [];
  let day = [], used = 0;
  parts.forEach((p, i) => {
    const length = (p.end - p.start) / speed / 60;
    if (day.length && used + length > minutes) { days.push(day); day = []; used = 0; }
    day.push(i);
    used += length;
  });
  if (day.length) days.push(day);
  return days;
}
// A video longer than one part (40 min) can become a course; parts made by a long summary are reused
function drawerCourse(v) {
  const c = (S.data.courses || []).find(x => x.video_id === v.video_id);
  if (c) return `<div class="kv-line">Course: ${c.done} of ${plural(c.parts, 'part')} watched. <a href="#/course?id=${encodeURIComponent(v.video_id)}" data-act="close">Open course →</a></div>`;
  if ((v.duration_seconds || 0) <= 40 * 60 || !S.data.ai.ready_for.summarize) return '';
  return `<div class="kv-line">Too long to watch at once? <select id="d-course-pace" aria-label="Course pace">${courseOptions(selectedCoursePace(S.courses[v.video_id]))}</select>
    <button class="btn-text" style="padding:0;height:auto" data-act="course-make" data-id="${esc(v.video_id)}" data-job-btn>Make a course</button>
    ${tip('Splits the video into 20–40 minute parts and summarises each with key points and things to do, using your summaries AI. With the night queue on, a long video waits for the night.')}</div>`;
}
const courseTaskFor = id => {
  const title = (byId(id)?.title || '').slice(0, 60), job = S.data.job || {};
  const mine = t => t?.label === `Course: ${title}` || t?.label === `Course at night: ${title}`;
  return (job.lanes || []).some(l => l.running && l.kind === 'course' && mine(l))
    || (job.queue || []).some(t => t.kind === 'course' && mine(t));
};
async function loadCourse(id) {
  if (S.courses[id] === undefined) S.courses[id] = 'loading';
  try { S.courses[id] = (await api(`/api/course?id=${encodeURIComponent(id)}`)).course; }
  catch (e) { S.courses[id] = { error: e.message }; }
  if (route() === 'course' && routeParam('id') === id) {
    try { S.data.job = await api('/api/job'); } catch (_) {}
    refresh();
    const c = S.courses[id];
    if ((c?.parts?.some(p => p.pending) || !c) && courseTaskFor(id)) setTimeout(async () => {
      if (route() === 'course' && routeParam('id') === id) await loadCourse(id);
    }, 4000);
  }
}
async function loadPath(id) {
  if (S.paths[id] === undefined) S.paths[id] = 'loading';
  try {
    const p = (await api(`/api/path?id=${encodeURIComponent(id)}`)).path;
    for (const [vid, course] of Object.entries(p.courses || {})) if (course) S.courses[vid] = course;
    S.paths[id] = p;
  } catch (e) { S.paths[id] = { error: e.message }; }
  if (route() === 'path' && routeParam('id') === id) {
    try { S.data.job = await api('/api/job'); } catch (_) {}
    refresh();
    const p = S.paths[id], job = S.data.job || {};
    const needsParts = (p?.video_ids || []).some(vid => {
      const c = p?.courses?.[vid];
      return !c || c.parts?.some(part => part.pending);
    });
    const active = (job.lanes || []).some(l => l.running && l.kind === 'course')
      || (job.queue || []).some(t => t.kind === 'course');
    if (needsParts && active) setTimeout(async () => {
      if (route() === 'path' && routeParam('id') === id) await loadPath(id);
    }, 4000);
  }
}
async function setCourse(id, per_week, daily_minutes = null) {
  try {
    const res = await api('/api/course', { id, per_week, daily_minutes });
    if (res.course !== undefined) { S.courses[id] = res.course; await load({ keepEdits: true }); toast(per_week ? 'Course ready' : 'Course ended. The parts are kept.'); }
    else {
      await queued(res, 'Course');
      if (!res.night?.only) {
        closeDrawer();
        location.hash = `#/course?id=${encodeURIComponent(id)}`;
        await loadCourse(id);
      }
    }
  } catch (e) { toast(e.message, true); }
}
// Written, unwatched parts with a quiz question: the placement check uses only their first question
const placementParts = c => (c?.parts || []).map((p, i) => ({ i, p, q: (p.quiz || [])[0] }))
  .filter(x => !x.p.pending && !(c?.progress || {})['p' + x.i] && x.q);
function placementPanel(id, parts) {
  const answers = S.placement[id].answers;
  return `<section class="section card placement"><h2 class="h">Skip what you know</h2>
    ${parts.map(({ i, p, q }) => `<fieldset class="placement-part"><legend>Part ${i + 1}: ${esc(p.title || 'Untitled')}</legend>
      <div class="quiz-q">${esc(q.q)}</div><div class="placement-opts">${q.options.map((o, oi) =>
        `<label class="placement-opt"><input type="radio" name="placement-${esc(id)}-${i}" value="${oi}" data-change="placement-answer" data-id="${esc(id)}" data-part="${i}" ${answers[i] === oi ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div></fieldset>`).join('')}
    <div class="actions"><button class="btn btn-sm" data-act="placement-done" data-id="${esc(id)}">Tick what I know</button>
      <button class="btn-text" data-act="placement-cancel" data-id="${esc(id)}">Cancel</button></div></section>`;
}
// Finish date for a course or path: weeks from parts a week, days from the unwatched parts' lengths (or the time left
// when only the total is known, on the Courses cards). '' when nothing is left.
function courseFinish(pace, unwatched, leftSeconds, unwatchedParts) {
  if (!unwatched) return '';
  const ahead = pace?.daily_minutes != null
    ? (unwatchedParts ? courseDays(unwatchedParts, pace.daily_minutes, S.speed).length : Math.max(1, Math.ceil(leftSeconds / S.speed / 60 / pace.daily_minutes)))
    : Math.ceil(unwatched / (pace?.per_week || 2)) * 7;
  const date = new Date();
  date.setDate(date.getDate() + ahead - 1);
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
const paceLabel = c => c?.daily_minutes != null ? `${c.daily_minutes} min a day` : `${c?.per_week || 2} a week`;
const ACTION_KIND = { try: 'Try', build: 'Build', decide: 'Decide', read: 'Read' };
const asAction = a => typeof a === 'string' ? { text: a } : (a || {});   // courses made before 2026-12-20 stored plain strings
const oldFormat = c => (c?.parts || []).some(p => !p.pending && p.recap === undefined && p.refs === undefined);
// The next part to watch: a course already started wins over a new one (list_courses is newest first)
function nextLesson() {
  const rows = (S.data.courses || []).filter(c => c.next && byId(c.video_id));
  const c = rows.find(r => r.done) || rows[0];
  return c && { vid: c.video_id, ...c.next, course: c };
}
function nextLessonCard(compact = false) {
  const n = nextLesson();
  if (!n) return '';
  const v = byId(n.vid), len = fmt((n.end - n.start) / S.speed);
  return `<section class="section home-card up-next">
    <div class="eyebrow">${compact ? 'Next lesson' : 'Up next'} · Part ${n.i + 1} of ${n.course.parts} · ${len} at ${sx(S.speed)}</div>
    <h2 class="h up-next-title">${esc(n.title || 'Untitled')}</h2>
    <p class="note" style="margin:2px 0 12px">${esc(v.title)}</p>
    <div class="actions"><button class="btn btn-dark btn-sm" data-act="play-at" data-id="${esc(n.vid)}" data-t="${Math.floor(n.start)}">▶ Watch ${clock(n.start)}–${clock(n.end)}</button>
      <a class="btn btn-sm" href="#/course?id=${encodeURIComponent(n.vid)}">Open lesson</a>
      ${compact ? '<a class="btn-text" href="#/courses">All courses →</a>' : ''}</div>
  </section>`;
}
function courseCard(href, title, sub, done, parts, pace, finish, next) {
  return `<a class="course-card" href="${href}">
    <b class="course-card-title">${esc(title)}</b>
    <div class="meter"><i style="width:${parts ? done / parts * 100 : 0}%"></i></div>
    <div class="note">${done} of ${plural(parts, 'part')} · ${esc(pace)}${finish ? ` · done by ${finish}` : done && done === parts ? ' · all watched' : ''}</div>
    ${next ? `<div class="faint course-card-next">Next: ${esc(next)}</div>` : ''}
    ${sub ? `<div class="faint">${sub}</div>` : ''}
  </a>`;
}
function viewCourses() {
  const inPath = new Set((S.data.paths || []).flatMap(p => p.video_ids || []));
  const rows = (S.data.courses || []).filter(c => byId(c.video_id));
  const solo = rows.filter(c => !inPath.has(c.video_id)), paths = S.data.paths || [];
  const going = rows.filter(c => c.done < c.parts).length;
  const made = new Set((S.data.courses || []).map(c => c.video_id));
  const long = videos().filter(v => !isDone(v) && !isSample(v.video_id) && (v.duration_seconds || 0) > 40 * 60 && !made.has(v.video_id))
    .sort((a, b) => b.duration_seconds - a.duration_seconds);
  const shown = S.coursesShowAll ? long : long.slice(0, 10);
  const pathRow = p => {
    const cs = (p.video_ids || []).map(vid => rows.find(c => c.video_id === vid)).filter(Boolean);
    const left = cs.reduce((t, c) => t + (c.left_seconds || 0), 0), next = cs.find(c => c.next)?.next;
    return courseCard(`#/path?id=${p.id}`, p.title, `Learning path · ${plural(p.videos, 'video')}`, p.done, p.parts, paceLabel(p),
      courseFinish(p, p.parts - p.done, left), next && (next.title || `Part ${next.i + 1}`));
  };
  const make = !S.data.ai.ready_for.summarize
    ? '<p class="note">To make courses, <a href="#/settings/routing">choose an AI for summaries in Settings</a>.</p>'
    : !long.length ? '<p class="note">No unwatched video longer than 40 minutes without a course.</p>'
    : `<ul class="make-list">${shown.map(v => `<li class="make-row">
        <span class="make-title"><button class="btn-text make-open" data-act="open" data-id="${esc(v.video_id)}">${esc(v.title)}</button>
          <span class="faint">${esc(v.channel || '')} · ${fmt(v.duration_seconds)}</span></span>
        ${hasTranscript(v) ? `<span class="make-go"><select data-pace aria-label="Course pace for ${esc(v.title)}">${courseOptions('w2')}</select>
          <button class="btn btn-sm" data-act="course-make" data-id="${esc(v.video_id)}" data-job-btn>Make course</button></span>`
          : '<span class="faint">Needs a transcript first (Fetch details or Transcribe)</span>'}</li>`).join('')}</ul>
      ${long.length > shown.length ? `<button class="btn-text" data-act="courses-show-all">Show all ${long.length}</button>` : ''}`;
  return `<section>
    <div class="eyebrow">Courses</div>
    <h1 class="display">Courses<em>${rows.length ? `${going} in progress` : 'turn long videos into lessons'}</em></h1>
    <p class="lede">A long video becomes 20–40 minute parts, each with a summary, key points, things to do and a quiz. Watch one part at a time and tick it off.</p>
  </section>
  ${nextLessonCard()}
  ${solo.length ? `<section class="section"><h2 class="h">Your courses</h2><div class="course-grid">${solo.map(c => courseCard(
      `#/course?id=${encodeURIComponent(c.video_id)}`, byId(c.video_id).title, '', c.done, c.parts, paceLabel(c),
      courseFinish(c, c.parts - c.done, c.left_seconds), c.next && (c.next.title || `Part ${c.next.i + 1}`))).join('')}</div></section>` : ''}
  ${paths.length ? `<section class="section"><h2 class="h">Learning paths</h2><div class="course-grid">${paths.map(pathRow).join('')}</div></section>` : ''}
  <section class="section"><h2 class="h">Make a course</h2>
    <p class="hint" style="margin-top:0">Unwatched videos longer than 40 minutes, longest first. Learning paths over a whole playlist start from the Playlists page.</p>
    ${make}
  </section>`;
}
// One part as a lesson: a Watch bar, then tabs (Overview, Do, Quiz, Notes), one panel shown at a time.
// Shared by the Up next card (with Mark watched) and the outline (with a Watched tick).
function partBody(id, c, p, i, daily, upNext = false) {
  const key = `${id}:${i}`, done = c.progress || {}, notes = c.notes || {};
  const actions = (p.actions || []).map(asAction), quiz = p.quiz || [], refs = p.refs || [], points = p.points || [];
  const time = t => `<button class="time-link" data-act="play-at" data-id="${esc(id)}" data-t="${Math.floor(t)}">${clock(Math.floor(t))}</button>`;
  const doneActs = actions.filter((_, j) => done[`a${i}.${j}`]).length, doneQ = quiz.filter((_, qi) => done[`q${i}.${qi}`]).length;
  const count = (a, b) => ` <span class="tab-count">${a}/${b}</span>`;
  const tabs = [
    ['overview', 'Overview', p.summary || p.recap || points.length],
    ['do', actions.length ? 'Do' + count(doneActs, actions.length) : 'Tools and terms', actions.length || refs.length],
    ['quiz', 'Quiz' + count(doneQ, quiz.length), quiz.length],
    ['notes', `Notes${notes[String(i)] ? ' <span class="tab-dot" title="Has a note"></span>' : ''}`, true],
  ].filter(t => t[2]);
  const tab = tabs.some(t => t[0] === S.lessonTab[key]) ? S.lessonTab[key] : tabs[0][0];
  const sub = text => `<div class="lesson-sub">${text}</div>`;
  let panel = '';
  if (tab === 'overview') {
    panel = `${p.summary ? `<p class="lesson-text">${esc(p.summary)}</p>` : ''}
      ${p.recap ? `<div class="lesson-recap">${sub('Remember')}<p>${esc(p.recap)}</p></div>` : ''}
      ${points.length ? `${sub('Key points')}<ol class="lesson-points">${points.map(x => `<li>${time(x.t)}<span>${esc(x.text)}</span></li>`).join('')}</ol>` : ''}`;
  } else if (tab === 'do') {
    panel = `${actions.length ? `${sub(daily ? 'Do today' : 'Do this week')}<ul class="task-list">${actions.map((a, j) => {
        const k = `a${i}.${j}`, meta = [a.minutes ? `${a.minutes} min` : '', a.done_when ? `Done when: ${esc(a.done_when)}` : ''].filter(Boolean).join(' · ');
        return `<li class="task-row${done[k] ? ' done' : ''}"><input type="checkbox" id="task-${i}-${j}" data-change="course-progress" data-id="${esc(id)}" data-key="${k}" ${done[k] ? 'checked' : ''}>
          <label for="task-${i}-${j}"><span class="task-text">${a.kind ? `<span class="tag">${ACTION_KIND[a.kind] || esc(a.kind)}</span>` : ''}${esc(a.text)}</span>${meta ? `<span class="task-meta">${meta}</span>` : ''}</label></li>`;
      }).join('')}</ul>` : ''}
      ${refs.length ? `${sub('Tools and terms')}<ul class="ref-list">${refs.map(r => `<li><span class="ref-name">${esc(r.name)}</span><span class="tag">${esc(r.kind)}</span>${r.t != null ? time(r.t) : '<span></span>'}<span class="ref-note">${esc(r.note || '')}</span></li>`).join('')}</ul>` : ''}`;
  } else if (tab === 'quiz') {
    const firstOpen = quiz.findIndex((_, qi) => !done[`q${i}.${qi}`]);
    const qi = S.quizStep[key] ?? firstOpen;
    if (qi < 0) panel = `<div class="quiz-done"><b>All ${quiz.length} questions answered.</b> <button class="btn-text" data-act="quiz-step" data-id="${esc(id)}" data-part="${i}" data-step="0">Review them</button></div>`;
    else {
      const q = quiz[qi], answered = done[`q${i}.${qi}`], wrong = S.courseWrong[`${id}:q${i}.${qi}`];
      const replay = q.t != null ? q.t : p.start;
      panel = `<div class="quiz-count">Question ${qi + 1} of ${quiz.length}</div>
        <div class="quiz-question">${esc(q.q)}</div>
        <div class="quiz-rows">${q.options.map((o, oi) => `<button class="quiz-row${answered && oi === q.answer ? ' right' : ''}${!answered && oi === wrong ? ' wrong' : ''}" ${answered ? 'disabled' : ''}
          data-act="course-answer" data-id="${esc(id)}" data-part="${i}" data-q="${qi}" data-opt="${oi}"><span class="quiz-letter">${'ABCD'[oi]}</span><span>${esc(o)}</span></button>`).join('')}</div>
        ${answered ? '<p class="quiz-feedback right">Correct.</p>' : wrong !== undefined
          ? `<p class="quiz-feedback">Not quite. Try again, or replay the part that explains it. <button class="btn btn-sm" data-act="play-at" data-id="${esc(id)}" data-t="${replay}">▶ Replay ${clock(replay)}</button></p>` : ''}
        <div class="quiz-nav"><button class="btn-text" data-act="quiz-step" data-id="${esc(id)}" data-part="${i}" data-step="${qi - 1}" ${qi === 0 ? 'disabled' : ''}>← Previous</button>
          <span class="quiz-dots" aria-hidden="true">${quiz.map((_, k) => `<i class="${done[`q${i}.${k}`] ? 'ok' : ''}${k === qi ? ' cur' : ''}"></i>`).join('')}</span>
          <button class="btn-text" data-act="quiz-step" data-id="${esc(id)}" data-part="${i}" data-step="${qi + 1}" ${qi === quiz.length - 1 ? 'disabled' : ''}>Next →</button></div>`;
    }
  } else {
    panel = `<textarea class="course-note" rows="6" data-id="${esc(id)}" data-part="${i}" aria-label="My notes on part ${i + 1}" placeholder="Your own notes on this part. Saved when you click away; included in the export.">${esc(notes[String(i)] || '')}</textarea>`;
  }
  return `<div class="lesson">
    <div class="lesson-bar"><button class="btn btn-dark btn-sm" data-act="play-at" data-id="${esc(id)}" data-t="${p.start}">▶ Watch ${clock(p.start)}–${clock(p.end)}</button>
      <span class="faint">${fmt((p.end - p.start) / S.speed)} at ${sx(S.speed)}</span><span class="grow"></span>
      ${upNext ? `<button class="btn btn-sm" data-act="course-mark" data-id="${esc(id)}" data-part="${i}">✓ Mark watched</button>`
        : `<label class="lesson-watched"><input type="checkbox" data-change="course-progress" data-id="${esc(id)}" data-key="p${i}" ${done['p' + i] ? 'checked' : ''}> Watched</label>`}</div>
    <div class="lesson-tabs" role="tablist" aria-label="Part ${i + 1}">${tabs.map(([k, label]) => `<button role="tab" aria-selected="${k === tab}" class="lesson-tab${k === tab ? ' on' : ''}" data-act="lesson-tab" data-id="${esc(id)}" data-part="${i}" data-tab="${k}">${label}</button>`).join('')}</div>
    <div class="lesson-panel" role="tabpanel">${panel}</div>
  </div>`;
}
function viewCourse(id) {
  const v = byId(id), c = S.courses[id];
  const back = '<div style="margin-bottom:14px"><a href="#/courses" class="btn-text" style="padding-left:0">← Courses</a></div>';
  if (!v) return back + '<p class="note">This video is not in your library.</p>';
  if (c === undefined || c === 'loading') return back + '<p class="note">Loading course…</p>';
  if (c?.error) return back + `<p class="note">Could not load the course: ${esc(c.error)}</p>`;
  const active = courseTaskFor(id);
  if (!c && active) return back + `<h1 class="display">${esc(v.title)}</h1><p class="note">Splitting into parts…</p>`;
  if (!c?.per_week) return back + `<h1 class="display">${esc(v.title)}</h1><p class="note">No course for this video yet. Make one on the <a href="#/courses">Courses</a> page.</p>`;
  const done = c.progress || {}, n = c.parts.length, pending = c.parts.some(p => p.pending), written = c.parts.filter(p => !p.pending).length;
  const checkable = placementParts(c);
  if (S.placement[id] && !checkable.length) delete S.placement[id];
  const daily = c.daily_minutes != null;
  const groups = daily ? courseDays(c.parts, c.daily_minutes, S.speed)
    : Array.from({ length: Math.ceil(n / c.per_week) }, (_, w) => c.parts.slice(w * c.per_week, (w + 1) * c.per_week).map((_, k) => w * c.per_week + k));
  const watched = c.parts.filter((_, i) => done['p' + i]).length, unwatched = n - watched;
  const finish = courseFinish(c, unwatched, 0, c.parts.filter((_, i) => !done['p' + i]));
  const next = c.parts.findIndex((p, i) => !done['p' + i] && !p.pending);
  const ov = c.overview;
  const upNext = next >= 0 ? `<section class="section home-card up-next">
      <div class="eyebrow">Up next · Part ${next + 1} of ${n}</div>
      <h2 class="h up-next-title">${esc(c.parts[next].title || 'Untitled')}</h2>
      ${partBody(id, c, c.parts[next], next, daily, true)}
    </section>`
    : unwatched ? '' : '<section class="section home-card up-next"><h2 class="h">All parts watched</h2><p class="note">Well done. Your notes stay here and in the export.</p></section>';
  const outlineRow = i => {
    const p = c.parts[i], isDone = done['p' + i];
    if (p.pending) return `<li class="outline-part"><div class="outline-row"><span class="outline-n">${i + 1}</span><span class="outline-title faint">Being written…</span><span class="faint">${fmt((p.end - p.start) / S.speed)}</span></div></li>`;
    return `<li class="outline-part${isDone ? ' done' : ''}"><details ${keepOpen(`cp:${id}:${i}`)}><summary class="outline-row">
        <span class="outline-n" aria-label="${isDone ? 'Watched' : 'Part ' + (i + 1)}">${isDone ? '✓' : i + 1}</span>
        <span class="outline-title">${esc(p.title || 'Untitled')}${i === next ? ' <span class="tag new">Up next</span>' : ''}</span>
        <span class="faint">${fmt((p.end - p.start) / S.speed)}</span></summary>
      ${i === next ? '<p class="note">Shown in full above.</p>' : partBody(id, c, p, i, daily)}
    </details></li>`;
  };
  return `${back}${S.placement[id] ? placementPanel(id, checkable) : ''}<section>
    <div class="eyebrow">Course · ${plural(groups.length, daily ? 'day' : 'week')} · ${pending ? `${written} of ${n} parts written` : plural(n, 'part')} · ${esc(v.channel || '')}</div>
    <h1 class="display">${esc(v.title)}<em>${watched} of ${n} parts watched${unwatched ? (finish ? ` · done by ${finish}` : '') : ' · All watched'}</em></h1>
    <div class="meter"><i style="width:${n ? watched / n * 100 : 0}%"></i></div>
    <div class="actions" style="margin-top:14px">
      <select data-change="course-pace" data-id="${esc(id)}" aria-label="Course pace">${courseOptions(selectedCoursePace(c))}</select>
      <a class="btn btn-sm" href="/api/course/markdown?id=${encodeURIComponent(id)}&speed=${S.speed}" download>Export Markdown</a>
      <details class="more-menu"><summary class="btn btn-sm">More</summary><div class="more-menu-items">
        ${checkable.length >= 2 && !S.placement[id] ? `<button class="btn-text" data-act="placement-open" data-id="${esc(id)}">Skip what you know</button>` : ''}
        ${!pending && !active && S.data.ai.ready_for.summarize ? `<button class="btn-text" data-act="course-remake" data-id="${esc(id)}">${oldFormat(c) ? 'Rewrite with the new format' : 'Write the parts again'}</button>` : ''}
        <button class="btn-text" data-act="course-end" data-id="${esc(id)}">End course</button>
      </div></details>
    </div></section>
    ${oldFormat(c) && !active ? `<p class="note course-upgrade">This course was made before parts had a recap, tasks with time estimates, and tools and terms. <button class="btn-text" data-act="course-remake" data-id="${esc(id)}">Rewrite with the new format</button> (your ticks on parts and your notes are kept).</p>` : ''}
    ${ov ? `<section class="section card lesson course-overview"><details ${keepOpen(`ov:${id}`, !watched)}><summary><h2 class="h" style="display:inline">What you'll learn</h2></summary>
      ${(ov.outcomes || []).length ? `<ul class="course-outcomes">${ov.outcomes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${ov.audience || (ov.prerequisites || []).length ? `<div class="overview-meta">
        ${ov.audience ? `<div><div class="lesson-sub">Who it's for</div><p>${esc(ov.audience)}</p></div>` : ''}
        ${(ov.prerequisites || []).length ? `<div><div class="lesson-sub">Know first</div><ul class="course-outcomes">${ov.prerequisites.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}</div>` : ''}
      ${ov.outline ? `<div class="lesson-sub">How it goes</div><p class="lesson-text">${esc(ov.outline)}</p>` : ''}</details></section>` : ''}
    ${upNext}
    <section class="section"><h2 class="h">All parts</h2>
    ${groups.map((indexes, w) => {
      const left = indexes.filter(i => !done['p' + i]).length;
      return `<h3 class="outline-group">${daily ? 'Day' : 'Week'} ${w + 1} <span class="faint">· ${left ? `${left} to watch` : 'done ✓'} · ${fmt(indexes.reduce((t, i) => t + c.parts[i].end - c.parts[i].start, 0) / S.speed)}</span></h3>
        <ol class="outline">${indexes.map(outlineRow).join('')}</ol>`;
    }).join('')}</section>
    ${pending && !active ? `<p class="kv-line">Not finished. <button class="btn-text" data-act="course-continue" data-id="${esc(id)}">Continue</button></p>` : ''}
    <p class="kv-line">${esc(c.model || '')}</p>`;
}
function viewPath(id) {
  const back = '<div style="margin-bottom:14px"><a href="#/courses" class="btn-text" style="padding-left:0">← Courses</a></div>';
  const p = S.paths[id];
  if (p === undefined || p === 'loading') return back + '<p class="note">Loading learning path…</p>';
  if (p?.error) return back + `<p class="note">Could not load the learning path: ${esc(p.error)}</p>`;
  if (!p?.video_ids) return back + '<p class="note">Learning path not found.</p>';
  const items = [];
  for (const vid of p.video_ids) {
    if (!byId(vid)) continue;
    const course = S.courses[vid];
    if (course?.parts?.length) course.parts.forEach((part, i) => items.push({ vid, i, part }));
    else items.push({ vid, missing: true });
  }
  const progress = vid => S.courses[vid]?.progress || {};
  const watched = it => !it.missing && !!progress(it.vid)['p' + it.i];
  const written = items.filter(it => !it.missing), watchedN = written.filter(watched).length, unwatched = written.length - watchedN;
  const per = p.per_week || 2, daily = p.daily_minutes != null;
  const groups = daily
    ? courseDays(items.map(it => it.missing ? { start: 0, end: 0 } : it.part), p.daily_minutes, S.speed).map(indexes => indexes.map(i => items[i]))
    : Array.from({ length: Math.ceil(items.length / per) }, (_, w) => items.slice(w * per, (w + 1) * per));
  const finishDate = courseFinish({ per_week: per, daily_minutes: p.daily_minutes }, unwatched, 0, written.filter(it => !watched(it)).map(it => it.part));
  const finish = finishDate ? ` · done by ${finishDate}` : '';
  const title = vid => byId(vid)?.title || '';
  const watch = it => `<button class="btn btn-sm" data-act="play-at" data-id="${esc(it.vid)}" data-t="${Math.floor(it.part.start)}">▶ Watch ${clock(it.part.start)}–${clock(it.part.end)}</button>`;
  const open = vid => `<a class="btn-text" href="#/course?id=${encodeURIComponent(vid)}">Open course</a>`;
  const row = it => {
    if (it.missing) return `<li class="course-part path-item"><div class="course-head"><b>${esc(title(it.vid))}</b>: being split into parts…</div></li>`;
    const key = 'p' + it.i;
    const label = `<b>${esc(title(it.vid).slice(0, 50))}</b> · Part ${it.i + 1}: ${it.part.pending ? 'being written…' : esc(it.part.title || 'Untitled')}`;
    const name = it.part.pending ? label : `<label class="keep"><input type="checkbox" data-change="course-progress" data-id="${esc(it.vid)}" data-key="${key}" ${progress(it.vid)[key] ? 'checked' : ''}> ${label}</label>`;
    return `<li class="course-part path-item${watched(it) ? ' done' : ''}"><div class="course-head">${name}<span class="path-actions">${watch(it)}${open(it.vid)}</span></div></li>`;
  };
  return `${back}<section>
    <div class="eyebrow">Learning path · ${plural(p.video_ids.length, 'video')} · ${plural(groups.length, daily ? 'day' : 'week')}</div>
    <h1 class="display">${esc(p.title)}<em>${unwatched ? `${watchedN} of ${written.length} parts watched${finish}` : 'All watched'}</em></h1>
    <div class="meter"><i style="width:${written.length ? watchedN / written.length * 100 : 0}%"></i></div>
    <div class="actions" style="margin-top:14px">
      <select data-change="path-pace" data-id="${esc(id)}" aria-label="Learning path pace">${courseOptions(selectedCoursePace(p))}</select>
      ${tip('One pace for every part of every video in this path, in the order shown. The videos’ own course paces are not used here.')}
      <a class="btn btn-sm" href="/api/path/markdown?id=${encodeURIComponent(id)}&speed=${S.speed}" download>Export Markdown</a>
      ${p.video_ids.length > 1 ? `<button class="btn btn-sm" data-act="path-reorder-toggle" data-id="${esc(id)}">${S.pathReorder[id] ? 'Done reordering' : 'Reorder videos'}</button>` : ''}
      <button class="btn btn-sm" data-act="path-rename" data-id="${esc(id)}">Rename</button>
      <button class="btn-text" data-act="path-delete" data-id="${esc(id)}">Delete path</button>
    </div></section>
    ${S.pathReorder[id] ? `<section class="section card"><h2 class="h">Video order</h2>
      <p class="hint" style="margin-top:0">Move videos up or down; weeks and dates update right away.</p>
      <ol class="course-parts">${p.video_ids.map((vid, idx) => `<li class="course-part path-item"><div class="course-head">
        <span><b>${idx + 1}.</b> ${esc(title(vid) || vid)}</span>
        <span class="path-actions">
          <button class="btn btn-sm" data-act="path-move" data-id="${esc(id)}" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
          <button class="btn btn-sm" data-act="path-move" data-id="${esc(id)}" data-idx="${idx}" data-dir="1" ${idx === p.video_ids.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
        </span></div></li>`).join('')}</ol></section>` : ''}
    ${groups.map((group, w) => {
      const toWatch = group.filter(it => !it.missing && !watched(it)).length;
      const secs = group.reduce((t, it) => t + (it.missing ? 0 : it.part.end - it.part.start), 0);
      return `<section class="section card"><h2 class="h">${daily ? 'Day' : 'Week'} ${w + 1} <span class="faint" style="font-weight:400">· ${toWatch ? `${toWatch} to watch` : 'done ✓'} · ${fmt(secs / S.speed)} at ${sx(S.speed)}</span></h2>
        <ol class="course-parts" start="${items.indexOf(group[0]) + 1}">${group.map(row).join('')}</ol></section>`;
    }).join('')}`;
}
// Accuracy check (accuracy.py): Gemini watches the video and judges what the summary and rating say
const VERDICT_TEXT = { correct: ['Right', 'acc-ok'], partly: ['Partly', 'acc-partly'], wrong: ['Wrong', 'acc-wrong'], not_in_video: ['Not in video', 'acc-wrong'] };
async function loadAccuracy(id) {
  S.accuracy ||= {};
  if (S.accuracy[id] !== undefined) return;
  S.accuracy[id] = 'loading';
  try { S.accuracy[id] = (await api(`/api/accuracy?id=${encodeURIComponent(id)}`)).latest[id] || null; } catch (e) { S.accuracy[id] = null; }
  if (shownVideo() === id && $('#d-accuracy')) $('#d-accuracy').innerHTML = accuracyBox(byId(id));
}
function accuracyBox(v) {
  if (isSample(v.video_id)) return '';
  const a = (S.accuracy || {})[v.video_id];
  if (a === undefined) { loadAccuracy(v.video_id); return ''; }
  const btn = label => `<button class="btn-text" style="padding:0;height:auto" data-act="accuracy-one" data-id="${esc(v.video_id)}" data-job-btn>${label}</button>`;
  if (!a || a === 'loading') return `<div class="kv-line">How accurate is this? ${btn('Check with Gemini')} ${tip('Gemini watches the video on YouTube and checks 5 statements from the summary and rating: right, partly right or wrong, with what the video actually says. Needs a Gemini key; sends the video link and the statements to Google.')}</div>`;
  const r = a.result || {};
  return `<details class="acc" ${keepOpen('accuracy')}><summary>Accuracy check: <b>${a.score ?? '?'}% right</b> <span class="faint">· judged by ${esc(a.judge)} · ${fmtDate(a.created_at)}</span></summary>
    <ul class="acc-list">${(r.statements || []).map(x => { const [label, cls] = VERDICT_TEXT[x.verdict] || ['?', '']; return `<li><span class="acc-tag ${cls}">${label}</span>
      <div><div>${esc(x.text)} <span class="faint">(${esc(x.kind)}${x.t != null ? ` · ${clock(x.t)}${x.time_ok === false && x.actual_time ? `, really ${esc(x.actual_time)}` : ''}` : ''})</span></div>
      ${x.evidence ? `<div class="faint">${esc(x.evidence)}</div>` : ''}</div></li>`; }).join('')}</ul>
    ${(r.missed || []).length ? `<div class="field-label">Not in the summary</div><ul class="bullets">${r.missed.map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
    <div class="kv-line">${btn('Check again')}</div></details>`;
}
async function startAccuracy(body, what) {
  let est;
  try { est = await api('/api/accuracy/estimate', body); } catch (e) { return toast(e.message, true); }
  const cost = est.cost == null ? 'cost unknown' : est.cost === 0 ? 'free' : `about $${est.cost.toFixed(2)}`;
  if (!confirm(`Check ${plural(est.videos, 'video')} with ${est.judge}?\n\nSends each video's YouTube link and 5 statements from its summary and rating to Google Gemini. About ${tokens(est.tokens_in)} tokens in, ${cost}. Takes 1–3 minutes a video.`)) return;
  try { await queued(await api('/api/accuracy', { ids: est.ids }), what); } catch (e) { toast(e.message, true); }
}
async function loadAccuracyAll() {
  S.accuracyAll = 'loading';
  try { S.accuracyAll = await api('/api/accuracy'); } catch (e) { S.accuracyAll = { error: e.message }; }
  if (route() === 'settings/scoring') refresh();
}
function accuracyCard() {
  const A = S.accuracyAll;
  if (A === undefined) loadAccuracyAll();
  const rows = A && A.models ? A.models : [];
  return `<section class="section card"><h2 class="h">How accurate is the AI?</h2>
    <p class="hint">Gemini watches a video on YouTube and checks 5 statements from its summary and rating against it. The score counts right as 1 and partly right as ½. Small local models usually score lower than cloud models.</p>
    ${!A || A === 'loading' ? '<p class="note">Loading…</p>' : A.error ? `<p class="note">Couldn't load: ${esc(A.error)}</p>`
      : rows.length ? `<table class="tbl"><thead><tr><th>Model that wrote the notes</th><th>Videos checked</th><th>Right</th></tr></thead><tbody>${rows.map(m => `<tr><td>${esc(m.model)}</td><td>${m.videos}</td><td><b>${m.score}%</b></td></tr>`).join('')}</tbody></table>`
      : '<p class="note">No checks yet.</p>'}
    <div class="actions"><button class="btn btn-sm" data-act="accuracy-random" data-job-btn>Check 5 random short videos</button></div></section>`;
}
function drawerSummary(v) {
  const result = S.summaryCache[v.video_id];
  if (result === 'loading' || result === undefined) return '<div class="kv-line">Loading summary…</div>';
  if (result?.error) return `<div class="kv-line">Could not load summary: ${esc(result.error)}. <button class="btn-text" style="padding:0;height:auto" data-act="summary-retry" data-id="${esc(v.video_id)}">Retry</button></div>`;
  if (!result?.summary) return S.data.ai.ready_for.summarize
    ? `<div class="kv-line">No summary yet. <button class="btn-text" style="padding:0;height:auto" data-act="summarize-one" data-id="${esc(v.video_id)}" data-job-btn>Summarise</button> <span class="faint">(local models take about 1–2 minutes)</span></div>`
    : '<div class="kv-line">No summary yet. <a href="#/settings/routing">Choose an AI for summaries in Settings</a>.</div>';
  const s = result.summary, moments = result.moments || {};
  const cur = S.data.ai.language || 'English';
  const at = t => Number.isFinite(+t) ? Math.max(0, Math.floor(+t)) : 0;
  const time = t => t == null || !Number.isFinite(+t) ? '' : `<button class="time-link" data-act="seek" data-t="${at(t)}">${clock(at(t))}</button>`;   // no time: no fake 0:00 link
  const relationLabel = { prerequisite: 'Prerequisites', deeper: 'Go deeper', other_view: 'Other views', same_topic: 'Same topic' };
  const grouped = {};
  for (const item of s.learn_more?.related || []) (grouped[item.relation] ||= []).push(item);
  return `<div class="sum">${isSample(v.video_id) ? '<div class="kv-line">Sample summary, written by hand</div>' : ''}
    ${otherLang(s.language) ? `<div class="kv-line lang-note">Summary in ${esc(s.language)} · <button class="btn-text" style="padding:0;height:auto" data-act="summarize-one" data-id="${esc(v.video_id)}" data-job-btn>Redo in ${esc(cur)}</button></div>` : ''}
    ${s.minutes?.length ? `<div class="field-label">Minutes</div><ul>${s.minutes.map((m, i) => `<li><div class="chap"><span>${time(m.t)}</span><span><b>${esc(m.topic)}</b>${(m.notes || []).map(n => `<small class="minute-note">${esc(n)}</small>`).join('')}${(moments[i] || []).length ? `<span class="also">Also in ${(moments[i] || []).map(x => `<button class="also-chip" data-act="play-at" data-id="${esc(x.video_id)}" data-t="${at(x.t)}" title="${esc(x.title)} @ ${clock(at(x.t))}">${esc(x.title)} · ${clock(at(x.t))}</button>`).join('')}</span>` : ''}</span></div></li>`).join('')}</ul>` : ''}
    ${s.claims?.length ? `<div class="field-label">Key claims and quotes</div><ul>${s.claims.map(c => `<li><div class="chap"><span>${time(c.t)}</span><span><b>${esc(c.kind)}</b> · ${esc(c.text)}</span></div></li>`).join('')}</ul>` : ''}
    ${s.quiz?.length ? `<div class="field-label">Check yourself</div><ul>${s.quiz.map((q, i) => `<li><div class="chap"><span>${time(q.t)}</span><span>${esc(q.q)} <details ${keepOpen('quiz' + i)}><summary>Show answer</summary><p>${esc(q.a)}</p></details></span></div></li>`).join('')}</ul>` : ''}
    ${s.takeaways?.length ? `<div class="field-label">Takeaways</div><ul class="bullets">${s.takeaways.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${Object.entries(grouped).map(([kind, items]) => `<div class="field-label">${esc(relationLabel[kind] || kind)}</div><ul>${items.map(x => `<li><button class="btn-text rel-link" data-act="open" data-id="${esc(x.video_id)}">${esc(byId(x.video_id)?.title || x.video_id)}</button> <span class="faint">· ${esc(x.why)}</span></li>`).join('')}</ul>`).join('')}
    ${(s.learn_more?.searches || []).length ? `<div class="field-label">YouTube searches</div><ul>${s.learn_more.searches.map(x => `<li><a href="https://www.youtube.com/results?search_query=${encodeURIComponent(x.query || '')}" target="_blank" rel="noopener">${esc(x.query)}</a> · ${esc(x.why)}</li>`).join('')}</ul>` : ''}
    <div id="d-accuracy">${accuracyBox(v)}</div>
    <div class="kv-line">${esc(s.model || '')}${s.checked && 'fixed' in s.checked ? ` · Checked against the transcript${s.checked.fixed || s.checked.dropped || s.checked.added
      ? `: ${[[s.checked.fixed, 'fixed'], [s.checked.dropped, 'removed'], [s.checked.added, 'added']].filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join(', ')}` : ', all right'}` : ''}</div></div>`;
}
async function loadSummary(id) {
  if (Object.hasOwn(S.summaryCache, id)) return;
  S.summaryCache[id] = 'loading';
  const url = `/api/summary?id=${encodeURIComponent(id)}`;
  try { S.summaryCache[id] = await api(url + '&moments=0'); }
  catch (e) { S.summaryCache[id] = { error: e.message }; }
  showSummary(id);
  if (!S.summaryCache[id]?.summary) return;
  try { const r = await api(url); if (S.summaryCache[id]?.summary) { S.summaryCache[id].moments = r.moments; showSummary(id); } }
  catch (e) { /* "Also in" moments are extra: the summary is already shown */ }
}
function showSummary(id) {
  const v = byId(id);
  if (!v || shownVideo() !== id) return;
  for (const [sel, f] of [['#d-summary', drawerSummary], ['#d-rating', drawerRating], ['#d-take', quickTake]]) if ($(sel)) $(sel).innerHTML = f(v);
}
function ratingFormula(custom) {
  return { depth: .45, value: .40, freshness: .15, interest_penalty: 2, interest_bonus: .5, ...custom };
}
function formulaExample(f) {
  const quality = (7*f.depth + 6*f.value + 8*f.freshness) / Math.max(.0001, f.depth+f.value+f.freshness);
  const fit = 5, interest = -f.interest_penalty * Math.max(0, Math.min(1, (7-fit)/4));
  return `${(Math.max(0, Math.min(10, quality+interest))).toFixed(1)} = quality ${quality.toFixed(1)} (7 × ${Math.round(f.depth*100)}% + 6 × ${Math.round(f.value*100)}% + 8 × ${Math.round(f.freshness*100)}%) + interest ${interest.toFixed(1)}`;
}
function drawerSlides(v) {
  const vis = v.visual || {}, cached = S.detailCache[v.video_id], full = cached && cached !== 'loading' ? cached : null;
  const busy = S.data.job.running && S.data.job.kind === 'visual'
    && ((S.busy.visual || []).includes(v.video_id) || (vis.job && ['queued', 'downloading', 'reading'].includes(vis.job.status)));
  const mark = v.has_visuals == null ? '' : v.has_visuals ? 'checked' : '';
  const head = `<label class="check"><input type="checkbox" data-change="has-visuals" data-id="${esc(v.video_id)}" ${mark}>
    <span>Has slides / whiteboard / on-screen code${v.has_visuals == null && vis.hint ? ` <span class="faint">(suggested: ${esc(vis.hint)})</span>` : ''}</span></label>`;
  const readBtn = label => `<button class="btn-text" style="padding:0;height:auto" data-act="vis-one" data-id="${esc(v.video_id)}" data-job-btn>${label}</button>`;
  let body = '';
  if (busy) body = `<div class="kv-line"><span class="spin" style="display:inline-block;vertical-align:-1px"></span> Reading slides${vis.job && vis.job.status !== 'done' && vis.job.status !== 'failed' ? `: ${esc(vis.job.status)}${vis.job.progress ? ` ${Math.round(vis.job.progress * 100)}%` : ''}` : ''}… The job log is on the Playlists page.</div>`;
  else if (vis.slides && full?.visuals) {
    body = `<div class="strip">${full.visuals.filter(x => x.thumb).map(x => `<button data-act="seek" data-t="${Math.floor(x.t)}" title="${esc((x.text || x.visual || '').slice(0, 140))}">
        <img src="/frames/${encodeURIComponent(v.video_id)}/${esc(x.thumb.replace('.jpg', ''))}.jpg" alt="" loading="lazy"><time>${clock(x.t)}</time></button>`).join('')}</div>
      <details style="margin-top:6px" ${keepOpen('slides')}><summary>On-screen text · ${plural(full.visuals.length, 'slide')}</summary>
        ${full.visuals.map(x => `<button class="tline" data-act="seek" data-t="${Math.floor(x.t)}"><time>${clock(x.t)}</time><span>${x.visual ? `<i>${esc(x.visual)}</i><br>` : ''}<span class="slide-text">${esc(x.text)}</span></span></button>`).join('')}
      </details>
      <div class="kv-line">${readBtn('Read again')}</div>`;
  } else if (vis.slides) { if (cached !== 'loading') loadDetails(v.video_id); body = '<div class="kv-line">Loading slides…</div>'; }
  else if (vis.job?.status === 'failed') body = `<div class="kv-line">Last try failed: ${esc((vis.job.error || '').slice(0, 120))}. ${readBtn('Try again')}</div>`;
  else if (vis.job?.status === 'done') body = `<div class="kv-line">Read: no frames with slides or code were found. ${readBtn('Read again')}</div>`;
  else if (v.has_visuals) body = `<div class="kv-line">${readBtn('Read slides now')} <span class="faint">(about ${Math.max(1, Math.round((v.duration_seconds || 0) / 60 * 1.4 * 7 / 60))} min)</span></div>`;
  return `<span class="field-label">Slides and whiteboard</span>${head}${body}`;
}
function drawerDetails(v) {
  const det = v.details, cached = S.detailCache[v.video_id], full = cached === 'loading' ? null : cached;
  const fetchBtn = label => `<button class="btn-text" style="padding:0;height:auto" data-act="details-one" data-id="${esc(v.video_id)}" data-job-btn>${label}</button>`;
  if (!det) return `<span class="field-label">Details</span><div class="kv-line">Not fetched yet. ${fetchBtn('Fetch now')}</div>`;
  const head = det.status === 'done'
    ? `${det.caption_kind === 'manual' ? 'Captions' : 'Auto captions'} (${esc(det.caption_lang || '?')})${det.chapters ? ` · ${plural(det.chapters, 'chapter')}` : ''}`
    : `${esc(DETAIL_LABEL[det.status] || det.status)}${det.chapters ? ` · ${plural(det.chapters, 'chapter')}` : ''}`;
  if (!full) {
    if (det.status !== 'unavailable') loadDetails(v.video_id);
    return `<span class="field-label">Details</span><div class="kv-line">${head}${det.status === 'unavailable' || det.status === 'failed' ? ` · ${fetchBtn('Try again')}` : ''}</div>`;
  }
  const asrBtn = label => `<button class="btn-text" style="padding:0;height:auto" data-act="asr-one" data-id="${esc(v.video_id)}" data-job-btn>${label}</button>`;
  const job = det.asr;
  const asrLine = det.sources.length > 1
    ? `<div style="margin-top:10px"><span class="field-label">Transcript used for search, ratings and summaries</span>
        <div class="seg" style="max-width:360px">${[['captions', 'YouTube captions'], ['local-asr', `Local (Whisper${det.asr_language ? ', ' + esc(det.asr_language) : ''})`]].map(([k, l]) =>
          `<button data-act="transcript-source" data-id="${esc(v.video_id)}" data-source="${k}" class="${full.transcript === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>`
    : S.data.job.running && S.data.job.kind === 'asr' && ((S.busy.asr || []).includes(v.video_id) || (job && ['queued', 'downloading', 'transcribing'].includes(job.status)))
      ? `<div class="kv-line"><span class="spin" style="display:inline-block;vertical-align:-1px"></span> Transcribing locally${job && !['done', 'failed'].includes(job.status) ? `: ${esc(job.status)}${job.progress ? ` ${Math.round(job.progress * 100)}%` : ''}` : ''}…</div>`
    : det.asr_reason
      ? `<div class="kv-line">${det.asr_reason === 'wrong_script' ? 'These captions look like the wrong script for the spoken language.' : 'No captions.'}
          ${job?.status === 'failed' ? `Last try failed: ${esc((job.error || '').slice(0, 120))}. ` : ''}${job?.status === 'done' ? `Transcribed locally: no speech found (music or silence). ${asrBtn('Try again')}` : asrBtn('Transcribe locally')}</div>` : '';
  return `<span class="field-label">Details</span><div class="kv-line">${head}${det.sources.includes('local-asr') && det.sources.length === 1 ? ' · local transcript' : ''} · ${fetchBtn('Refresh')}</div>
    ${asrLine}
    ${full.chapters.length ? `<div style="margin-top:10px">${full.chapters.map(c => `<button class="chap" data-act="seek" data-t="${Math.floor(c.start)}"><time>${clock(c.start)}</time><span>${esc(c.title)}</span></button>`).join('')}</div>` : ''}
    ${full.description ? `<details style="margin-top:12px" ${keepOpen('desc', S.data.ai.show_descriptions)}><summary>Show description</summary><p class="desc-text">${esc(full.description)}</p></details>` : ''}
    ${full.segments.length ? `<details style="margin-top:10px" ${keepOpen('transcript', route() === 'video')}><summary>Transcript · ${plural(full.segments.length, 'line')}</summary>
      <div class="transcript">${full.segments.map(g => `<button class="tline" data-act="seek" data-t="${Math.floor(g.start)}"><time>${clock(g.start)}</time><span>${esc(g.text)}</span></button>`).join('')}</div></details>` : ''}`;
}
async function loadDetails(id) {
  if (S.detailCache[id] === 'loading') return;
  S.detailCache[id] = 'loading';
  try {
    S.detailCache[id] = (await api(`/api/video?id=${encodeURIComponent(id)}`)).details;
  } catch (e) { delete S.detailCache[id]; return; }
  if (shownVideo() === id && $('#d-details')) { $('#d-details').innerHTML = drawerDetails(byId(id)); $('#d-slides').innerHTML = drawerSlides(byId(id)); }
}
function seek(t) {
  const f = $('.drawer .embed iframe') || $('.video-page .embed iframe'), v = shownVideo() && byId(shownVideo());
  if (v && isSample(v.video_id)) { toast(`On a real video this plays from ${clock(Math.max(0, t | 0))}`); return; }
  if (f && v) f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.video_id)}?rel=0&autoplay=1&start=${Math.max(0, t | 0)}`;
}
const catNote = v => v.category_locked
  ? `${v.category_source === 'ai' ? 'Accepted from an AI suggestion.' : 'Set by hand.'} <button class="btn-text" style="height:auto;padding:0;font-size:12.5px" data-act="reset-cat" data-id="${esc(v.video_id)}">Sort automatically instead</button>`
  : '';
const drawerSug = v => v.suggestion ? `<div class="sug-box"><span class="field-label">AI suggestion</span>${sugLine(v).replace('AI suggests ', '')}</div>` : '';
function syncDrawer() {
  const v = shownVideo() && byId(shownVideo());
  if (!v || !$('#d-status')) return;
  for (const b of $$('#d-status button')) b.classList.toggle('on', b.dataset.status === v.status);
  $('#d-cat').value = v.category;
  $('#d-cat-note').innerHTML = catNote(v);
  $('#d-sug').innerHTML = drawerSug(v);
  $('#d-rating').innerHTML = drawerRating(v);
  if ($('#d-slides')) $('#d-slides').innerHTML = drawerSlides(v);
  if ($('#d-take')) $('#d-take').innerHTML = quickTake(v);
}
function saveNotes() {
  const ta = $('#d-notes'), v = shownVideo() && byId(shownVideo());
  if (ta && v && ta.value !== (v.notes || '')) update([v.video_id], { notes: ta.value });
}
function openDrawer(id) {
  saveNotes();
  if (route() === 'video') { if (routeParam('id') !== id) location.hash = `#/video?id=${encodeURIComponent(id)}`; return; }   // the full page has no panel
  if (S.drawer !== id) {
    S.drawerOpen = {};
    // Kept on this computer for a future taste model; the server counts one visit per half hour
    if (!isSample(id)) api('/api/videos/opened', { id }).catch(() => {});
  }
  S.drawer = id; renderDrawer();
}
// Open/closed sections of the video panel, remembered so redraws (a task finishing, details reloading) don't close them
const keepOpen = (k, dflt = false) => `data-keep="${k}" ${(S.drawerOpen[k] ?? dflt) ? 'open' : ''}`;
document.addEventListener('toggle', e => {
  const k = e.target.dataset?.keep, sec = e.target.dataset?.sec;
  if (k) S.drawerOpen[k] = e.target.open;
  if (sec) { let o = {}; try { o = JSON.parse(localStorage[SECTIONS_KEY] || '{}'); } catch (err) {} o[sec] = e.target.open; localStorage[SECTIONS_KEY] = JSON.stringify(o); }
}, true);
function closeDrawer() { saveNotes(); S.drawer = null; renderDrawer(); }

/* ---------------- updates ---------------- */
async function update(ids, patch) {
  if (!ids.length) return;
  for (const id of ids) {
    const v = byId(id);
    if (!v) continue;
    Object.assign(v, patch);
    if (patch.category !== undefined) { v.category_locked = 1; v.category_source = 'manual'; v.suggestion = null; }
  }
  refresh(); syncDrawer();
  try { await api('/api/videos/update', { ids, ...patch }); } catch (e) { toast(e.message, true); await load(); }
}
function askName() {
  const n = (prompt('Name for the new category:') || '').trim();
  return n && n !== '__new' ? n : null;
}
function setView(patch) {
  Object.assign(S.view, patch);
  S.sel.clear(); S.limit = 150;
  if (route() !== '') location.hash = '#/';
  else refresh();
  scrollTo(0, 0);
}

/* ---------------- events ---------------- */
let aboutRecorder = null, aboutStream = null, aboutChunks = [], aboutTimer = null, aboutStarted = 0;
function releaseAboutMic() {
  clearInterval(aboutTimer); aboutTimer = null;
  aboutStream?.getTracks().forEach(track => track.stop()); aboutStream = null;
}
async function startAboutRecording() {
  const a = S.about;
  a.error = '';
  try {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Voice recording is unavailable in this browser. Type instead.');
    aboutStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const types = ['audio/webm;codecs=opus', 'audio/ogg', 'audio/mp4'];
    const mimeType = types.find(type => MediaRecorder.isTypeSupported(type));
    aboutChunks = [];
    aboutRecorder = new MediaRecorder(aboutStream, mimeType ? { mimeType } : undefined);
    aboutRecorder.ondataavailable = event => { if (event.data?.size) aboutChunks.push(event.data); };
    aboutRecorder.onstop = async () => {
      releaseAboutMic(); a.recording = false; a.error = 'Transcribing…'; refresh();
      try {
        const blob = new Blob(aboutChunks, { type: aboutRecorder.mimeType || mimeType || 'audio/webm' });
        const buffer = await blob.arrayBuffer();
        let binary = ''; for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
        const result = await api('/api/voice/transcribe', { audio: btoa(binary), mime: blob.type });
        a.look = [a.look.trim(), result.text].filter(Boolean).join(a.look.trim() ? '\n' : ''); a.error = '';
      } catch (err) { a.error = err.message; toast(err.message, true); }
      aboutRecorder = null; aboutChunks = []; refresh(); $('#ai-look')?.focus();
    };
    aboutRecorder.start(); a.recording = true; a.seconds = 0; aboutStarted = Date.now();
    aboutTimer = setInterval(() => {
      a.seconds = Math.floor((Date.now() - aboutStarted) / 1000);
      if (a.seconds >= 180) stopAboutRecording();
      else { const button = $('[data-act="voice-rec"]'); if (button) button.innerHTML = `<span class="rec-dot" aria-hidden="true"></span>■ Stop ${clock(a.seconds)}`; }
    }, 1000);
    refresh();
  } catch (err) {
    releaseAboutMic(); a.recording = false; aboutRecorder = null; aboutChunks = [];
    a.error = err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError'
      ? "Allow the microphone for this page (the address bar's site settings), or type instead" : err.message;
    refresh(); toast(a.error, true);
  }
}
function stopAboutRecording() {
  if (aboutRecorder && aboutRecorder.state !== 'inactive') aboutRecorder.stop();
  else releaseAboutMic();
  S.about.recording = false; refresh();
}
document.addEventListener('click', async e => {
  if (S.jobsOpen && !e.target.closest('#jobs')) { S.jobsOpen = false; renderJobs(); }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, id = el.dataset.id;
  if (el.tagName === 'A' && el.getAttribute('href') === '#/') e.preventDefault();
  switch (act) {
    case 'storage-refresh': S.storage = null; await loadStorage(); break;
    case 'usage-refresh': await loadUsage(); break;
    case 'channel-follow': {
      const value = (el.dataset.value || $('#ch-value')?.value || '').trim();
      if (!value) { toast('Paste a channel link, @handle or video link first', true); $('#ch-value')?.focus(); break; }
      try { await queued(await api('/api/channels/follow', { value, auto: $('#ch-auto')?.value || 'summarize' }), 'Following the channel'); if ($('#ch-value')) $('#ch-value').value = ''; }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'channel-hide':
      try { await api('/api/channels/hide-suggestion', { name: el.dataset.name }); await loadChannels(); toast(`${el.dataset.name} won't be suggested again`); }
      catch (err) { toast(err.message, true); }
      break;
    case 'channel-unfollow':
      if (!confirm(`Stop following ${el.dataset.title}? Its videos already in your library stay.`)) break;
      try { await api('/api/channels/unfollow', { id: el.dataset.id }); await loadChannels(); toast(`Unfollowed ${el.dataset.title}`); } catch (err) { toast(err.message, true); }
      break;
    case 'channel-import': {
      const old = el.textContent; el.disabled = true; el.textContent = 'Counting videos…';
      try {
        const e = await api('/api/channels/estimate', { id: el.dataset.id }), sm = e.summarize;
        const cost = !e.to_summarize ? 'nothing to summarise' : sm.cost == null ? 'cost unknown for this model' : sm.cost === 0 ? 'free (local model)' : `about $${sm.cost < 0.01 ? '0.01 or less' : sm.cost.toFixed(2)}`;
        const when = !e.to_summarize ? '' : !sm.ready ? '\nNo AI is set up for summaries yet, so they wait for you.'
          : e.night ? `\nThat is a big channel, so the summaries wait for the night queue (from ${atTime(e.night_at)}).` : '';
        if (confirm(`Import all of ${el.dataset.title}?\n\n${plural(e.videos, 'video')} (${e.hours} h), ${e.new} not in your library yet.\n`
          + `Details and transcripts are fetched for all, then ${plural(e.to_summarize, 'video')} summarised with ${sm.uses}: ${cost}.${when}`))
          await queued(await api('/api/channels/import', { id: el.dataset.id }), `Importing ${el.dataset.title}`);
      } catch (err) { toast(err.message, true); }
      el.disabled = false; el.textContent = old; break;
    }
    case 'channel-ask': S.ask.src = `_channel-${el.dataset.id}`; S.ask.cat = ''; S.ask.video = null; S.ask.thread = []; location.hash = '#/ask'; break;
    case 'channel-check':
      try { await queued(await api('/api/channels/check', {}), 'Checking followed channels'); } catch (err) { toast(err.message, true); }
      break;
    case 'storage-backup': {
      try { await queued(await api('/api/files/backup', {}), 'Library backup'); S.storage = null; await loadStorage(); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'storage-restore': {
      const name = el.dataset.name, date = el.dataset.date;
      if (!confirm(`Restore the backup from ${date}? Your current library will first be saved as a safety backup. The current library and taxonomy will be replaced.`)) break;
      try { S.storage = null; await api('/api/files/restore', { name }); await load(); toast('Backup restored'); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'storage-clear': {
      const key = el.dataset.key, label = el.dataset.label;
      const lost = { frames: 'slide pictures (their text stays)', media: 'cached media files', logs: 'log files except today’s log' }[key];
      if (!lost || !confirm(`Clear ${label}? This permanently removes ${lost}.`)) break;
      try { const result = await api('/api/files/clear', { key }); toast(`Cleared ${Number(result.removed) || 0} files`); S.storage = null; await loadStorage(); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'storage-copy-path':
      try { await navigator.clipboard.writeText(el.dataset.path); toast('Path copied'); }
      catch { toast('Could not copy; select the path and copy it by hand', true); }
      break;
    case 'storage-open-folder':
      try { await api('/api/files/open-folder', {}); toast('Opening the data folder'); }
      catch (err) { toast(err.message, true); }
      break;
    case 'storage-prune': {
      if (!confirm(`Drop ${el.dataset.size} of vectors from embedding models you no longer use? If you switch back to one of them, its meaning index is built again.`)) break;
      try { await queued(await api('/api/files/prune-vectors', {}), 'Drop old vectors'); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'storage-delete': {
      const area = el.dataset.area, name = el.dataset.name;
      if (!confirm(`Delete ${name}? This permanently removes this ${area === 'backups' ? 'backup' : 'export'}.`)) break;
      try { await api('/api/files/delete', { area, name }); S.storage = null; await loadStorage(); toast('File deleted'); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'voice-rec': if (S.about.recording) stopAboutRecording(); else startAboutRecording(); break;
    case 'interests-draft': {
      S.about.look = $('#ai-look')?.value || ''; S.about.error = ''; S.about.drafting = true; refresh();
      try { S.about.suggestion = (await api('/api/interests/draft', { text: S.about.look, current: $('#ai-interests')?.value || '', library: S.lib })).interests; }
      catch (err) { S.about.error = err.message; toast(err.message, true); }
      finally { S.about.drafting = false; refresh(); }
      break;
    }
    case 'interests-use': case 'interests-edit': {
      const target = $('#ai-interests'); if (target) { target.value = S.about.suggestion; target.dispatchEvent(new Event('input', { bubbles: true })); target.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      S.about.suggestion = ''; refresh();
      if (act === 'interests-use') $('[data-act="ai-save-prefs"]')?.focus(); else $('#ai-interests')?.focus();
      break;
    }
    case 'interests-discard': S.about.suggestion = ''; refresh(); break;
    case 'v-status': setView({ status: el.dataset.v }); break;
    case 'home-picks': S.view.status = 'todo'; S.view.cat = ''; S.view.src = ''; S.view.sort = 'score'; S.view.verdict = 'watch'; S.sel.clear(); S.limit = 150; if (route() !== '') location.hash = '#/'; else refresh(); break;
    case 'v-cat': setView({ cat: el.dataset.v, status: S.view.status === 'gone' ? 'todo' : S.view.status }); break;
    case 'v-src': setView({ src: el.dataset.v }); break;
    case 'cycle': { const v = byId(id); if (v) update([id], { status: NEXT[v.status] || 'in_progress' }); break; }
    case 'set-status': update([id], { status: el.dataset.status }); break;
    case 'open': openDrawer(id); break;
    case 'open-why': openDrawer(id); requestAnimationFrame(() => $('#why-score')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); break;
    case 'close': closeDrawer(); break;
    case 'step': { const i = S.visible.findIndex(x => x.video_id === S.drawer) + +el.dataset.dir; if (S.visible[i]) openDrawer(S.visible[i].video_id); break; }
    case 'pick': if (el.checked) S.sel.add(id); else S.sel.delete(id); renderList(); break;
    case 'sel-all': S.visible.forEach(v => S.sel.add(v.video_id)); renderList(); break;
    case 'sel-clear': S.sel.clear(); renderList(); break;
    case 'bulk': {
      const ids = [...S.sel]; S.sel.clear();
      await update(ids, { status: el.dataset.status });
      toast(`${plural(ids.length, 'video')} marked ${STATUS_LABEL[el.dataset.status].toLowerCase()}`);
      break;
    }
    case 'more': S.limit += 50; renderList(); break;
    case 'search-more': S.search.limit += 50; renderSearchResults(); break;
    case 'seek': seek(+el.dataset.t); break;
    case 'ask-go': runAsk(); break;
    case 'ask-open': S.ask.returnFocus = el; S.ask.open = true; renderAskPop(); $('#aq')?.focus({ preventScroll: true }); break;
    case 'ask-close': S.ask.open = false; renderAskPop(); (S.ask.returnFocus || $('#ask-fab'))?.focus(); break;
    case 'ask-full': S.ask.open = false; break;
    case 'ask-new': S.ask.thread = []; S.ask.q = ''; if (route() === 'ask') location.hash = '#/ask'; else renderAskPop(); break;
    case 'ask-unscope': S.ask.video = null; renderAsk(); break;
    case 'ask-video': askAbout(id); break;
    case 'ask-copy': {
      const th = S.ask.thread;
      if (!th.length) break;
      const text = th.map(r => `Q: ${r.question}\n\n${r.answer}\n\n` + r.sources.filter(x => x.cited).map(x => `[${x.n}] ${askLabel(x)} https://www.youtube.com/watch?v=${x.video_id}&t=${Math.floor(x.t || 0)}s`).join('\n')).join('\n\n---\n\n');
      try { await navigator.clipboard.writeText(text); toast('Copied'); } catch (err) { toast('Copy failed: select the text instead', true); }
      break;
    }
    case 'ask-del':
      if (!confirm(S.ask.thread.length > 1 ? 'Delete this conversation (all its questions and answers)?' : 'Delete this question and its answer?')) break;
      try { await api('/api/ask/delete', { id: +el.dataset.ask }); S.ask.thread = []; history.replaceState(null, '', '#/ask'); refresh(); loadAskHistory(); toast('Deleted'); }
      catch (err) { toast(err.message, true); }
      break;
    case 'vis-run': case 'vis-one': {
      try {
        if (!await confirmEstimate('/api/visuals/plan', 'Read slides')) break;
        const res = await api('/api/visuals', act === 'vis-one' ? { ids: [id] } : {});
        S.busy = { visual: act === 'vis-one' ? [id] : videos().filter(v => v.has_visuals === 1 || S.data.visual_categories[v.category]).map(v => v.video_id) };
        await queued(res, 'Slide reading'); renderDrawer();
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'vis-mark-suggested': {
      const ids = el.dataset.ids.split(',').filter(Boolean);
      try { await api('/api/videos/visuals', { ids, value: true }); S.visPlan = null; await load(); toast(`${plural(ids.length, 'video')} marked as having slides`); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'asr-run': case 'asr-one': {
      try {
        if (!await confirmEstimate('/api/asr/plan', 'Transcribe audio')) break;
        const res = await api('/api/asr', act === 'asr-one' ? { ids: [id] } : {});
        S.busy = { asr: act === 'asr-one' ? [id] : videos().filter(v => v.details?.asr_reason).map(v => v.video_id) };
        await queued(res, 'Local transcription'); renderDrawer();
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'transcript-source':
      try {
        await api('/api/transcript/source', { id, source: el.dataset.source });
        delete S.detailCache[id]; await load(); toast(el.dataset.source === 'local-asr' ? 'Using the local transcript' : 'Using YouTube captions');
      } catch (err) { toast(err.message, true); }
      break;
    case 'export-notes': el.closest('details')?.removeAttribute('open'); exportNotes(el.dataset.scope === 'sel' ? [...S.sel] : S.visible.map(v => v.video_id)); break;
    case 'v-verdict': S.view.verdict = el.dataset.v; S.limit = 150; refresh(); break;
    case 's-kind': S.search.kind = el.dataset.v; S.search.res = null; S.search.limit = 50; refresh(); runSearch(); break;
    case 'accept-skips': {
      const ids = el.dataset.ids.split(',').filter(Boolean);
      await setStatuses(ids, 'skipped'); toast(`${plural(ids.length, 'video')} skipped. Undo is ${route() === 'home' ? 'next to the button' : 'above the list'}.`);
      break;
    }
    case 'play-at': playAt(id, +el.dataset.t); break;
    case 'rate-batch': startRate(null); break;
    case 'rate-filtered': startRate(el.dataset.ids.split(',').filter(Boolean)); break;
    case 'rate-one': startRate([id]); break;
    case 'rate-sel': { const r = newOnly([...S.sel], x => byId(x)?.rating, 'rated', 'Rate'); if (r) startRate(r.ids, r.note); break; }
    case 'summarize-one': startSummary([id]); break;
    case 'accuracy-one': startAccuracy({ ids: [id] }, 'Accuracy check'); break;
    case 'accuracy-random': startAccuracy({ random: 5 }, 'Accuracy check'); break;
    case 'redo-language': {
      const o = S.data.other_language || {}, note = `These were made in another language; redo them in ${S.data.ai.language || 'English'}.\n\n`;
      if (o.summaries?.length) await startSummary(o.summaries, note);
      if (o.ratings?.length) await startRate(o.ratings, note);
      break;
    }
    case 'course-make': { const p = coursePace((el.parentElement.querySelector('select[data-pace]') || $('#d-course-pace'))?.value, S.courses[id]); setCourse(id, p.per_week, p.daily_minutes); break; }
    case 'courses-show-all': S.coursesShowAll = true; refresh(); break;
    case 'course-mark': {
      const key = 'p' + el.dataset.part;
      try { const r = await api('/api/course/progress', { id, key, done: true }); S.courses[id].progress = r.progress; }
      catch (err) { toast(err.message, true); break; }
      await load({ keepEdits: true }); scrollTo(0, 0); toast(`Part ${+el.dataset.part + 1} watched`); break;
    }
    case 'course-remake': {
      const c = S.courses[id] || {};
      if (!confirm('Write every part of this course again with your summaries AI? Your ticks on parts and your notes are kept; ticks on tasks and quiz answers start again.')) break;
      try { await queued(await api('/api/course', { id, per_week: c.per_week || 2, daily_minutes: c.daily_minutes ?? null, remake: true }), 'Course'); S.courses[id] = undefined; await loadCourse(id); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'course-continue': { const c = S.courses[id] || {}; setCourse(id, c.per_week || 2, c.daily_minutes ?? null); break; }
    case 'course-end': if (confirm('End this course? Its parts and summaries stay, your ticks are kept until the parts are made again.')) { await setCourse(id, null, null); location.hash = '#/courses'; } break;
    case 'path-rename': {
      const path = S.paths[id];
      if (!path?.title) break;
      const answer = prompt('Rename learning path', path.title);
      if (answer === null || !answer.trim() || answer.trim() === path.title) break;
      try {
        const r = await api('/api/path/update', { id: +id, title: answer.trim() });
        S.paths[id] = { ...path, ...r.path };
        const row = (S.data.paths || []).find(pr => pr.id === +id); if (row) row.title = r.path.title;
        refresh(); toast('Learning path renamed');
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'path-delete': {
      if (!confirm("Delete this learning path? The videos' courses stay.")) break;
      try {
        await api('/api/path/delete', { id: +id });
        delete S.paths[id];
        S.data.paths = (S.data.paths || []).filter(pr => pr.id !== +id);
        location.hash = '#/home';
        toast('Learning path deleted');
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'path-reorder-toggle': S.pathReorder[id] = !S.pathReorder[id]; refresh(); break;
    case 'path-move': {
      const path = S.paths[id];
      const idx = +el.dataset.idx, dir = +el.dataset.dir, next = idx + dir;
      if (!path?.video_ids || next < 0 || next >= path.video_ids.length) break;
      const reordered = [...path.video_ids];
      [reordered[idx], reordered[next]] = [reordered[next], reordered[idx]];
      try {
        const r = await api('/api/path/update', { id: +id, video_ids: reordered });
        S.paths[id] = { ...path, ...r.path };
        const row = (S.data.paths || []).find(pr => pr.id === +id); if (row) row.video_ids = r.path.video_ids;
        refresh();
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'pl-path': {
      const chosen = videos().filter(v => srcEntry(v, id))
        .sort((a, b) => (srcEntry(a, id).position ?? 0) - (srcEntry(b, id).position ?? 0));
      if (chosen.length < 2) { toast('A learning path needs at least 2 videos', true); break; }
      if (chosen.length > 50) { toast('Paths hold up to 50 videos; select videos in Library instead', true); break; }
      try {
        const res = await api('/api/path', { title: playlistName(id), ids: chosen.map(v => v.video_id), per_week: 2, daily_minutes: null });
        if (res.id) await queued(res, 'Learning path'); else toast('Learning path ready');
        await load({ keepEdits: true });
        location.hash = `#/path?id=${res.path_id}`;
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'course-answer': {
      const part = el.dataset.part, q = el.dataset.q, opt = +el.dataset.opt;
      const course = S.courses[id];
      if (!course) break;
      const qobj = (course.parts[+part]?.quiz || [])[+q];
      if (!qobj) break;
      if (opt === qobj.answer) {
        try {
          const r = await api('/api/course/progress', { id, key: `q${part}.${q}`, done: true });
          S.courses[id].progress = r.progress;
          delete S.courseWrong[`${id}:q${part}.${q}`];
        } catch (err) { toast(err.message, true); break; }
        // Show "Correct" for a moment, then the next unanswered question (or the "all answered" line)
        const key = `${id}:${part}`, quiz = course.parts[+part].quiz;
        S.quizStep[key] = +q;
        setTimeout(() => {
          if (S.quizStep[key] !== +q) return;   // the user moved on already
          const later = quiz.findIndex((_, k) => k > +q && !S.courses[id]?.progress?.[`q${part}.${k}`]);
          const any = quiz.findIndex((_, k) => !S.courses[id]?.progress?.[`q${part}.${k}`]);
          if (later >= 0 || any >= 0) S.quizStep[key] = later >= 0 ? later : any; else delete S.quizStep[key];
          if (route() === 'course') refresh();
        }, 900);
      } else {
        S.courseWrong[`${id}:q${part}.${q}`] = opt;
      }
      refresh();
      break;
    }
    case 'video-tab': saveNotes(); S.videoTab = el.dataset.tab; refresh(); break;
    case 'lesson-tab': S.lessonTab[`${id}:${el.dataset.part}`] = el.dataset.tab; refresh(); break;
    case 'quiz-step': S.quizStep[`${id}:${el.dataset.part}`] = +el.dataset.step; refresh(); break;
    case 'placement-open': S.placement[id] = { answers: {} }; refresh(); break;
    case 'placement-cancel': delete S.placement[id]; refresh(); break;
    case 'placement-done': {
      const c = S.courses[id];
      if (!c) break;
      let n = 0, error = null;
      try {
        for (const { i, q } of placementParts(c)) {
          if (S.placement[id]?.answers[i] !== q.answer) continue;
          let reply = await api('/api/course/progress', { id, key: `p${i}`, done: true });
          c.progress = reply.progress;
          reply = await api('/api/course/progress', { id, key: `q${i}.0`, done: true });
          c.progress = reply.progress;
          n++;
        }
      } catch (err) { error = err; toast(err.message, true); }
      const row = (S.data.courses || []).find(x => x.video_id === id);
      if (row) row.done = Object.keys(c.progress || {}).filter(k => k[0] === 'p').length;
      delete S.placement[id];
      refresh();
      if (error) break;   // retry from what the server actually saved
      toast(n ? `Ticked ${plural(n, 'part')} you already know` : 'Nothing ticked: watch them all');
      break;
    }
    case 'remove-sel': {
      const ids = [...S.sel], one = ids.length === 1, notes = ids.filter(x => byId(x)?.notes?.trim()).length;
      if (!confirm(`Remove ${plural(ids.length, 'video')} from YourTube?\n\nThis deletes ${one ? 'its' : 'their'} transcripts, slides, ratings, summaries and search data`
        + `${notes ? `, and your notes on ${plural(notes, 'video')}` : ''}. It can't be undone.\n\nNothing changes on YouTube. A playlist sync won't add `
        + `${one ? 'it' : 'them'} back; adding ${one ? 'it' : 'one'} by its link does.`)) break;
      try { await queued(await api('/api/videos/remove', { ids }), 'Removing'); S.sel.clear(); renderList(); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'summarize-sel': { const r = newOnly([...S.sel], isSummarised, 'summarised', 'Summarise'); if (r) startSummary(r.ids, r.note); break; }
    case 'path-make': {
      const chosen = S.visible.filter(v => S.sel.has(v.video_id));
      if (chosen.length < 2) break;
      const suggested = chosen[0].category || 'Learning path';
      const answer = prompt('Name this learning path', suggested);
      if (answer === null) break;
      try {
        const res = await api('/api/path', { title: answer.trim() || suggested, ids: chosen.map(v => v.video_id), per_week: 2, daily_minutes: null });
        if (res.id) await queued(res, 'Learning path'); else toast('Learning path ready');
        S.sel.clear();
        await load({ keepEdits: true });
        location.hash = `#/path?id=${res.path_id}`;
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'sample-load': {
      el.disabled = true;
      try {
        const r = await api('/api/sample', { action: 'load' });
        S.lib = r.library; store.set('ytkb.lib', S.lib);
        await load();
        location.hash = '#/home';
        toast('Sample library ready. Open a video, search, or look at the answers in Ask.');
      } catch (err) { toast(err.message, true); el.disabled = false; }
      break;
    }
    case 'sample-open': S.lib = sampleLib(); store.set('ytkb.lib', S.lib); await load(); location.hash = '#/home'; break;
    case 'sample-leave': S.lib = (S.data.libraries.find(l => !l.sample) || { id: 1 }).id; store.set('ytkb.lib', S.lib); await load(); break;
    case 'sample-remove': {
      if (!confirm('Remove the sample library? Its made-up videos, the sample answers and anything you did with them (statuses, notes, goals) go. Your own library is not touched.')) break;
      try {
        const was = sampleLib();
        await api('/api/sample', { action: 'remove' });
        if (S.lib === was) { S.lib = 1; store.set('ytkb.lib', 1); }
        S.ask.hist = null;
        await load();
        toast('Sample library removed');
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'readiness-refresh': await loadReadiness(); break;
    case 'getstarted-hide': store.set('ytkb.getstarted.hidden', 1); refresh(); break;
    case 'remote-on': case 'remote-off': {
      const host = act === 'remote-on' ? ($('#remote-host')?.value || '').trim() : '';
      if (act === 'remote-on' && !host) { toast("Enter this computer's Tailscale name", true); $('#remote-host')?.focus(); break; }
      try { S.remote = await api('/api/remote', { host }); refresh(); toast(host ? 'Phone access on' : 'Phone access off'); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'remote-copy': {
      const box = $('#remote-link');
      try { await navigator.clipboard.writeText(box.value); toast('Link copied'); }
      catch { box.select(); toast('Select the link and copy it', true); }
      break;
    }
    case 'history-check': {
      const g = S.ingest;
      try { await queued(await api('/api/history/check', { access: g.access, cookies_file: g.cookies }), 'History check'); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'history-mark': case 'history-mark-all': {
      const ids = act === 'history-mark' ? [id] : watchedElsewhere().map(v => v.video_id);
      await update(ids, { status: 'completed' });
      toast(`${plural(ids.length, 'video')} marked watched`);
      break;
    }
    case 'history-no': case 'history-no-all': {
      const ids = act === 'history-no' ? [id] : watchedElsewhere().map(v => v.video_id);
      try { await api('/api/history/dismiss', { ids }); S.data.watched_elsewhere = (S.data.watched_elsewhere || []).filter(x => !ids.includes(x)); refresh(); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'review-show': { const it = S.data.review?.items?.[0]; if (it) { S.reviewShown = it.video_id + ':' + it.key; refresh(); } break; }
    case 'review-answer': {
      const it = S.data.review?.items?.[0];
      if (!it) break;
      try {
        const res = await api('/api/review/answer', { video_id: it.video_id, key: it.key, knew: el.dataset.knew === '1' });
        S.data.review = res.review; S.reviewShown = null; refresh();
        $('#review button')?.focus({ preventScroll: true });
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'goal-new': S.goalForm = { id: null, ids: [] }; refresh(); $('#goal-title')?.focus(); break;
    case 'goal-make': {
      const ids = S.visible.filter(v => S.sel.has(v.video_id)).map(v => v.video_id);
      if (!ids.length) break;
      S.goalForm = { id: null, ids };
      S.sel.clear();
      location.hash = '#/home';
      setTimeout(() => { $('#goal-title')?.focus(); $('.goal-form')?.scrollIntoView({ block: 'center' }); }, 60);
      break;
    }
    case 'goal-edit': {
      const g = (S.data.goals || []).find(x => x.id === +el.dataset.goal);
      if (!g) break;
      S.goalForm = { id: g.id, ids: g.video_ids };
      refresh(); $('#goal-title')?.focus();
      break;
    }
    case 'goal-cancel': S.goalForm = null; refresh(); break;
    case 'goal-save': {
      const f = S.goalForm;
      if (!f) break;
      const body = { title: $('#goal-title').value.trim(), due: $('#goal-due').value || null };
      if (!body.title) { toast('Give the goal a name', true); $('#goal-title').focus(); break; }
      const boxes = $$('input[name="goal-cat"]');
      if (boxes.length || !f.id) body.categories = boxes.filter(b => b.checked).map(b => b.value);   // left out: keep the goal's
      const keep = $('#goal-keep-videos');
      body.video_ids = keep && keep.checked ? f.ids : [];
      try {
        await api(f.id ? '/api/goal/update' : '/api/goal', f.id ? { id: f.id, ...body } : body);
        S.goalForm = null;
        await load();
        toast(f.id ? 'Goal saved' : 'Goal added');
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'goal-reached': case 'goal-reopen': {
      try { await api('/api/goal/update', { id: +el.dataset.goal, reached: act === 'goal-reached' }); await load(); toast(act === 'goal-reached' ? 'Goal marked reached' : 'Goal reopened'); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'goal-delete': {
      const g = (S.data.goals || []).find(x => x.id === +el.dataset.goal);
      if (!g || !confirm(`Delete the goal “${g.title}”? Its videos and categories stay as they are.`)) break;
      try { await api('/api/goal/delete', { id: g.id }); if (S.goalForm?.id === g.id) S.goalForm = null; await load(); toast('Goal deleted'); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'summary-retry': delete S.summaryCache[id]; loadSummary(id); break;
    case 'knowledge-build': buildKnowledge(el.dataset.cat); break;
    case 'knowledge-build-all': buildAllKnowledge(); break;
    case 'knowledge-summarize-five': summarizeKnowledgeFive(el.dataset.cat); break;
    case 'details-fetch': case 'details-one': case 'details-these': {
      try {
        const res = await api('/api/details/fetch', act === 'details-one' ? { ids: [id] } : act === 'details-these' ? { ids: el.dataset.ids.split(',') } : {});
        if (act === 'details-one') delete S.detailCache[id];
        await queued(res, 'Fetching details');
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'lib-go': S.lib = +el.dataset.lib; store.set('ytkb.lib', S.lib); await load(); break;
    case 'lib-create': {
      const name = $('#lib-new')?.value.trim();
      if (!name) { toast('Type a name for the library', true); $('#lib-new')?.focus(); break; }
      try { const r = await api('/api/libraries', { action: 'create', name }); S.lib = r.id; store.set('ytkb.lib', S.lib); await load(); toast(`Created ${name}. Add playlists to it, or move some here.`); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'lib-delete':
      if (!confirm(`Delete the library “${libName(+el.dataset.lib)}”? It has no playlists, so no videos are affected.`)) break;
      try { await api('/api/libraries', { action: 'delete', id: +el.dataset.lib }); if (S.lib === +el.dataset.lib) { S.lib = 1; store.set('ytkb.lib', 1); } await load(); toast('Library deleted'); }
      catch (err) { toast(err.message, true); }
      break;
    case 'job-stop-one':
      try { await api('/api/job/cancel', { id: +el.dataset.task }); await refreshJob(); }
      catch (err) { toast(err.message, true); }
      break;
    case 'job-stop':
      if (S.stopPending || S.data.job.stopping) break;
      S.stopPending = true; updateJob(); renderJobs();
      try {
        const result = await api('/api/job/cancel', el.dataset.task ? { id: Number(el.dataset.task) } : {});
        if (result.ok) toast('Stopping…');
        else { S.stopPending = false; toast('The task has already ended', true); }
        await refreshJob();
      } catch (err) { S.stopPending = false; updateJob(); renderJobs(); toast(err.message, true); }
      break;
    case 'job-run-now': try { await api('/api/job/run-now', { id: +el.dataset.task }); await refreshJob(); toast('It runs as soon as its lane is free'); } catch (err) { toast(err.message, true); } break;
    case 'job-drop': try { await api('/api/job/cancel', { id: +el.dataset.task }); await refreshJob(); toast('Removed from the queue'); } catch (err) { toast(err.message, true); } break;
    case 'jobs-toggle': S.jobsOpen = !S.jobsOpen; renderJobs(); break;
    case 'theme-toggle': S.theme = darkNow() ? 'light' : 'dark'; store.set('ytkb.theme', S.theme); applyTheme(); if (route().startsWith('settings')) refresh(); break;
    case 'log-latest': {
      const box = el.closest('#job') || $('#job');
      const log = $('.log', box);
      if (log) {
        log.scrollTop = log.scrollHeight;
        updateLogJump(box);
      }
      break;
    }
    case 'job-retry': {
      try { await queued(await api('/api/job/retry', { id: +id }), 'Sync'); await load(); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'job-dismiss': {
      try { await api('/api/job/dismiss', { id: +id }); await load(); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'logs-show': {
      try { S.logs = await api('/api/logs?level=warning&lines=200'); renderView(); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'status-undo': statusUndo(); break;
    case 'session-done': {
      const ids = el.dataset.ids.split(',').filter(Boolean);
      if (confirm(`Mark ${plural(ids.length, 'video')} as watched?`)) { await update(ids, { status: 'completed' }); toast('Session marked watched'); }
      break;
    }
    case 'reset-cat':
      try { await api('/api/videos/update', { ids: [id], reset_category: true }); await load(); syncDrawer(); toast('Sorted automatically'); } catch (err) { toast(err.message, true); }
      break;
    case 'ingest': {
      const url = S.ingest.url.trim();
      if (!url) { toast('Paste a playlist or video link first', true); $('#i-url')?.focus(); break; }
      runIngest(url);
      break;
    }
    case 'resync': runResync(el.dataset.id); break;
    case 'pl-archive': {
      const pid = el.dataset.id, name = playlistName(pid);
      try {
        const plan = await api(`/api/playlists/archive?id=${encodeURIComponent(pid)}`);
        if (!plan.ready) { toast('This playlist is not ready to archive', true); await load(); break; }
        const lines = [`${plural(plan.videos, 'video')} keep their title, status, notes, rating and summary.`,
          `${plural(plan.videos, 'video')} lose their transcripts, slide pictures and search index (about ${storageBytes(plan.frees_bytes)}).`,
          plan.shared > 0 && `${plural(plan.shared, 'video')} also in other playlists keep their data.`,
          'They leave Search and Ask. Nothing changes on YouTube.'].filter(Boolean);
        if (!confirm(`Archive “${name}”?\n\n${lines.join('\n')}`)) break;
        await queued(await api('/api/playlists/archive', { id: pid }), `Archiving ${name}`);
        await load();
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'pl-remove': {
      const pid = el.dataset.id, name = playlistName(pid);
      try {
        const plan = await api(`/api/playlists/remove?id=${encodeURIComponent(pid)}`);
        const noted = S.data.videos.filter(v => v.sources.length === 1 && v.sources[0].id === pid && (v.notes || '').trim());
        const lines = [`${plural(plan.removed, 'video')} will be removed with their subtitles, ratings and summaries.`,
          plan.kept_notes && `${plural(plan.kept_notes, 'video')} with your notes ${plan.kept_notes === 1 ? 'keeps its' : 'keep their'} notes (downloaded first as a .zip).`,
          plan.shared && `${plural(plan.shared, 'video')} also in other playlists ${plan.shared === 1 ? 'stays' : 'stay'}.`, 'Nothing changes on YouTube.'].filter(Boolean);
        if (!confirm(`Remove “${name}” from YourTube?\n\n${lines.join('\n')}`)) break;
        if (noted.length) await exportNotes(noted.map(v => v.video_id));
        await queued(await api('/api/playlists/remove', { id: pid }), `Removing ${name}`);
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'sug-accept': case 'sug-dismiss': case 'sug-accept-list': case 'sug-dismiss-list': case 'sug-accept-sure': case 'sug-accept-sel': {
      const accept = act.startsWith('sug-accept');
      const ids = act === 'sug-accept-sel' ? [...S.sel] : act.endsWith('-list') || act === 'sug-accept-sure' ? S.visible.map(v => v.video_id) : [id];
      const body = { ids, ...(act === 'sug-accept-sure' ? { min_confidence: 0.8 } : {}) };
      if (ids.length > 1 && !accept && !confirm(`Dismiss ${plural(ids.length, 'suggestion')}? No videos change.`)) break;
      try {
        const r = await api(`/api/ai/suggestions/${accept ? 'accept' : 'dismiss'}`, body);
        if (act === 'sug-accept-sel') S.sel.clear();
        await load(); syncDrawer();
        toast(accept ? `${plural(r.accepted, 'video')} moved` : `${plural(r.dismissed, 'suggestion')} dismissed`);
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'ai-discover': try { await saveTax(collectTax()); } catch (err) { toast(err.message, true); break; } startAi('/api/ai/discover'); break;
    case 'ai-suggest': try { await saveTax(collectTax()); } catch (err) { toast(err.message, true); break; } startAi('/api/ai/suggest', { scope: 'unsorted' }); break;
    case 'split-topics': {
      const name = el.dataset.name;
      try {
        await saveTax(collectTax());
        const preview = await api('/api/categories/separate', { names: [name], preview: true });
        const topics = preview.topics || [];
        if (!topics.length) { toast('No topics found in that category name', true); break; }
        const videoCount = videos().filter(video => video.category === name).length;
        const names = topics.map(topic => topic.name);
        const topicList = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
        const existingNames = topics.filter(topic => topic.exists).map(topic => topic.name);
        const existingNote = existingNames.length ? ` (${existingNames.join(' and ')} ${existingNames.length === 1 ? 'already exists' : 'already exist'})` : '';
        if (!confirm(`Split “${name}” into ${topicList}${existingNote}? Its ${plural(videoCount, 'video')} get AI suggestions to review.`)) break;
        const result = await api('/api/categories/separate', { names: [name] });
        await load();
        if (result.queued) {
          await refreshJob();
          toast(`Split into ${plural(result.topics.length, 'topic')}. Sorting suggestions are running.`);
        } else toast(`Split into ${plural(result.topics.length, 'topic')}. Set up AI to sort the videos.`);
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'prop-apply': {
      const body = collectProposal();
      if (!body.categories.length) { toast('Tick at least one category', true); break; }
      if (body.remove.length && !confirm(`Remove ${plural(body.remove.length, 'category')}? Their videos go back to automatic sorting. No videos are deleted.`)) break;
      try { const r = await api('/api/ai/proposal/apply', body); await load(); toast(`Saved ${plural(r.categories, 'category')}. ${plural(r.changed, 'video')} re-sorted.`); } catch (err) { toast(err.message, true); }
      break;
    }
    case 'prop-dismiss':
      if (!confirm('Discard the proposed categories?')) break;
      try { await api('/api/ai/proposal/dismiss', {}); await load(); } catch (err) { toast(err.message, true); }
      break;
    case 'local-check': S.local = null; refresh(); loadLocal(); break;
    case 'copy-code': {
      const text = el.parentElement.querySelector('pre').textContent;
      try { await navigator.clipboard.writeText(text); toast('Copied'); } catch (err) { toast('Copy failed: select the text instead', true); }
      break;
    }
    case 'local-pull': {
      const model = el.dataset.model || $('#local-model')?.value.trim();
      if (!model) { toast('Type a model name first', true); break; }
      try { await queued(await api('/api/local/pull', { model }), `Download of ${model}`); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'embed-use':
      if (!confirm(`Use ${el.dataset.model} for meaning-based search? The whole library is indexed again with it (the small model does about 12 pieces a second).`)) break;
      try {
        await saveAi({ embed_model: el.dataset.model });
        const have = S.local?.embed?.choices.find(c => c.model === el.dataset.model)?.installed;
        if (have) await queued(await api('/api/embed', {}), 'Indexing');
        S.local = null; loadLocal();
        toast(have ? `Indexing with ${el.dataset.model}…` : `Now download ${el.dataset.model}; it is indexed right after`);
      }
      catch (err) { toast(err.message, true); }
      break;
    case 'embed-run': case 'embed-rebuild':
      if (act === 'embed-rebuild' && !confirm('Rebuild the meaning index from scratch? Questions use keywords only until it finishes.')) break;
      try {
        if (selectedMediaProvider(S.data.ai, 'embed') !== 'local' && !await confirmEstimate('/api/embed/estimate', 'Update the meaning index with the selected cloud provider')) break;
        await queued(await api('/api/embed', { rebuild: act === 'embed-rebuild' }), act === 'embed-rebuild' ? 'Rebuild' : 'Index update');
      }
      catch (err) { toast(err.message, true); }
      break;
    case 'local-use':
      try { S.data.ai = (await api('/api/local/use', { model: el.dataset.model })).ai; refresh(); toast(`Using ${el.dataset.model}`); }
      catch (err) { toast(err.message, true); }
      break;
    case 'ai-edit': S.ai.provider = S.ai.provider === el.dataset.p ? null : el.dataset.p; S.ai.key = ''; refresh(); break;
    case 'ai-save': try { await saveAi(aiEditorBody(el.dataset.p)); refresh(); renderBar(); toast('Saved'); } catch (err) { toast(err.message, true); } break;
    case 'ai-save-prefs': {
      const interestsEl = $('#ai-interests');
      if (interestsEl) {
        const val = interestsEl.value;
        const trimmed = val.trim();
        const errEl = $('#ai-interests-err');
        let errMsg = '';
        if (val.length > 2000) {
          errMsg = 'Interests must be 2,000 characters or fewer';
        } else if (trimmed && trimmed.split(/\s+/).filter(Boolean).length < 3) {
          errMsg = 'Describe your interests in at least 3 words, or leave blank';
        }
        if (errMsg) {
          if (errEl) { errEl.textContent = errMsg; errEl.style.display = 'block'; }
          toast(errMsg, true);
          break;
        }
        if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }
      }
      try {
        await saveAi(aiPrefsBody());
        S.about.current = undefined;
        refresh();
        toast('Saved');
      } catch (err) {
        const errEl = $('#ai-interests-err');
        if (errEl && err.message.toLowerCase().includes('interests')) {
          errEl.textContent = err.message;
          errEl.style.display = 'block';
        }
        toast(err.message, true);
      }
      break;
    }
    case 'formula-save': {
      const values = Object.fromEntries($$('[data-formula]').map(input => [input.dataset.formula, +input.value]));
      values.depth /= 100; values.value /= 100; values.freshness /= 100;
      try { await saveAi({ rating_formula: values }); refresh(); toast('Score formula saved'); }
      catch (err) { toast(err.message, true); }
      break;
    }
    case 'formula-reset':
      try { await saveAi({ rating_formula: {} }); refresh(); toast('Default formula restored'); }
      catch (err) { toast(err.message, true); }
      break;
    case 'ai-save-routes': {
      try {
        const body = aiRoutesBody(), embed = body.tasks.embed, previous = selectedMediaProvider(S.data.ai, 'embed');
        if (embed && embed !== previous && embed !== 'local' && !await confirmEstimate('/api/embed/estimate?provider=' + encodeURIComponent(embed), 'Build the meaning index with ' + (S.data.ai.providers[embed]?.label || embed))) {
          body.tasks.embed = previous;   // keep the index where it is; save the rest
        }
        await saveAi(body);
        if (body.tasks.embed && body.tasks.embed !== previous) {   // a new index provider builds its index (the old one is kept)
          const r = await api('/api/embed/switch', { provider: body.tasks.embed });
          S.data.ai = r.ai; refresh();
          if (r.job) await queued({ after: [], ...r.job }, 'Meaning index build'); else toast('Saved. An index update is already running');
        } else { refresh(); toast('Saved'); }
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'ai-clear-key': try { await saveAi({ edit: el.dataset.p, config: { api_key: '__clear__' } }); refresh(); toast('Key removed'); } catch (err) { toast(err.message, true); } break;
    case 'ai-test': {
      const k = el.dataset.p, st = () => $('#ai-status');
      try {
        await saveAi(aiEditorBody(k)); refresh();
        st().innerHTML = '<span class="spin"></span>Testing…';
        await api('/api/ai/test', { provider: k });
        st().innerHTML = '✓ The model answered';
      } catch (err) { if (st()) st().innerHTML = `<span class="warn-text">${esc(err.message)}</span>`; }
      break;
    }
    case 'ai-models': {
      const k = el.dataset.p;
      try {
        await saveAi(aiEditorBody(k));
        const r = await api('/api/ai/models', { provider: k });
        S.ai.models[k] = r.models; refresh();
        toast(r.models.length ? `${plural(r.models.length, 'model')} found. Pick one in the Model box.` : 'The server lists no models', !r.models.length);
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'add-cat': {
      if (S.addingCat) {
        const input = $('#new-cat-name');
        input?.focus();
        input?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        break;
      }
      if (S.data?.taxonomy) Object.assign(S.data.taxonomy, collectTax());
      S.addingCat = true;
      refresh();
      const input = $('#new-cat-name');
      input?.focus();
      input?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      break;
    }
    case 'save-add-cat':
      await saveNewCategory();
      break;
    case 'cancel-add-cat':
      S.addingCat = false;
      refresh();
      $('[data-act="add-cat"]')?.focus();
      break;
    case 'adopt-cat': { const t = collectTax(); t[el.dataset.name] = []; try { await saveTax(t); refresh(); } catch (err) { toast(err.message, true); } break; }
    case 'reclassify':
      try { await saveTax(collectTax()); const r = await api('/api/reclassify', {}); await load(); toast(`Saved. ${plural(r.changed, 'video')} moved.`); } catch (err) { toast(err.message, true); }
      break;
    case 'del-cat': {
      const n = el.dataset.name;
      if (!confirm(`Delete "${n}"? Its videos go back to automatic sorting. No videos are deleted.`)) break;
      try { if ($$('.kw').length) await saveTax(collectTax()); await api('/api/categories/delete', { name: n }); await load(); toast('Category deleted'); } catch (err) { toast(err.message, true); }
      break;
    }
  }
});
document.addEventListener('change', async e => {
  if (e.target.matches?.('[data-ai-route], [data-media-task]')) refreshHelpers();
  const el = e.target, ch = el.dataset.change;
  if (ch === 'lib') {
    S.lib = +el.value; store.set('ytkb.lib', S.lib);
    S.about.current = undefined;   // unsaved interests belong to the library that was shown
    S.addingCat = false;
    Object.assign(S.view, { cat: '', src: '' }); S.sel.clear(); S.ask.video = null; S.search.res = null;
    S.knowledge.list = null; S.knowledge.pages = {};
    await load(); if (route() === 'search' && S.search.q) runSearch();
    toast(S.lib ? `Library: ${libName(S.lib)}` : 'All libraries'); return;
  }
  if (ch === 'course-pace') {
    const p = coursePace(el.value, S.courses[el.dataset.id]);
    await setCourse(el.dataset.id, p.per_week, p.daily_minutes); return;
  }
  if (ch === 'path-pace') {
    const p = coursePace(el.value, S.paths[el.dataset.id]), path = S.paths[el.dataset.id];
    try {
      const r = await api('/api/path/update', { id: +el.dataset.id, per_week: p.per_week, daily_minutes: p.daily_minutes });
      if (path?.video_ids) Object.assign(path, { per_week: r.path.per_week, daily_minutes: r.path.daily_minutes });
      refresh();
    } catch (err) { toast(err.message, true); }
    return;
  }
  if (ch === 'course-progress') {
    try { const r = await api('/api/course/progress', { id: el.dataset.id, key: el.dataset.key, done: el.checked }); S.courses[el.dataset.id].progress = r.progress; }
    catch (err) { el.checked = !el.checked; toast(err.message, true); return; }
    const row = (S.data.courses || []).find(x => x.video_id === el.dataset.id);   // part counts on Home and the drawer
    if (row) row.done = Object.keys(S.courses[el.dataset.id].progress).filter(k => k[0] === 'p').length;
    for (const pr of S.data.paths || []) {                 // a path spans several videos, so its count changes too
      if (!(pr.video_ids || []).includes(el.dataset.id)) continue;
      const loaded = pr.video_ids.filter(v => S.courses[v]?.progress);
      if (loaded.length) pr.done = loaded.reduce((n, v) => n + Object.keys(S.courses[v].progress).filter(k => k[0] === 'p').length, 0);
    }
    if (/^[pa]/.test(el.dataset.key) || route() === 'path') refresh();   // part and task ticks change counts
    return;
  }
  if (ch === 'placement-answer') {
    const pl = S.placement[el.dataset.id];
    if (pl) pl.answers[el.dataset.part] = +el.value;
    return;
  }
  if (ch === 'theme') { S.theme = el.value; store.set('ytkb.theme', S.theme); applyTheme(); toast('Theme saved'); return; }
  if (ch === 'channel-auto') {
    try { await api('/api/channels/update', { id: el.dataset.id, auto: el.value }); toast('Saved'); } catch (err) { toast(err.message, true); }
    return;
  }
  if (ch === 'knowledge-scope') { location.hash = `#/knowledge${el.value ? `?channel=${encodeURIComponent(el.value)}` : ''}`; return; }
  if (ch === 'daily-cap') {
    const daily_cap = el.value === '' ? null : +el.value;
    try {
      S.data.ai = await saveAi({ daily_cap });
      toast(S.data.ai.daily_cap == null ? 'No daily budget' : `Daily budget: $${S.data.ai.daily_cap}`);
    } catch (err) { toast(err.message, true); }
    return;
  }
  if (ch === 'channel-hours') {
    try { await api('/api/channels/update', { hours: +el.value }); S.channels = undefined; await refreshJob(); refresh(); toast(`Followed channels are checked every ${el.value} h`); }
    catch (err) { toast(err.message, true); }
    return;
  }
  if (ch === 'night') {
    const night = { on: $('#night-on').checked, minutes: Math.round(+$('#night-min').value), start: $('#night-at').value, end: $('#night-end').value };
    try { S.data.ai = await saveAi({ night }); toast(night.on ? `Videos over ${night.minutes} min are rated and summarised from ${night.start} to ${night.end}` : 'Night queue off: long videos run right away'); }
    catch (err) { toast(err.message, true); refresh(); }
    return;
  }
  if (ch === 'auto-index') {
    try { S.data.ai = await saveAi({ auto_index: el.checked }); toast(el.checked ? 'The index now updates after each task' : 'The index now updates when you click Update index'); }
    catch (err) { el.checked = !el.checked; toast(err.message, true); }
    return;
  }
  if (ch === 'show-descriptions') {
    try { S.data.ai = await saveAi({ show_descriptions: el.checked }); renderView(); if (S.drawer) renderDrawer(); toast('Saved'); }
    catch (err) { el.checked = !el.checked; toast(err.message, true); }
    return;
  }
  if (ch === 'speed') {
    S.speed = +el.value; store.set('ytkb.speed', S.speed);
    renderBar(); refresh(); if (S.drawer) renderDrawer();
    return;
  }
  switch (ch) {
    case 'v-sort': S.view.sort = el.value; renderList(); break;
    case 'v-cat': setView({ cat: el.value }); break;
    case 'v-src': setView({ src: el.value }); break;
    case 'bulk-cat': {
      let c = el.value;
      if (!c) break;
      if (c === '__new') c = askName();
      if (!c) { el.value = ''; break; }
      const ids = [...S.sel]; S.sel.clear();
      await update(ids, { category: c }); toast(`${plural(ids.length, 'video')} moved to ${c}`);
      break;
    }
    case 'd-cat': {
      let c = el.value;
      if (c === '__new') c = askName();
      if (!c) { el.value = byId(el.dataset.id)?.category; break; }
      update([el.dataset.id], { category: c });
      break;
    }
    case 'p-mins': S.plan.mins = Math.max(5, +el.value || 60); store.set('ytkb.plan.mins', S.plan.mins); refresh(); break;
    case 'p-days': S.plan.days = Math.min(7, Math.max(1, +el.value || 5)); store.set('ytkb.plan.days', S.plan.days); refresh(); break;
    case 's-mins': S.session.mins = Math.max(5, +el.value || 45); refresh(); break;
    case 's-cat': S.session.cat = el.value; refresh(); break;
    case 's-order': S.session.order = el.value; refresh(); break;
    case 's-meaning': S.search.meaning = el.checked; store.set('ytkb.meaning', el.checked ? '1' : '0'); refresh(); runSearch(); break;
    case 'ask-cat': S.ask.cat = el.value; break;
    case 'ask-src': S.ask.src = el.value; break;
    case 'ask-done': S.ask.done = el.checked; break;
    case 'i-access': S.ingest.access = el.value; store.set('ytkb.access', el.value); refresh(); break;
    case 'i-lib': S.ingest.lib = +el.value; break;
    case 'pl-lib':
      try { await api('/api/playlists/library', { id: el.dataset.id, library: +el.value }); await load(); toast(`Moved to ${libName(+el.value)}`); }
      catch (err) { toast(err.message, true); await load(); }
      break;
    case 'lib-rename':
      try { S.data.libraries = (await api('/api/libraries', { action: 'rename', id: +el.dataset.lib, name: el.value })).libraries; renderBar(); toast('Renamed'); }
      catch (err) { toast(err.message, true); await load(); }
      break;
    case 'has-visuals': {
      const v = byId(el.dataset.id);
      try { await api('/api/videos/visuals', { ids: [el.dataset.id], value: el.checked }); if (v) v.has_visuals = el.checked ? 1 : 0; S.visPlan = null; renderDrawer(); }
      catch (err) { el.checked = !el.checked; toast(err.message, true); }
      break;
    }
    case 'visual-cat':
      try { S.data.visual_categories = (await api('/api/visuals/settings', { category: el.dataset.name, on: el.checked })).visual_categories; S.visPlan = null; }
      catch (err) { el.checked = !el.checked; toast(err.message, true); }
      break;
    case 'vision-model': case 'visual-height':
      try { await saveAi(ch === 'vision-model' ? { vision_model: el.value } : { visual_height: +el.value }); S.visPlan = null; toast('Saved'); }
      catch (err) { toast(err.message, true); }
      break;
    case 'asr-model':
      try { await saveAi({ asr_model: el.value }); S.asrPlan = null; toast('Speech-to-text model saved'); } catch (err) { toast(err.message, true); }
      break;
    case 'developer':
      try { await saveAi({ developer: el.checked }); S.storage = null; toast(el.checked ? 'Developer mode on: see Settings → Storage' : 'Developer mode off'); }
      catch (err) { el.checked = !el.checked; toast(err.message, true); }
      break;
    case 'local-only':
      try { await saveAi({ local_only: el.checked }); refresh(); toast(el.checked ? 'Local only: cloud AIs are blocked' : 'Cloud AIs allowed again'); }
      catch (err) { el.checked = !el.checked; toast(err.message, true); }
      break;
    case 'transcripts': case 'details-after-sync': case 'use-descriptions':
      try {
        const r = await api('/api/details/settings', ch === 'transcripts' ? { category: el.dataset.name, on: el.checked }
          : ch === 'use-descriptions' ? { use_descriptions: el.checked } : { after_sync: el.checked });
        S.data.transcripts = r.transcripts; S.data.details_after_sync = r.details_after_sync; S.data.use_descriptions = r.use_descriptions;
      } catch (err) { el.checked = !el.checked; toast(err.message, true); }
      break;
    case 'preset':
      try { const r = await api('/api/presets', { name: el.dataset.name, preset: el.checked }); S.data.ai.presets = r.presets; }
      catch (err) { el.checked = !el.checked; toast(err.message, true); }
      break;
    case 'rename': {
      const old = el.dataset.old, n = el.value.trim();
      if (!n || n === old) { el.value = old; break; }
      try { await saveTax(collectTax()); await api('/api/categories/rename', { old, new: n }); if (S.view.cat === old) S.view.cat = n; await load(); toast('Renamed'); }
      catch (err) { el.value = old; toast(err.message, true); }
      break;
    }
  }
});
let qT, sT, aT;
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'ai-look') {
    S.about.look = el.value;
    const draft = $('[data-act="interests-draft"]'); if (draft) draft.disabled = !el.value.trim() || S.about.recording || S.about.drafting;
    return;
  }
  if (el.id === 'ai-interests') { S.about.current = el.value; }
  if (el.dataset.formula) {
    const f = ratingFormula(Object.fromEntries($$('[data-formula]').map(input => [input.dataset.formula, +input.value / (['depth','value','freshness'].includes(input.dataset.formula) ? 100 : 1)])));
    const example = $('#formula-example'); if (example) example.textContent = `Example: ${formulaExample(f)}`;
    return;
  }
  if (el.id === 'ai-interests') {
    const cnt = $('#ai-interests-count');
    if (cnt) {
      cnt.textContent = `${el.value.length} / 2000`;
      cnt.classList.toggle('warn-text', el.value.length > 2000);
    }
    const errEl = $('#ai-interests-err');
    if (errEl && errEl.style.display !== 'none') {
      errEl.textContent = '';
      errEl.style.display = 'none';
    }
    return;
  }
  if (el.id === 'new-cat-name') {
    const errEl = $('#new-cat-err');
    if (errEl && errEl.style.display !== 'none') {
      errEl.textContent = '';
      errEl.style.display = 'none';
    }
    return;
  }
  if (el.id === 'sq') {
    S.search.q = el.value; S.search.limit = 50; clearTimeout(sT);
    sT = setTimeout(() => { history.replaceState(null, '', `#/search?q=${encodeURIComponent(S.search.q)}`); runSearch(); }, 250);
    return;
  }
  if (el.id === 'aq') { S.ask.q = el.value; return; }
  if (el.id === 'ahq') { S.ask.hq = el.value; clearTimeout(aT); aT = setTimeout(loadAskHistory, 200); return; }
  if (el.id === 'q') { S.view.q = el.value; clearTimeout(qT); qT = setTimeout(() => { S.limit = 150; renderList(); }, 120); }
  else if (el.dataset.input === 'i-url') S.ingest.url = el.value;
  else if (el.dataset.input === 'i-cookies') { S.ingest.cookies = el.value; store.set('ytkb.cookies', el.value); }
  else if (el.dataset.input === 'ai-key') S.ai.key = el.value;
});
document.addEventListener('focusout', e => { if (e.target.id === 'd-notes') saveNotes(); if (e.target.classList?.contains('course-note')) saveCourseNote(e.target); });
// A course part's note: saved when the box loses focus, or before a task's reload rebuilds the page
async function saveCourseNote(ta) {
  const c = S.courses[ta.dataset.id], part = +ta.dataset.part;
  if (!c?.parts || (c.notes || {})[String(part)] === ta.value || (!ta.value.trim() && !(c.notes || {})[String(part)])) return;
  try {
    c.notes = (await api('/api/course/notes', { id: ta.dataset.id, part, text: ta.value })).notes; toast('Note saved');
    if (route() === 'course' && !document.activeElement?.classList.contains('course-note')) refresh();   // the Notes tab dot
  }
  catch (err) { toast(err.message, true); }
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.about.recording) { e.preventDefault(); stopAboutRecording(); return; }
  const typing = e.target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName);
  if (S.shortcutsOpen) {
    if (e.key === 'Escape') { e.preventDefault(); S.shortcutsOpen = false; renderShortcutHelp(); (S.shortcutReturnFocus || $('#help-btn'))?.focus(); return; }
    if (e.key === 'Tab') {
      const nodes = [...$('#shortcut-root').querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')];
      if (nodes.length) { const first = nodes[0], last = nodes[nodes.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } }
    }
    return;
  }
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'g') { S.goAt = Date.now(); return; }
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && S.goAt && Date.now() - S.goAt < 1500 && e.key === '?') { S.goAt = 0; e.preventDefault(); location.hash = '#/help'; return; }
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && S.goAt && Date.now() - S.goAt < 1500) {
    const routes = { h: '#/home', o: '#/courses', l: '#/', k: '#/knowledge', y: '#/sources', c: '#/categories', s: '#/settings' };
    const dest = routes[e.key.toLowerCase()]; S.goAt = 0;
    if (dest) { e.preventDefault(); location.hash = dest; return; }
  }
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') { e.preventDefault(); S.shortcutsOpen = true; S.shortcutReturnFocus = document.activeElement; renderShortcutHelp(); return; }
  if (e.key === 'Escape' && S.ask.open && route() !== 'ask') { S.ask.open = false; renderAskPop(); (S.ask.returnFocus || $('#ask-fab'))?.focus(); return; }
  if (e.key === 'Escape' && S.addingCat && route() === 'categories') {
    e.preventDefault(); S.addingCat = false; refresh(); $('[data-act="add-cat"]')?.focus(); return;
  }
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a' && route() !== 'ask') {
    e.preventDefault(); S.ask.returnFocus = $('#ask-fab'); S.ask.open = true; renderAskPop(); $('#aq')?.focus({ preventScroll: true }); return;
  }
  if (e.key === 'Escape' && S.drawer) { closeDrawer(); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  if (e.key === '/') { e.preventDefault(); if (route() !== 'search') location.hash = '#/search'; setTimeout(() => $('#sq')?.focus(), 50); }
  if (S.drawer && (e.key.toLowerCase() === 'j' || e.key.toLowerCase() === 'k')) $(`[data-act="step"][data-dir="${e.key.toLowerCase() === 'j' ? 1 : -1}"]`)?.click();

});
document.addEventListener('click', e => {
  if (!S.shortcutsOpen) return;
  if (e.target.closest('[data-act="shortcut-close"]') || (e.target.classList.contains('shortcut-scrim') && !e.target.closest('.shortcut-dialog'))) {
    S.shortcutsOpen = false; renderShortcutHelp(); (S.shortcutReturnFocus || $('#help-btn'))?.focus();
  }
});
// href would change the hash route, so only move focus
document.querySelector('.skip-link').addEventListener('click', e => { e.preventDefault(); $('#view')?.focus(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'aq' && !e.isComposing) { e.preventDefault(); runAsk(); }
  if (e.key === 'Enter' && e.target.id === 'new-cat-name' && !e.isComposing) { e.preventDefault(); saveNewCategory(); }
});
addEventListener('hashchange', () => { if (!location.hash || location.hash === '#') { location.replace('#/home'); return; } if (S.about.recording) stopAboutRecording(); if (S.drawer && route() === 'video') closeDrawer();   /* the full page has no panel (Back/Forward can land here with it open) */ if (S.data) { S.sel.clear(); S.addingCat = false; S.storage = null; S.knowledge.list = null; renderBar(); renderView(); renderAskPop(); scrollTo(0, 0); load({ keepEdits: true }); } });   // show at once, then the latest state

applyTheme();
load();
