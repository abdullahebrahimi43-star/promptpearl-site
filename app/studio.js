/* PromptPearl Studio — the web version of PromptPearl AI.
 * A classic website (top menu, sidebar, big workspaces) on top of the same backend and account as the phone app.
 * No build step: plain JavaScript, Supabase sign-in from the CDN, settings in config.js.
 */
(function () {
  'use strict';

  var C = window.PP_CONFIG;
  var sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' }
  });
  var APP_URL = C.site + '/app/';

  // ---------------------------------------------------------------- state
  var S = {
    session: null,
    me: null,          // { profile, wallet, subscription }
    cat: null,         // catalog
    costs: {},
    recent: [],
    templates: [],
    recovering: false,
    loadError: null
  };
  // Each tool keeps its form and results while you move around the site.
  var F = {
    image: { prompt: '', style: null, aspect: '1:1', quality: 'standard', refs: [], rights: false, items: [], cur: null },
    video: { prompt: '', style: null, aspect: '16:9', duration: 5, audio: false, start: null, rights: false, items: [], cur: null },
    photo: { photo: null, op: 'remove_bg', text: '', option: null, items: [], cur: null },
    social: { topic: '', platform: 'youtube_shorts', tone: 'fun', language: 'en', length: 30, pack: null, history: null, busy: false }
  };
  var polls = {};

  // ---------------------------------------------------------------- helpers
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return Number(n || 0).toLocaleString('en-US'); }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  function when(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ', ' +
      d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  function toast(msg, bad) {
    var t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(function () { t.remove(); }, bad ? 6000 : 3500);
  }
  function err(e) { toast((e && e.message) || 'Something went wrong. Please try again.', true); }
  function firstName() {
    var n = (S.me && S.me.profile.full_name || '').trim();
    return n ? n.split(' ')[0] : 'Creator';
  }
  function credits() { return S.me ? Number(S.me.wallet.credits || 0) : 0; }
  function planName() { return S.me ? (S.me.subscription.plan_name || 'free') : 'free'; }
  function costOf(key, fallback) { return S.costs[key] != null ? S.costs[key] : fallback; }

  var I = {
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L5 21"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="m22 8-6 4 6 4z"/></svg>',
    cartoon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/></svg>',
    photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 4-1.5 3L10 8.5l3.5 1.5L15 13l1.5-3L20 8.5 16.5 7z"/><path d="M3 21 12 12"/><path d="M5 3v4M3 5h4M19 15v4M17 17h4"/></svg>',
    social: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 15-6v14L3 13z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>',
    assist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 22h4"/><path d="M15.1 14c.2-1 .7-1.7 1.4-2.5A6 6 0 1 0 7.5 11.5c.7.8 1.2 1.5 1.4 2.5"/></svg>',
    gem: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M12 21 8 9l4-6 4 6z"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/></svg>',
    heartf: '<svg viewBox="0 0 24 24" fill="#f472b6" stroke="#f472b6" stroke-width="2"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22V4M4 4h13l-2 4 2 4H4"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 17v4M17 19h4"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M7 4v16l13-8z"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>'
  };

  var TOOLS = [
    { key: 'image', title: 'AI Image Generator', text: 'Turn words into pictures in 3D cartoon, anime, realistic and more styles.', pic: 'img/cat_space.jpg' },
    { key: 'video', title: 'AI Video Generator', text: '5- and 10-second videos from a prompt or from your own photo.', pic: 'img/fox_space_video.jpg' },
    { key: 'cartoon', title: 'AI Cartoon Studio', text: 'Characters, stories, voices and music in one cartoon episode.', pic: 'img/bus_wave.jpg' },
    { key: 'photo', title: 'AI Photo Editor', text: 'Remove backgrounds, restore old photos, change lighting or style.', pic: 'img/panda_bamboo.jpg' },
    { key: 'social', title: 'Social Media Studio', text: 'Titles, hook, script, caption and hashtags, ready to post.', pic: 'img/kite.jpg' },
    { key: 'assist', title: 'Prompt Assistant', text: 'Write a rough idea and get a detailed, professional prompt.', pic: 'img/fox_astronaut.jpg' }
  ];
  function toolHref(k) { return k === 'assist' ? '#/image?assist=1' : '#/' + k; }

  // ---------------------------------------------------------------- API
  function ApiError(status, message) { this.status = status; this.message = message; }
  ApiError.prototype = Object.create(Error.prototype);

  async function token() {
    var r = await sb.auth.getSession();
    return r.data.session ? r.data.session.access_token : null;
  }

  async function api(path, opt) {
    opt = opt || {};
    var url = new URL(C.api + path);
    if (opt.query) Object.keys(opt.query).forEach(function (k) { if (opt.query[k] != null) url.searchParams.set(k, opt.query[k]); });
    async function go() {
      var h = { 'Content-Type': 'application/json' };
      var t = await token();
      if (t) h.Authorization = 'Bearer ' + t;
      if (opt.idem) h['Idempotency-Key'] = opt.idem;
      var ctl = new AbortController();
      var timer = setTimeout(function () { ctl.abort(); }, opt.timeout || 90000);
      try {
        return await fetch(url.toString(), { method: opt.method || 'GET', headers: h, signal: ctl.signal,
          body: opt.body ? JSON.stringify(opt.body) : undefined });
      } catch (e) {
        throw new ApiError(0, 'Network problem — check your connection and try again.');
      } finally { clearTimeout(timer); }
    }
    var r = await go();
    if (r.status === 401) {
      var ref = await sb.auth.refreshSession();
      if (ref.error) { await sb.auth.signOut(); throw new ApiError(401, 'Please sign in again.'); }
      r = await go();
      if (r.status === 401) { await sb.auth.signOut(); throw new ApiError(401, 'Please sign in again.'); }
    }
    var text = await r.text(), data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (r.status === 503 && data && typeof data.detail === 'string') throw new ApiError(503, data.detail);
    if (r.status >= 500) throw new ApiError(r.status, 'Our server had a problem. Please try again in a moment.');
    if (r.status >= 400) {
      var d = data && data.detail;
      throw new ApiError(r.status, typeof d === 'string' ? d : (Array.isArray(d) ? 'Please check your input.' : 'Something went wrong (' + r.status + ').'));
    }
    return data;
  }

  async function loadAccount() {
    var res = await Promise.all([api('/v1/me'), api('/v1/catalog'), api('/v1/generations', { query: { limit: 12 } })]);
    S.me = res[0];
    S.cat = res[1];
    S.costs = {};
    (S.cat.costs || []).forEach(function (c) { S.costs[c.cost_key] = Number(c.credits); });
    S.recent = res[2].items || [];
    if (!F.image.style && S.cat.styles && S.cat.styles.length) F.image.style = S.cat.styles[0].key;
    if (!F.video.style && S.cat.video && S.cat.video.styles.length) F.video.style = S.cat.video.styles[0].key;
    loadTemplates();
  }
  async function refreshWallet() {
    try {
      S.me = await api('/v1/me');
      $$('[data-credits]').forEach(function (el) { el.textContent = fmt(credits()); });
    } catch (e) { /* the number updates next time */ }
  }
  async function loadTemplates() {
    try {
      var r = await api('/v1/templates');
      S.templates = r.items || [];
      if (route().name === '') { var el = $('#tpl-grid'); if (el) el.innerHTML = templatesHtml(); bindTemplates(); }
    } catch (e) { /* optional */ }
  }

  // Watches a creation until it is finished, then updates every place that shows it.
  function poll(gen, onDone) {
    if (polls[gen.generation_id]) return;
    var started = Date.now();
    polls[gen.generation_id] = true;
    (async function tick() {
      try {
        var g = await api('/v1/generations/' + gen.generation_id);
        Object.assign(gen, g);
        updateGeneration(gen);
        if (g.status === 'completed' || g.status === 'failed') {
          delete polls[gen.generation_id];
          refreshWallet();
          if (onDone) onDone(gen);
          return;
        }
      } catch (e) { /* keep trying */ }
      if (Date.now() - started > 20 * 60 * 1000) { delete polls[gen.generation_id]; return; }
      setTimeout(tick, gen.generation_type === 'video' ? 4000 : 2500);
    })();
  }
  function updateGeneration(g) {
    ['image', 'video', 'photo'].forEach(function (k) {
      F[k].items.forEach(function (it, i) { if (it.generation_id === g.generation_id) F[k].items[i] = g; });
      if (F[k].cur && F[k].cur.generation_id === g.generation_id) F[k].cur = g;
    });
    S.recent.forEach(function (it, i) { if (it.generation_id === g.generation_id) S.recent[i] = g; });
    var name = route().name;
    if (name === 'image' || name === 'video' || name === 'photo') drawStage(name);
    if (name === 'creations') { var t = $('[data-gid="' + g.generation_id + '"]'); if (t) t.outerHTML = tileHtml(g); bindTiles(); }
  }

  // ---------------------------------------------------------------- files
  function loadImg(src) {
    return new Promise(function (ok, bad) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = bad; i.src = src; });
  }
  function blobToB64(blob) {
    return new Promise(function (ok, bad) {
      var r = new FileReader();
      r.onload = function () { ok(String(r.result).split(',')[1]); };
      r.onerror = bad;
      r.readAsDataURL(blob);
    });
  }
  // Reads a picture the user chose and makes it small enough for the server (max 2048 px, under 7 MB).
  async function readImage(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Please choose a PNG, JPEG or WebP picture.');
    var preview = URL.createObjectURL(file);
    var img = await loadImg(preview);
    var blob = file, mime = file.type, max = 2048;
    if (file.size > 7 * 1024 * 1024 || Math.max(img.width, img.height) > max) {
      var k = Math.min(1, max / Math.max(img.width, img.height));
      var c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      blob = await new Promise(function (ok) { c.toBlob(ok, mime, 0.9); });
      if (blob.size > 7.5 * 1024 * 1024) { mime = 'image/jpeg'; blob = await new Promise(function (ok) { c.toBlob(ok, mime, 0.85); }); }
    }
    return { data: await blobToB64(blob), mime: mime, preview: preview };
  }
  async function imageFromUrl(url) {
    var r = await fetch(url);
    var b = await r.blob();
    var type = /png|jpeg|webp/.test(b.type) ? b.type : 'image/png';
    return readImage(new File([b], 'picture', { type: type }));
  }
  async function download(url, id) {
    try {
      var r = await fetch(url);
      var b = await r.blob();
      var ext = b.type.indexOf('mp4') >= 0 ? 'mp4' : b.type.indexOf('png') >= 0 ? 'png' : b.type.indexOf('webp') >= 0 ? 'webp' : 'jpg';
      var a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = 'promptpearl-' + String(id || 'creation').slice(0, 8) + '.' + ext;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    } catch (e) { window.open(url, '_blank', 'noopener'); }
  }
  function copy(text) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(
      function () { toast('Copied'); }, function () { toast('Could not copy — select the text and copy it yourself.', true); });
  }
  function dropzone(el, onFiles) {
    var input = el.querySelector('input[type=file]');
    el.addEventListener('click', function (e) { if (e.target !== input) input.click(); });
    input.addEventListener('change', function () { if (input.files.length) onFiles(Array.prototype.slice.call(input.files)); input.value = ''; });
    el.addEventListener('dragover', function (e) { e.preventDefault(); el.classList.add('over'); });
    el.addEventListener('dragleave', function () { el.classList.remove('over'); });
    el.addEventListener('drop', function (e) {
      e.preventDefault(); el.classList.remove('over');
      if (e.dataTransfer.files.length) onFiles(Array.prototype.slice.call(e.dataTransfer.files));
    });
  }

  // ---------------------------------------------------------------- modal
  function modal(title, body, buttons) {
    var o = document.createElement('div');
    o.className = 'overlay';
    o.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><div class="mh"><h2>' + esc(title) +
      '</h2><button class="x" aria-label="Close">×</button></div><div class="mb">' + body + '</div>' +
      (buttons ? '<div class="mf">' + buttons + '</div>' : '') + '</div>';
    function close() { o.remove(); document.removeEventListener('keydown', key); }
    function key(e) { if (e.key === 'Escape') close(); }
    o.addEventListener('click', function (e) { if (e.target === o || e.target.classList.contains('x') || e.target.hasAttribute('data-close')) close(); });
    document.addEventListener('keydown', key);
    document.body.appendChild(o);
    return { el: o, close: close };
  }
  function outOfCredits(need) {
    var m = modal('You need more credits',
      '<p>This uses <b>' + fmt(need) + ' credits</b> and you have <b>' + fmt(credits()) + '</b>.</p>' +
      '<p class="muted">Get a monthly plan or a credit pack, and your credits are ready right away on the web and on your phone.</p>',
      '<button class="btn" data-close>Not now</button><a class="btn grad" href="#/credits">See plans</a>');
    m.el.querySelector('a').addEventListener('click', m.close);
  }
  function handleCreateError(e, need) {
    if (e && e.status === 402) outOfCredits(need); else err(e);
  }

  // ---------------------------------------------------------------- routing
  function route() {
    var h = location.hash.replace(/^#\/?/, '');
    if (/access_token=|error_description=|type=recovery/.test(h)) return { name: '', q: {} };
    var parts = h.split('?');
    var q = {};
    (parts[1] || '').split('&').forEach(function (p) { if (p) { var kv = p.split('='); q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || ''); } });
    return { name: parts[0], q: q };
  }
  function go(path) { location.hash = path; }

  var AUTH_ROUTES = ['login', 'signup', 'reset'];
  var renderSeq = 0;

  async function render() {
    var seq = ++renderSeq;
    var r = route();
    var app = $('#app');
    closeMenu();
    if (S.recovering) return renderNewPassword();
    if (!S.session) {
      if (AUTH_ROUTES.indexOf(r.name) < 0) { r.name = 'login'; }
      return renderAuth(r.name);
    }
    if (AUTH_ROUTES.indexOf(r.name) >= 0) { go('#/'); return; }
    if (!S.me) {
      app.innerHTML = '<div class="loading-screen"><div class="center"><div class="spinner"></div><p class="muted">Opening your studio…</p></div></div>';
      try { await loadAccount(); S.loadError = null; } catch (e) {
        S.loadError = e;
        if (!S.session) return render();
        app.innerHTML = '<div class="loading-screen"><div class="center" style="max-width:420px;padding:24px"><img src="img/logo.png" width="64" height="64" style="margin:0 auto 16px;border-radius:16px" alt=""><h2>We could not open your studio</h2><p class="muted">' + esc(e.message) +
          '</p><div class="row" style="justify-content:center"><button class="btn primary" id="retry">Try again</button><button class="btn" id="out">Sign out</button></div></div></div>';
        $('#retry').onclick = render;
        $('#out').onclick = signOut;
        return;
      }
      if (seq !== renderSeq) return;
    }
    if (!S.me.profile.age_confirmed_at) return renderConsent();
    renderShell(r);
  }

  // ---------------------------------------------------------------- shell
  function renderShell(r) {
    var name = r.name;
    var nav = [['', 'Dashboard'], ['image', 'Create'], ['creations', 'My Creations'], ['credits', 'Plans & Credits']];
    var toolPage = ['image', 'video', 'photo', 'social', 'cartoon'].indexOf(name.split('/')[0]) >= 0;
    var navOn = function (k) { return k === name || (k === 'image' && toolPage); };
    var initial = esc(firstName().charAt(0).toUpperCase());
    $('#app').innerHTML =
      '<header class="topbar"><div class="in">' +
        '<button class="burger" id="burger" aria-label="Menu">' + I.menu + '</button>' +
        '<a class="logo" href="#/"><img src="img/favicon.png" alt="">PromptPearl <small>Studio</small></a>' +
        '<nav class="mainnav" id="mainnav">' + nav.map(function (n) {
          return '<a href="#/' + n[0] + '" class="' + (navOn(n[0]) ? 'on' : '') + '">' + n[1] + '</a>';
        }).join('') + '</nav>' +
        '<div class="top-right">' +
          '<a class="credit-pill" href="#/credits" title="Your credits">' + I.gem + '<b data-credits>' + fmt(credits()) + '</b><span class="word">credits</span></a>' +
          '<button class="theme-btn" id="theme" aria-label="Switch between light and dark" title="Light / dark">' + (isDark() ? I.sun : I.moon) + '</button>' +
          '<button class="avatar-btn" id="avatar" aria-label="Account menu">' + initial + '</button>' +
        '</div>' +
      '</div></header>' +
      '<div id="main"></div>' +
      '<footer class="foot"><div class="in"><span>© 2026 PrimeEdge Solutions LLC</span><a href="' + C.site + '/" target="_blank" rel="noopener">promptpearl.app</a>' +
        '<a href="' + C.site + '/terms.html" target="_blank" rel="noopener">Terms</a><a href="' + C.site + '/privacy.html" target="_blank" rel="noopener">Privacy</a>' +
        '<a href="' + C.site + '/content-policy.html" target="_blank" rel="noopener">Content Policy</a><a href="mailto:support@promptpearl.app">support@promptpearl.app</a></div></footer>';
    $('#avatar').onclick = toggleMenu;
    $('#theme').onclick = function () { setTheme(isDark() ? 'light' : 'dark'); this.innerHTML = isDark() ? I.sun : I.moon; };
    $('#burger').onclick = function () { $('#mainnav').classList.toggle('open'); };
    var pages = { '': pageDashboard, image: pageImage, video: pageVideo, photo: pagePhoto, social: pageSocial, cartoon: pageCartoon,
      creations: pageCreations, credits: pageCredits, profile: pageProfile };
    (pages[name.split('/')[0]] || pageDashboard)(r);
    window.scrollTo(0, 0);
  }
  function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function setTheme(t) {
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark'); else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('pp-theme', t); } catch (e) { /* remembered for this visit only */ }
  }
  function toggleMenu(e) {
    e.stopPropagation();
    if ($('#menu')) return closeMenu();
    var m = document.createElement('div');
    m.className = 'menu'; m.id = 'menu';
    m.innerHTML = '<div class="who"><b>' + esc(S.me.profile.full_name || 'Creator') + '</b><span class="small muted">' + esc(S.me.profile.email || '') + '</span></div>' +
      '<a href="#/profile">Profile & settings</a><a href="#/credits">Plans & credits</a><a href="#/creations">My creations</a>' +
      '<button id="help">Help & support</button><button id="so">Sign out</button>';
    document.body.appendChild(m);
    $('#so').onclick = signOut;
    $('#help').onclick = function () { closeMenu(); helpModal(); };
  }
  function closeMenu() { var m = $('#menu'); if (m) m.remove(); }
  document.addEventListener('click', function (e) { var m = $('#menu'); if (m && !m.contains(e.target)) closeMenu(); });

  function withSidebar(active, inner) {
    return '<div class="layout"><aside class="sidebar"><h4>Create</h4>' + TOOLS.map(function (t) {
      return '<a href="' + toolHref(t.key) + '" class="' + (t.key === active ? 'on' : '') + '"><span class="ti c-' + t.key + '">' + I[t.key] + '</span>' + esc(t.title.replace('AI ', '')) + '</a>';
    }).join('') +
      '<div class="side-card"><span class="small muted">' + esc(cap(planName())) + ' plan</span><b data-credits>' + fmt(credits()) + '</b><span class="small muted">credits</span>' +
      '<a class="btn sm block" style="margin-top:12px" href="#/credits">Get more</a></div></aside><main>' + inner + '</main></div>';
  }
  function head(crumb, title, sub) {
    return '<div class="crumbs"><a href="#/">Dashboard</a> / ' + esc(crumb) + '</div><div class="page-head"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div></div>';
  }

  // ---------------------------------------------------------------- dashboard
  function pageDashboard() {
    var sub = S.me.subscription || {};
    var w = S.me.wallet;
    $('#main').innerHTML = '<div class="page">' +
      '<section class="hello"><div class="hello-main"><h1>Hi ' + esc(firstName()) + ', what will you create today?</h1>' +
        '<p>Pick a tool below, describe your idea in your own words, and PromptPearl makes it. Everything you create is saved privately in My Creations.</p>' +
        '<div class="quick"><a class="btn grad lg" href="#/image">' + I.image + 'Create a picture</a><a class="btn lg" href="#/video">' + I.video + 'Make a video</a><a class="btn lg" href="#/photo">' + I.photo + 'Edit a photo</a></div></div>' +
        '<div class="wallet"><div class="wplan">' + esc(cap(planName())) + ' plan</div><div class="num" data-credits>' + fmt(credits()) + '</div><div>credits</div>' +
        '<div class="split">' + fmt(w.plan_credits) + ' plan · ' + fmt(w.bonus_credits) + ' bonus' + (sub.renewal_date ? ' · renews ' + esc(new Date(sub.renewal_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) : '') + '</div>' +
        '<a class="btn" href="#/credits">' + (planName() === 'free' ? 'Upgrade plan' : 'Manage plan') + '</a></div></section>' +
      '<div class="section-h"><h2>All tools</h2></div>' +
      '<section class="tools">' + TOOLS.map(function (t) {
        return '<a class="tool" href="' + toolHref(t.key) + '"><img class="pic" src="' + t.pic + '" alt=""><span class="ti c-' + t.key + '">' + I[t.key] + '</span>' +
          '<div><h3>' + esc(t.title) + '</h3><p>' + esc(t.text) + '</p><span class="go">Open →</span></div></a>';
      }).join('') + '</section>' +
      '<div class="section-h"><h2>Recent creations</h2><a class="btn sm" href="#/creations">See all</a></div>' +
      (S.recent.length ? '<section class="gallery" id="recent">' + S.recent.slice(0, 12).map(tileHtml).join('') + '</section>'
        : '<div class="blank">Your creations will appear here. <a href="#/image">Make your first picture →</a></div>') +
      '<div class="section-h" style="margin-top:36px"><h2>Trending templates</h2><span class="muted small">Click one to start from it</span></div>' +
      '<section class="templates" id="tpl-grid">' + templatesHtml() + '</section>' +
      '</div>';
    bindTiles();
    bindTemplates();
    S.recent.forEach(function (g) { if (g.status !== 'completed' && g.status !== 'failed') poll(g); });
  }
  function templatesHtml() {
    if (!S.templates.length) return '<div class="blank" style="grid-column:1/-1">Loading templates…</div>';
    return S.templates.map(function (t, i) {
      return '<button class="tpl" data-tpl="' + i + '">' + (t.preview_url ? '<img src="' + esc(t.preview_url) + '" alt="" loading="lazy">' : '') +
        '<div class="cap"><b>' + esc(t.title) + '</b><span>' + esc(t.prompt) + '</span></div></button>';
    }).join('');
  }
  function bindTemplates() {
    $$('[data-tpl]').forEach(function (b) {
      b.onclick = function () {
        var t = S.templates[Number(b.getAttribute('data-tpl'))];
        F.image.prompt = t.prompt; F.image.style = t.style || F.image.style; F.image.aspect = t.aspect_ratio || F.image.aspect;
        go('#/image');
      };
    });
  }

  // ---------------------------------------------------------------- gallery tiles + lightbox
  function tileHtml(g) {
    var inner;
    if (g.status === 'failed') inner = '<div class="state">Failed — credits refunded</div>';
    else if (g.status !== 'completed') inner = '<div class="state"><div><div class="spinner" style="width:28px;height:28px;border-width:3px;margin-bottom:8px"></div>Creating…</div></div>';
    else if (g.generation_type === 'video') inner = (g.thumbnail_url ? '<img src="' + esc(g.thumbnail_url) + '" alt="" loading="lazy">' : '<div class="state" style="background:var(--grad)"></div>') + '<div class="playi"><span>' + I.play + '</span></div>';
    else inner = g.url ? '<img src="' + esc(g.url) + '" alt="" loading="lazy">' : '<div class="state">No picture</div>';
    var label = g.generation_type === 'video' ? 'Video' : (g.quality === 'standard' || g.quality === 'hd' ? 'Picture' : 'Photo edit');
    return '<div class="gitem" data-gid="' + esc(g.generation_id) + '" tabindex="0">' + inner + '<span class="badge">' + label + '</span>' +
      (g.is_favorite ? '<span class="fav">' + I.heartf.replace('<svg', '<svg width="18" height="18"') + '</span>' : '') + '</div>';
  }
  function findGen(id) {
    var all = S.recent.concat(CR.items, F.image.items, F.video.items, F.photo.items);
    for (var i = 0; i < all.length; i++) if (all[i].generation_id === id) return all[i];
    return null;
  }
  function bindTiles() {
    $$('.gitem').forEach(function (t) {
      t.onclick = function () { var g = findGen(t.getAttribute('data-gid')); if (g) lightbox(g); };
      t.onkeydown = function (e) { if (e.key === 'Enter') t.onclick(); };
    });
  }
  async function lightbox(g) {
    var o = document.createElement('div');
    o.className = 'overlay';
    function media() {
      if (g.status !== 'completed') return '<div class="working" style="color:#cfc8ea"><div class="spinner"></div>' + (g.status === 'failed' ? esc(g.error_message || 'This creation failed. Your credits were refunded.') : 'Still creating…') + '</div>';
      if (g.generation_type === 'video') return '<video src="' + esc(g.url) + '" controls autoplay loop playsinline></video>';
      if (g.source_url) return compareHtml(g.source_url, g.url);
      return '<img src="' + esc(g.url) + '" alt="">';
    }
    function draw() {
      var isPic = g.generation_type !== 'video';
      var done = g.status === 'completed';
      o.innerHTML = '<div class="lightbox"><div class="media">' + media() + '</div><div class="info">' +
        '<div class="row"><h2>' + (isPic ? 'Picture' : 'Video') + '</h2><span class="tag ' + (done ? 'ok' : g.status === 'failed' ? 'bad' : 'wait') + '">' + esc(cap(g.status)) + '</span><button class="x" aria-label="Close">×</button></div>' +
        '<dl class="meta"><dt>Created</dt><dd>' + esc(when(g.created_at)) + '</dd><dt>Credits</dt><dd>' + fmt(g.credit_cost) + '</dd>' +
        (g.aspect_ratio ? '<dt>Shape</dt><dd>' + esc(g.aspect_ratio) + '</dd>' : '') + (g.style && g.style !== 'none' ? '<dt>Style</dt><dd>' + esc(g.style.replace(/_/g, ' ')) + '</dd>' : '') + '</dl>' +
        (g.prompt ? '<div><div class="label">Prompt</div><div class="prompt">' + esc(g.prompt) + '</div></div>' : '') +
        '<div class="row wrap">' +
          (done ? '<button class="btn primary" data-a="dl">' + I.download + 'Download</button>' : '') +
          '<button class="btn" data-a="fav">' + (g.is_favorite ? I.heartf + 'Favorite' : I.heart + 'Add to favorites') + '</button>' +
        '</div><div class="row wrap">' +
          (g.prompt ? '<button class="btn sm" data-a="copy">' + I.copy + 'Copy prompt</button><button class="btn sm" data-a="again">' + I.redo + 'Use prompt again</button>' : '') +
          (done && isPic ? '<button class="btn sm" data-a="animate">' + I.video + 'Turn into video</button><button class="btn sm" data-a="edit">' + I.photo + 'Edit this photo</button>' : '') +
        '</div><div class="sp"></div><div class="row wrap"><button class="btn sm ghost" data-a="report">' + I.flag + 'Report</button><button class="btn sm danger" data-a="del">' + I.trash + 'Delete</button></div>' +
        '</div></div>';
      bindCompare(o);
    }
    function close() { o.remove(); document.removeEventListener('keydown', key); }
    function key(e) { if (e.key === 'Escape') close(); }
    o.addEventListener('click', async function (e) {
      if (e.target === o || e.target.classList.contains('x')) return close();
      var b = e.target.closest('[data-a]');
      if (!b) return;
      var a = b.getAttribute('data-a');
      try {
        if (a === 'dl') download(g.url, g.generation_id);
        if (a === 'copy') copy(g.prompt);
        if (a === 'again') { close(); if (g.generation_type === 'video') { F.video.prompt = g.prompt; go('#/video'); } else { F.image.prompt = g.prompt; go('#/image'); } }
        if (a === 'animate') { b.disabled = true; F.video.start = await imageFromUrl(g.url); F.video.rights = true; close(); go('#/video'); }
        if (a === 'edit') { b.disabled = true; F.photo.photo = await imageFromUrl(g.url); close(); go('#/photo'); }
        if (a === 'fav') {
          await api('/v1/generations/' + g.generation_id, { method: 'PATCH', body: { is_favorite: !g.is_favorite } });
          g.is_favorite = !g.is_favorite; draw(); updateGeneration(g);
        }
        if (a === 'report') { reportModal(g); }
        if (a === 'del') {
          var m = modal('Delete this creation?', '<p>It will be removed from My Creations. This can\'t be undone.</p>',
            '<button class="btn" data-close>Cancel</button><button class="btn danger" id="yes">Delete</button>');
          m.el.querySelector('#yes').onclick = async function () {
            try {
              await api('/v1/generations/' + g.generation_id, { method: 'DELETE' });
              m.close(); close(); removeGen(g.generation_id); toast('Deleted');
            } catch (e2) { err(e2); }
          };
        }
      } catch (e3) { b.disabled = false; err(e3); }
    });
    document.addEventListener('keydown', key);
    document.body.appendChild(o);
    draw();
    // Photo edits show Before / After: the list doesn't include the original, so ask for the full record.
    if (g.status === 'completed' && g.generation_type !== 'video' && g.quality !== 'standard' && g.quality !== 'hd' && !g.source_url) {
      try { var full = await api('/v1/generations/' + g.generation_id); Object.assign(g, full); if (document.body.contains(o)) draw(); } catch (e) { /* show the result only */ }
    }
    if (g.status !== 'completed' && g.status !== 'failed') poll(g, function () { if (document.body.contains(o)) draw(); });
  }
  function removeGen(id) {
    function drop(list) { for (var i = list.length - 1; i >= 0; i--) if (list[i].generation_id === id) list.splice(i, 1); }
    drop(S.recent); drop(CR.items); drop(F.image.items); drop(F.video.items); drop(F.photo.items);
    ['image', 'video', 'photo'].forEach(function (k) { if (F[k].cur && F[k].cur.generation_id === id) F[k].cur = F[k].items[0] || null; });
    var t = $('[data-gid="' + id + '"]'); if (t) t.remove();
    var n = route().name; if (n === 'image' || n === 'video' || n === 'photo') drawStage(n);
  }
  function compareHtml(before, after) {
    return '<div class="compare" data-compare><img src="' + esc(before) + '" alt="Before"><div class="after" style="width:50%"><img src="' + esc(after) + '" alt="After"></div><div class="bar" style="left:50%"></div><input type="range" min="0" max="100" value="50" aria-label="Before and after"></div>';
  }
  function bindCompare(root) {
    $$('[data-compare]', root).forEach(function (c) {
      var base = c.querySelector(':scope > img');
      var after = c.querySelector('.after'), afterImg = after.querySelector('img'), bar = c.querySelector('.bar');
      function size() { afterImg.style.width = base.clientWidth + 'px'; afterImg.style.height = base.clientHeight + 'px'; }
      base.addEventListener('load', size); size(); window.addEventListener('resize', size);
      c.querySelector('input').addEventListener('input', function (e) {
        // Left of the line: before; right of the line: after.
        var v = e.target.value;
        after.style.left = v + '%'; after.style.width = (100 - v) + '%';
        afterImg.style.left = -(base.clientWidth * v / 100) + 'px';
        bar.style.left = v + '%';
      });
      after.style.left = '50%'; after.style.width = '50%';
      afterImg.style.left = -(base.clientWidth / 2) + 'px';
      base.addEventListener('load', function () { afterImg.style.left = -(base.clientWidth / 2) + 'px'; });
    });
  }
  function reportModal(g) {
    var m = modal('Report this creation',
      '<p class="muted">Tell us what is wrong. Our team reviews every report.</p>' +
      '<div class="field"><label>Reason</label><select class="select" id="rc"><option value="report_content">Harmful or inappropriate</option><option value="failed_generation">It didn\'t come out right</option><option value="copyright">Copyright</option><option value="privacy">Privacy</option></select></div>' +
      '<div class="field"><label>Details</label><textarea class="textarea" id="rm" maxlength="2000" placeholder="What happened?"></textarea></div>',
      '<button class="btn" data-close>Cancel</button><button class="btn primary" id="send">Send report</button>');
    m.el.querySelector('#send').onclick = async function () {
      var msg = m.el.querySelector('#rm').value.trim();
      if (msg.length < 3) return toast('Please write a few words.', true);
      try {
        await api('/v1/reports', { method: 'POST', body: { category: m.el.querySelector('#rc').value, message: msg, generation_id: g ? g.generation_id : null } });
        m.close(); toast('Thank you — we received your report.');
      } catch (e) { err(e); }
    };
  }
  function helpModal() {
    var m = modal('Help & support',
      '<p class="muted">Questions, problems or ideas? Write to us here or email <a href="mailto:support@promptpearl.app">support@promptpearl.app</a>. We answer by email.</p>' +
      '<div class="field"><label>Topic</label><select class="select" id="hc"><option value="general">General question</option><option value="billing">Plans and payments</option><option value="failed_generation">A creation failed</option><option value="privacy">Privacy and my data</option></select></div>' +
      '<div class="field"><label>Message</label><textarea class="textarea" id="hm" maxlength="2000"></textarea></div>',
      '<button class="btn" data-close>Cancel</button><button class="btn primary" id="send">Send</button>');
    m.el.querySelector('#send').onclick = async function () {
      var msg = m.el.querySelector('#hm').value.trim();
      if (msg.length < 3) return toast('Please write a few words.', true);
      try { await api('/v1/reports', { method: 'POST', body: { category: m.el.querySelector('#hc').value, message: msg } }); m.close(); toast('Sent — we will email you back.'); }
      catch (e) { err(e); }
    };
  }

  // ---------------------------------------------------------------- shared workspace pieces
  function segHtml(id, items, cur) {
    return '<div class="seg" data-seg="' + id + '">' + items.map(function (it) {
      return '<button type="button" data-v="' + esc(it[0]) + '" class="' + (String(it[0]) === String(cur) ? 'on' : '') + '">' + it[1] + '</button>';
    }).join('') + '</div>';
  }
  function chipsHtml(id, items, cur) {
    return '<div class="chips" data-seg="' + id + '">' + items.map(function (it) {
      return '<button type="button" data-v="' + esc(it[0]) + '" class="' + (String(it[0]) === String(cur) ? 'on' : '') + '">' + esc(it[1]) + '</button>';
    }).join('') + '</div>';
  }
  function bindSeg(id, onPick) {
    var box = $('[data-seg="' + id + '"]');
    if (!box) return;
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-v]');
      if (!b) return;
      $$('button', box).forEach(function (x) { x.classList.toggle('on', x === b); });
      onPick(b.getAttribute('data-v'));
    });
  }
  function ratioIcon(r) {
    var p = String(r).split(':').map(Number), k = 16 / Math.max(p[0], p[1]);
    return '<span class="ratio" style="width:' + Math.round(p[0] * k) + 'px;height:' + Math.round(p[1] * k) + 'px"></span>' + esc(r);
  }
  function ratioName(r) { return { '1:1': 'Square', '9:16': 'Vertical', '16:9': 'Wide', '4:5': 'Portrait' }[r] || r; }
  function costLine(need) {
    var have = credits();
    return '<div class="cost"><span>Uses <b>' + fmt(need) + ' credits</b></span><span class="muted">You have <b data-credits>' + fmt(have) + '</b></span></div>' +
      (have < need ? '<div class="notice warn">You don\'t have enough credits for this. <a href="#/credits">Get more credits</a></div>' : '');
  }
  function emptyStage(kind) {
    var pics = { image: ['cat_space', 'fox_explorer', 'panda_bamboo'], video: ['ocean', 'fox_space_video', 'puppy_pond'], photo: ['cat_street', 'panda_bamboo', 'kite'] }[kind];
    var text = { image: ['Your picture appears here', 'Describe what you want to see, pick a style and shape, then click Create picture.'],
      video: ['Your video appears here', 'Describe the scene and the movement, or start from one of your photos.'],
      photo: ['Your edited photo appears here', 'Upload a photo, choose what to do with it, and compare before and after.'] }[kind];
    return '<div class="empty"><div class="art">' + pics.map(function (p) { return '<img src="img/' + p + '.jpg" alt="">'; }).join('') + '</div><h3>' + text[0] + '</h3><p>' + text[1] + '</p></div>';
  }
  function drawStage(kind) {
    var box = $('#stage-' + kind);
    if (!box) return;
    var st = F[kind], g = st.cur, body;
    if (!g) body = emptyStage(kind);
    else if (g.status === 'failed') body = '<div class="empty"><h3>This one didn\'t work</h3><p>' + esc(g.error_message || 'Something went wrong.') + ' Your credits were refunded.</p></div>';
    else if (g.status !== 'completed') {
      body = '<div class="working"><div class="spinner"></div><h3>' + (kind === 'video' ? 'Making your video…' : kind === 'photo' ? 'Editing your photo…' : 'Creating your picture…') + '</h3><p>' +
        (kind === 'video' ? 'Videos take 2 to 5 minutes. You can keep working — it will be saved in My Creations.' : 'This usually takes 10 to 30 seconds.') + '</p><div class="progress"><i></i></div></div>';
    } else {
      var media = g.generation_type === 'video' ? '<video class="result" src="' + esc(g.url) + '" controls autoplay loop playsinline></video>'
        : (kind === 'photo' && g.source_url ? compareHtml(g.source_url, g.url) : '<img class="result" src="' + esc(g.url) + '" alt="Result">');
      body = '<div>' + media + '<div class="stage-actions"><button class="btn primary" data-s="dl">' + I.download + 'Download</button>' +
        '<button class="btn" data-s="open">Details</button>' +
        (kind === 'image' ? '<button class="btn" data-s="animate">' + I.video + 'Turn into video</button><button class="btn" data-s="edit">' + I.photo + 'Edit photo</button>' : '') +
        (kind === 'photo' ? '<button class="btn" data-s="again">' + I.redo + 'Edit the result again</button>' : '') + '</div></div>';
    }
    var hist = st.items.length > 1 ? '<div class="session">' + st.items.map(function (it) {
      var src = it.generation_type === 'video' ? it.thumbnail_url : it.url;
      return src ? '<img src="' + esc(src) + '" data-pick="' + esc(it.generation_id) + '" class="' + (g && it.generation_id === g.generation_id ? 'on' : '') + '" alt="">'
        : '<div class="vt" data-pick="' + esc(it.generation_id) + '"></div>';
    }).join('') + '</div>' : '';
    box.innerHTML = '<div class="panel-h"><h3>Result</h3><span class="sp"></span>' + (st.items.length ? '<span class="small muted">' + st.items.length + ' made this visit</span>' : '') + '</div>' +
      '<div class="stage-body">' + body + '</div>' + hist;
    bindCompare(box);
    box.onclick = async function (e) {
      var p = e.target.closest('[data-pick]');
      if (p) { st.cur = st.items.filter(function (x) { return x.generation_id === p.getAttribute('data-pick'); })[0]; return drawStage(kind); }
      var b = e.target.closest('[data-s]');
      if (!b || !g) return;
      var a = b.getAttribute('data-s');
      try {
        if (a === 'dl') download(g.url, g.generation_id);
        if (a === 'open') lightbox(g);
        if (a === 'animate') { b.disabled = true; F.video.start = await imageFromUrl(g.url); F.video.rights = true; go('#/video'); }
        if (a === 'edit' || a === 'again') { b.disabled = true; F.photo.photo = await imageFromUrl(g.url); if (a === 'edit') go('#/photo'); else pagePhoto(); }
      } catch (e2) { b.disabled = false; err(e2); }
    };
  }
  function startCreation(kind, gen) {
    var st = F[kind];
    st.items.unshift(gen);
    st.cur = gen;
    S.recent.unshift(gen);
    CR.stale = true;
    drawStage(kind);
    refreshWallet();
    poll(gen, function (g) {
      if (g.status === 'completed') toast(kind === 'video' ? 'Your video is ready' : kind === 'photo' ? 'Your photo is ready' : 'Your picture is ready');
      if (g.status === 'failed') toast('That didn\'t work — your credits were refunded.', true);
    });
  }

  // ---------------------------------------------------------------- image generator
  function pageImage(r) {
    var st = F.image, cat = S.cat;
    var assist = r.q.assist === '1';
    var styles = (cat.styles || []).map(function (s) { return [s.key, s.label]; });
    var aspects = (cat.aspect_ratios || ['1:1']).map(function (a) { return [a, ratioIcon(a) + ' · ' + ratioName(a)]; });
    var quals = (cat.qualities || ['standard']).map(function (q) { return [q, (q === 'hd' ? 'HD' : 'Standard') + ' · ' + costOf('image:' + q, q === 'hd' ? 40 : 10) + ' credits']; });
    $('#main').innerHTML = withSidebar(assist ? 'assist' : 'image',
      head('Create', assist ? 'Prompt Assistant' : 'AI Image Generator', assist ? 'Write a rough idea, click "Improve my prompt", and get a detailed prompt ready to create.' : 'Describe a picture and PromptPearl draws it.') +
      '<div class="work"><div class="panel pad form">' +
        '<div class="field"><label for="prompt">Describe your picture</label><textarea class="textarea" id="prompt" maxlength="1000" placeholder="e.g. A cute 3D cartoon panda reading a book under a cherry tree, soft morning light">' + esc(st.prompt) + '</textarea>' +
        '<div class="row" style="margin-top:8px"><button class="btn sm" id="enhance">' + I.spark + 'Improve my prompt</button><span class="hint" id="count">' + st.prompt.length + ' / 1000</span></div></div>' +
        '<div class="field"><span class="label">Style</span>' + chipsHtml('style', styles, st.style) + '</div>' +
        '<div class="field"><span class="label">Shape</span>' + segHtml('aspect', aspects, st.aspect) + '</div>' +
        '<div class="field"><span class="label">Quality</span>' + segHtml('quality', quals, st.quality) + '</div>' +
        '<div class="field"><span class="label">Reference photos <span class="muted">(optional, up to 2)</span></span>' +
          '<div class="drop" id="refdrop">' + I.upload + '<div><b>Upload a photo</b> or drag it here</div><div class="small">Use your own photo as a starting point</div><input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></div>' +
          '<div class="thumbs" id="refs"></div>' +
          '<label class="check" id="rightsbox" style="margin-top:10px"><input type="checkbox" id="rights"' + (st.rights ? ' checked' : '') + '><span>I own these photos or have permission to use them, including everyone in them.</span></label></div>' +
        '<div id="costbox"></div>' +
        '<button class="btn grad lg block" id="go">' + I.spark + 'Create picture</button>' +
      '</div><section class="panel stage" id="stage-image"></section></div>');
    var p = $('#prompt');
    p.oninput = function () { st.prompt = p.value; $('#count').textContent = p.value.length + ' / 1000'; };
    if (assist) p.focus();
    bindSeg('style', function (v) { st.style = v; });
    bindSeg('aspect', function (v) { st.aspect = v; });
    bindSeg('quality', function (v) { st.quality = v; drawCost(); });
    function drawCost() { $('#costbox').innerHTML = costLine(costOf('image:' + st.quality, 10)); }
    function drawRefs() {
      $('#refs').innerHTML = st.refs.map(function (f, i) { return '<div class="thumb"><img src="' + f.preview + '" alt=""><button data-rm="' + i + '" aria-label="Remove">×</button></div>'; }).join('');
      $('#rightsbox').classList.toggle('hidden', !st.refs.length);
    }
    $('#refs').onclick = function (e) { var b = e.target.closest('[data-rm]'); if (b) { st.refs.splice(Number(b.getAttribute('data-rm')), 1); drawRefs(); } };
    dropzone($('#refdrop'), async function (files) {
      for (var i = 0; i < files.length && st.refs.length < 2; i++) {
        try { st.refs.push(await readImage(files[i])); } catch (e) { err(e); }
      }
      drawRefs();
    });
    $('#rights').onchange = function (e) { st.rights = e.target.checked; };
    $('#enhance').onclick = async function () {
      var b = this;
      if (st.prompt.trim().length < 2) return toast('Write a few words first.', true);
      b.disabled = true; b.innerHTML = I.spark + 'Improving…';
      try {
        var res = await api('/v1/prompt/enhance', { method: 'POST', body: { prompt: st.prompt.trim(), kind: 'image', style: st.style } });
        st.prompt = res.prompt; p.value = res.prompt; p.oninput();
        toast('Prompt improved — edit it if you like, then create.');
      } catch (e) { err(e); }
      b.disabled = false; b.innerHTML = I.spark + 'Improve my prompt';
    };
    $('#go').onclick = async function () {
      var b = this, need = costOf('image:' + st.quality, 10);
      if (st.prompt.trim().length < 3) return toast('Please describe your picture first.', true);
      if (st.refs.length && !st.rights) return toast('Please confirm you may use these photos.', true);
      b.disabled = true;
      try {
        var gen = await api('/v1/generations/image', { method: 'POST', idem: uid(), body: {
          prompt: st.prompt.trim(), style: st.style || 'none', aspect_ratio: st.aspect, quality: st.quality,
          rights_confirmed: !!st.rights, reference_images: st.refs.map(function (f) { return { data: f.data, mime: f.mime }; }) } });
        gen.generation_type = gen.generation_type || 'image';
        startCreation('image', gen);
      } catch (e) { handleCreateError(e, need); }
      b.disabled = false;
    };
    drawCost(); drawRefs(); drawStage('image');
  }

  // ---------------------------------------------------------------- video generator
  function pageVideo() {
    var st = F.video, v = S.cat.video || { enabled: false, styles: [], aspect_ratios: ['16:9'], durations: [5] };
    function costKey() { return 'video:' + st.duration + 's' + (st.audio ? '_audio' : ''); }
    function need() { return costOf(costKey(), (st.duration / 5) * 70 * (st.audio ? 2 : 1)); }
    $('#main').innerHTML = withSidebar('video',
      head('Create', 'AI Video Generator', 'Describe a scene with movement, or bring one of your photos to life.') +
      (v.enabled ? '' : '<div class="notice warn">Video making is paused for a moment. Please try again later.</div>') +
      '<div class="work"><div class="panel pad form">' +
        '<div class="field"><label for="prompt">Describe your video</label><textarea class="textarea" id="prompt" maxlength="1000" placeholder="e.g. A little fox astronaut floats past the moon and waves at the camera, slow camera push-in">' + esc(st.prompt) + '</textarea>' +
        '<div class="row" style="margin-top:8px"><button class="btn sm" id="enhance">' + I.spark + 'Improve my prompt</button></div></div>' +
        '<div class="field"><span class="label">Start from a photo <span class="muted">(optional)</span></span><div id="startbox"></div></div>' +
        '<div class="field"><span class="label">Style</span>' + chipsHtml('style', v.styles.map(function (s) { return [s.key, s.label]; }), st.style) + '</div>' +
        '<div class="field"><span class="label">Shape</span>' + segHtml('aspect', v.aspect_ratios.map(function (a) { return [a, ratioIcon(a) + ' · ' + ratioName(a)]; }), st.aspect) + '</div>' +
        '<div class="field"><span class="label">Length</span>' + segHtml('dur', v.durations.map(function (d) { return [d, d + ' seconds']; }), st.duration) + '</div>' +
        '<div class="field"><label class="switch"><input type="checkbox" id="audio"' + (st.audio ? ' checked' : '') + '>With sound (music and sound effects)</label></div>' +
        '<div id="costbox"></div>' +
        '<button class="btn grad lg block" id="go"' + (v.enabled ? '' : ' disabled') + '>' + I.video + 'Create video</button>' +
      '</div><section class="panel stage" id="stage-video"></section></div>');
    var p = $('#prompt');
    p.oninput = function () { st.prompt = p.value; };
    bindSeg('style', function (x) { st.style = x; });
    bindSeg('aspect', function (x) { st.aspect = x; });
    bindSeg('dur', function (x) { st.duration = Number(x); drawCost(); });
    $('#audio').onchange = function (e) { st.audio = e.target.checked; drawCost(); };
    function drawCost() { $('#costbox').innerHTML = costLine(need()); }
    function drawStart() {
      var box = $('#startbox');
      if (st.start) {
        box.innerHTML = '<div class="thumbs"><div class="thumb" style="width:120px;height:120px"><img src="' + st.start.preview + '" alt=""><button id="rmstart" aria-label="Remove">×</button></div></div>' +
          '<label class="check" style="margin-top:10px"><input type="checkbox" id="rights"' + (st.rights ? ' checked' : '') + '><span>I own this photo or have permission to use it, including everyone in it.</span></label>';
        $('#rmstart').onclick = function () { st.start = null; drawStart(); };
        $('#rights').onchange = function (e) { st.rights = e.target.checked; };
      } else {
        box.innerHTML = '<div class="drop" id="sdrop">' + I.upload + '<div><b>Upload a photo</b> or drag it here</div><div class="small">It becomes the first frame of your video</div><input type="file" accept="image/png,image/jpeg,image/webp" hidden></div>';
        dropzone($('#sdrop'), async function (files) { try { st.start = await readImage(files[0]); st.rights = false; drawStart(); } catch (e) { err(e); } });
      }
    }
    $('#enhance').onclick = async function () {
      var b = this;
      if (st.prompt.trim().length < 2) return toast('Write a few words first.', true);
      b.disabled = true;
      try { var res = await api('/v1/prompt/enhance', { method: 'POST', body: { prompt: st.prompt.trim(), kind: 'video' } }); st.prompt = res.prompt; p.value = res.prompt; toast('Prompt improved.'); }
      catch (e) { err(e); }
      b.disabled = false;
    };
    $('#go').onclick = async function () {
      var b = this;
      if (st.prompt.trim().length < 3) return toast('Please describe your video first.', true);
      if (st.start && !st.rights) return toast('Please confirm you may use this photo.', true);
      b.disabled = true;
      try {
        var body = { prompt: st.prompt.trim(), style: st.style || 'none', aspect_ratio: st.aspect, duration: st.duration, with_audio: st.audio, rights_confirmed: !!st.rights };
        if (st.start) body.start_image = { data: st.start.data, mime: st.start.mime };
        var gen = await api('/v1/generations/video', { method: 'POST', idem: uid(), body: body });
        gen.generation_type = 'video';
        startCreation('video', gen);
      } catch (e) { handleCreateError(e, need()); }
      b.disabled = !v.enabled ? true : false;
    };
    drawCost(); drawStart(); drawStage('video');
  }

  // ---------------------------------------------------------------- photo editor
  function pagePhoto() {
    var st = F.photo, ops = (S.cat.photo_edit && S.cat.photo_edit.operations) || [];
    function op() { return ops.filter(function (o) { return o.key === st.op; })[0] || ops[0]; }
    if (!op() && ops.length) st.op = ops[0].key;
    $('#main').innerHTML = withSidebar('photo',
      head('Create', 'AI Photo Editor', 'Upload a photo and choose what to do. Compare before and after when it is ready.') +
      '<div class="work"><div class="panel pad form">' +
        '<div class="field"><span class="label">Your photo</span><div id="photobox"></div></div>' +
        '<div class="field"><span class="label">What should we do?</span>' + chipsHtml('op', ops.map(function (o) { return [o.key, o.label]; }), st.op) + '</div>' +
        '<div id="opextra"></div><div id="costbox"></div>' +
        '<label class="check" style="margin-bottom:14px"><input type="checkbox" id="rights"><span>I own this photo or have permission to edit it, including everyone in it.</span></label>' +
        '<button class="btn grad lg block" id="go">' + I.photo + 'Edit photo</button>' +
      '</div><section class="panel stage" id="stage-photo"></section></div>');
    function drawPhoto() {
      var box = $('#photobox');
      if (st.photo) {
        box.innerHTML = '<div class="thumbs"><div class="thumb" style="width:100%;height:220px"><img src="' + st.photo.preview + '" alt="" style="object-fit:contain;background:#f4f1fb"><button id="rmp" aria-label="Remove">×</button></div></div>';
        $('#rmp').onclick = function () { st.photo = null; drawPhoto(); };
      } else {
        box.innerHTML = '<div class="drop" id="pdrop" style="padding:36px 22px">' + I.upload + '<div><b>Upload a photo</b> or drag it here</div><div class="small">PNG, JPEG or WebP</div><input type="file" accept="image/png,image/jpeg,image/webp" hidden></div>';
        dropzone($('#pdrop'), async function (files) { try { st.photo = await readImage(files[0]); drawPhoto(); } catch (e) { err(e); } });
      }
    }
    function drawExtra() {
      var o = op(), html = '';
      if (!o) return;
      if (o.text_hint) html += '<div class="field"><label for="optext">Details</label><input class="input" id="optext" maxlength="300" placeholder="' + esc(o.text_hint) + '" value="' + esc(st.text) + '"></div>';
      if (o.options && o.options.length) {
        if (!o.options.some(function (x) { return x.key === st.option; })) st.option = o.options[0].key;
        html += '<div class="field"><span class="label">Choose</span>' + chipsHtml('opt', o.options.map(function (x) { return [x.key, x.label]; }), st.option) + '</div>';
      }
      $('#opextra').innerHTML = html;
      var t = $('#optext'); if (t) t.oninput = function () { st.text = t.value; };
      bindSeg('opt', function (x) { st.option = x; });
      $('#costbox').innerHTML = costLine(costOf(o.cost_key, 10));
    }
    bindSeg('op', function (x) { st.op = x; drawExtra(); });
    $('#go').onclick = async function () {
      var b = this, o = op();
      if (!st.photo) return toast('Please upload a photo first.', true);
      if (o.text_hint && st.text.trim().length < 2) return toast('Please fill in the details.', true);
      if (!$('#rights').checked) return toast('Please confirm you may edit this photo.', true);
      b.disabled = true;
      try {
        var body = { operation: o.key, image: { data: st.photo.data, mime: st.photo.mime }, rights_confirmed: true };
        if (o.text_hint) body.text = st.text.trim();
        if (o.options && o.options.length) body.option = st.option;
        var gen = await api('/v1/edits/photo', { method: 'POST', idem: uid(), body: body });
        gen.generation_type = gen.generation_type || 'image';
        startCreation('photo', gen);
        poll(gen, async function (g) {
          if (g.status !== 'completed') return;
          try { Object.assign(g, await api('/v1/generations/' + g.generation_id)); updateGeneration(g); } catch (e) { /* show result only */ }
        });
      } catch (e) { handleCreateError(e, costOf(o.cost_key, 10)); }
      b.disabled = false;
    };
    drawPhoto(); drawExtra(); drawStage('photo');
  }

  // ---------------------------------------------------------------- social studio
  function pageSocial() {
    var st = F.social, so = S.cat.social || { platforms: [], tones: [], languages: [], lengths: [30] };
    function lenName(s) { return s < 60 ? s + ' seconds' : (s / 60) + (s === 60 ? ' minute' : ' minutes'); }
    $('#main').innerHTML = withSidebar('social',
      head('Create', 'Social Media Studio', 'Get a ready-to-post pack: titles, a strong hook, a timed script, caption and hashtags.') +
      '<div class="work"><div class="panel pad form">' +
        '<div class="field"><label for="topic">What is your post about?</label><textarea class="textarea" id="topic" maxlength="1000" placeholder="e.g. A baby fox learns to share his toys">' + esc(st.topic) + '</textarea></div>' +
        '<div class="field"><span class="label">Platform</span>' + segHtml('plat', so.platforms.map(function (x) { return [x.key, esc(x.label)]; }), st.platform) + '</div>' +
        '<div class="field"><span class="label">Tone</span>' + segHtml('tone', so.tones.map(function (x) { return [x.key, esc(x.label)]; }), st.tone) + '</div>' +
        '<div class="field"><span class="label">Length</span>' + segHtml('len', so.lengths.map(function (x) { return [x, lenName(x)]; }), st.length) + '</div>' +
        '<div class="field"><label for="lang">Language</label><select class="select" id="lang">' + so.languages.map(function (x) {
          return '<option value="' + esc(x.key) + '"' + (x.key === st.language ? ' selected' : '') + '>' + esc(x.label) + '</option>'; }).join('') + '</select></div>' +
        '<div class="cost"><span><b>Free</b> with daily limits</span><span class="muted small">No credits used</span></div>' +
        '<button class="btn grad lg block" id="go">' + I.social + 'Create post pack</button>' +
        '<div style="margin-top:22px"><div class="label">Your earlier packs</div><div class="history" id="hist"><span class="small muted">Loading…</span></div></div>' +
      '</div><section id="packbox"></section></div>');
    $('#topic').oninput = function (e) { st.topic = e.target.value; };
    bindSeg('plat', function (x) { st.platform = x; });
    bindSeg('tone', function (x) { st.tone = x; });
    bindSeg('len', function (x) { st.length = Number(x); });
    $('#lang').onchange = function (e) { st.language = e.target.value; };
    $('#go').onclick = async function () {
      var b = this;
      if (st.topic.trim().length < 3) return toast('Please describe your post first.', true);
      b.disabled = true; st.busy = true; drawPack();
      try {
        var row = await api('/v1/social/pack', { method: 'POST', timeout: 150000, body: { topic: st.topic.trim(), platform: st.platform, tone: st.tone, language: st.language, length: st.length } });
        st.pack = row; if (st.history) st.history.unshift(row);
        drawHist();
      } catch (e) { err(e); }
      st.busy = false; b.disabled = false; drawPack();
    };
    function drawHist() {
      var box = $('#hist');
      if (!box) return;
      if (!st.history || !st.history.length) { box.innerHTML = '<span class="small muted">' + (st.history ? 'None yet.' : 'Loading…') + '</span>'; return; }
      box.innerHTML = st.history.slice(0, 12).map(function (h, i) {
        return '<button data-h="' + i + '"><b>' + esc(h.topic || (h.content && h.content.titles && h.content.titles[0]) || 'Pack') + '</b><span class="small muted">' + esc(platLabel(h.platform)) + ' · ' + esc(when(h.created_at)) + '</span></button>';
      }).join('');
      box.onclick = function (e) { var b = e.target.closest('[data-h]'); if (b) { st.pack = st.history[Number(b.getAttribute('data-h'))]; drawPack(); window.scrollTo({ top: 0, behavior: 'smooth' }); } };
    }
    function platLabel(k) { var p = so.platforms.filter(function (x) { return x.key === k; })[0]; return p ? p.label : k; }
    function drawPack() {
      var box = $('#packbox');
      if (!box) return;
      if (st.busy) { box.innerHTML = '<div class="panel stage"><div class="stage-body" style="border-radius:18px"><div class="working"><div class="spinner"></div><h3>Writing your post pack…</h3><p>About 20 to 40 seconds.</p><div class="progress"><i></i></div></div></div></div>'; return; }
      var row = st.pack;
      if (!row) { box.innerHTML = '<div class="panel stage"><div class="stage-body" style="border-radius:18px"><div class="empty"><div class="art"><img src="img/kite_run.jpg" alt=""><img src="img/bus_sing.jpg" alt=""><img src="img/tree.jpg" alt=""></div><h3>Your post pack appears here</h3><p>Tell us the topic and platform. You get everything you need to post, in any of 47 languages.</p></div></div></div>'; return; }
      var c = row.content || {}, lang = so.languages.filter(function (x) { return x.key === row.language; })[0];
      var dir = lang && lang.rtl ? ' dir="rtl"' : '';
      function blk(title, inner, copyText, cls) {
        return '<div class="blk' + (cls ? ' ' + cls : '') + '"><h3>' + title + (copyText != null ? '<button class="btn sm" data-copy="' + esc(copyText) + '">' + I.copy + 'Copy</button>' : '') + '</h3>' + inner + '</div>';
      }
      var script = (c.script || []).map(function (s) { return '<tr><td><b>' + esc(s.time) + '</b></td><td>' + esc(s.visual) + '</td><td>' + esc(s.voiceover) + '</td><td>' + esc(s.on_screen_text) + '</td></tr>'; }).join('');
      var scriptText = (c.script || []).map(function (s) { return s.time + '\nVisual: ' + s.visual + '\nVoice: ' + s.voiceover + '\nOn screen: ' + s.on_screen_text; }).join('\n\n');
      var tags = (c.hashtags || []).join(' ');
      box.innerHTML = '<div class="pack"' + dir + '>' +
        '<div class="row"><h2 class="grow">' + esc(platLabel(row.platform)) + ' pack</h2><button class="btn sm" id="pdel">' + I.trash + 'Delete</button></div>' +
        blk('Titles', '<ol>' + (c.titles || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol>', (c.titles || []).join('\n')) +
        blk('Hook (first 2 seconds)', '<p style="margin:0;font-size:17px;font-weight:700;color:var(--ink)">' + esc(c.hook) + '</p>', c.hook || '') +
        blk('Script', '<div style="overflow-x:auto"><table class="script"><thead><tr><th>Time</th><th>Visual</th><th>Voice-over</th><th>On screen</th></tr></thead><tbody>' + script + '</tbody></table></div>', scriptText) +
        blk('Caption', '<p style="margin:0;white-space:pre-wrap">' + esc(c.caption) + '</p>', c.caption || '') +
        blk('Hashtags', '<div class="hashtags">' + (c.hashtags || []).map(function (h) { return '<span>' + esc(h) + '</span>'; }).join('') + '</div>', tags) +
        blk('Description', '<p style="margin:0;white-space:pre-wrap">' + esc(c.description) + '</p>', c.description || '') +
        blk('Thumbnail', '<p style="margin:0 0 8px"><b>Text:</b> ' + esc(c.thumbnail_text) + '</p><p class="muted" style="margin:0">' + esc(c.thumbnail_prompt) + '</p><button class="btn sm" style="margin-top:10px" data-make="img">' + I.image + 'Create this thumbnail</button>', null) +
        blk('Video idea', '<p style="margin:0">' + esc(c.video_prompt) + '</p><button class="btn sm" style="margin-top:10px" data-make="vid">' + I.video + 'Create this video</button>', null) +
        (c.posting_tip ? blk('Posting tip', '<p style="margin:0">' + esc(c.posting_tip) + '</p>', null) : '') +
        '</div>';
      box.onclick = async function (e) {
        var cb = e.target.closest('[data-copy]');
        if (cb) return copy(cb.getAttribute('data-copy'));
        var mk = e.target.closest('[data-make]');
        if (mk) {
          if (mk.getAttribute('data-make') === 'img') { F.image.prompt = c.thumbnail_prompt || ''; F.image.aspect = row.platform === 'youtube_video' ? '16:9' : (S.cat.aspect_ratios.indexOf('9:16') >= 0 ? '9:16' : F.image.aspect); go('#/image'); }
          else { F.video.prompt = c.video_prompt || ''; go('#/video'); }
          return;
        }
        if (e.target.closest('#pdel') && row.pack_id) {
          try {
            await api('/v1/social/packs/' + row.pack_id, { method: 'DELETE' });
            st.history = (st.history || []).filter(function (h) { return h.pack_id !== row.pack_id; });
            st.pack = null; drawPack(); drawHist(); toast('Deleted');
          } catch (e2) { err(e2); }
        }
      };
    }
    drawPack(); drawHist();
    if (!st.history) {
      api('/v1/social/packs').then(function (r) { st.history = r.items || []; drawHist(); }).catch(function () { st.history = []; drawHist(); });
    }
  }

  // ---------------------------------------------------------------- cartoon studio
  // #/cartoon (stories + characters), #/cartoon/new (new story), #/cartoon/story?id=… (storyboard and episode)
  var CT = { tab: 'stories', chars: null, projects: null, project: null, timer: null, audio: null, playing: null, queue: false, starting: {}, voicing: {} };
  function ccat() { return S.cat.cartoon || { styles: [], languages: [], scene_counts: [6], voices: [], music_moods: [], aspect_ratios: ['16:9', '9:16'] }; }
  function voiceLabel(k) { var v = ccat().voices.filter(function (x) { return x.key === k; })[0]; return v ? v.label : (k || 'Default'); }
  function voiceOptions(cur) {
    return ccat().voices.map(function (v) { return '<option value="' + esc(v.key) + '"' + (v.key === cur ? ' selected' : '') + '>' + esc(v.label) + '</option>'; }).join('');
  }
  function stopAudio() {
    CT.queue = false;
    if (CT.audio) { CT.audio.pause(); CT.audio = null; }
    CT.playing = null;
    $$('[data-line].on').forEach(function (b) { b.classList.remove('on'); });
  }
  function playUrl(url, btn) {
    return new Promise(function (done) {
      if (CT.audio) CT.audio.pause();
      var a = new Audio(url);
      CT.audio = a; CT.playing = url;
      if (btn) btn.classList.add('on');
      function end() { if (btn) btn.classList.remove('on'); if (CT.audio === a) { CT.audio = null; CT.playing = null; } done(); }
      a.onended = end; a.onerror = end; a.onpause = end;
      a.play().catch(end);
    });
  }
  async function listenVoice(key, btn) {
    try {
      if (btn) btn.disabled = true;
      var r = await api('/v1/cartoon/voices/' + encodeURIComponent(key) + '/sample');
      stopAudio();
      await playUrl(r.url);
    } catch (e) { err(e); }
    if (btn) btn.disabled = false;
  }
  function clearCartoonTimer() { if (CT.timer) { clearTimeout(CT.timer); CT.timer = null; } }
  window.addEventListener('hashchange', function () { clearCartoonTimer(); stopAudio(); });

  function pageCartoon(r) {
    var sub = r.name.split('/')[1] || '';
    if (sub === 'new') return pageNewStory();
    if (sub === 'story' && r.q.id) return pageStory(r.q.id);
    $('#main').innerHTML = withSidebar('cartoon',
      head('Create', 'AI Cartoon Studio', 'Create your characters once, write a story, draw every scene, add voices and music, and get one finished episode.') +
      '<div class="row wrap" style="margin-bottom:18px"><div class="tabs grow" id="cttabs" style="margin:0">' +
        '<button data-t="stories" class="' + (CT.tab === 'stories' ? 'on' : '') + '">Stories</button><button data-t="characters" class="' + (CT.tab === 'characters' ? 'on' : '') + '">Characters</button></div>' +
        '<button class="btn" id="newchar">' + I.cartoon + 'New character</button><a class="btn grad" href="#/cartoon/new">' + I.spark + 'New story</a></div>' +
      '<div id="ctbody"></div>');
    $('#cttabs').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; CT.tab = b.getAttribute('data-t'); $$('#cttabs button').forEach(function (x) { x.classList.toggle('on', x === b); }); drawCartoonHome(); };
    $('#newchar').onclick = newCharacterModal;
    drawCartoonHome();
    loadCartoonHome();
  }
  async function loadCartoonHome() {
    try {
      var res = await Promise.all([api('/v1/cartoon/characters'), api('/v1/cartoon/projects')]);
      CT.chars = res[0].items || []; CT.projects = res[1].items || [];
    } catch (e) { err(e); CT.chars = CT.chars || []; CT.projects = CT.projects || []; }
    if (route().name === 'cartoon') drawCartoonHome();
    // AI-designed characters take a little while: look again until they are ready.
    if (CT.chars.some(function (c) { return c.status !== 'completed' && c.status !== 'failed'; }) && route().name === 'cartoon') {
      clearCartoonTimer(); CT.timer = setTimeout(loadCartoonHome, 5000);
    }
  }
  function drawCartoonHome() {
    var box = $('#ctbody');
    if (!box) return;
    if (CT.chars === null) { box.innerHTML = '<div class="blank"><div class="spinner"></div>Loading your studio…</div>'; return; }
    if (CT.tab === 'characters') {
      box.innerHTML = CT.chars.length ? '<div class="charset">' + CT.chars.map(function (c) {
        var pic = c.status === 'completed' && c.image_url ? '<img src="' + esc(c.image_url) + '" alt="">'
          : '<div class="state">' + (c.status === 'failed' ? 'Design failed — credits refunded' : '<div><div class="spinner" style="width:28px;height:28px;border-width:3px;margin-bottom:8px"></div>Designing…</div>') + '</div>';
        return '<div class="charcard" data-cid="' + esc(c.character_id) + '"><div class="cpic">' + pic + '</div><div class="cbody"><h3>' + esc(c.name) + '</h3>' +
          '<p class="small muted">' + esc(c.description || '') + '</p>' +
          '<label class="label" style="margin-top:10px">Voice</label><div class="row"><select class="select" data-voice>' + '<option value="">Automatic</option>' + voiceOptions(c.voice) + '</select>' +
          '<button class="btn sm" data-listen title="Listen">' + I.play + '</button></div>' +
          '<button class="btn sm ghost danger" data-delc style="margin-top:10px">' + I.trash + 'Delete</button></div></div>';
      }).join('') + '</div>'
        : '<div class="blank">No characters yet. Create your first one — like Ameer, Sara or a little panda — and they look the same in every scene.<div style="margin-top:14px"><button class="btn grad" id="nc2">' + I.cartoon + 'New character</button></div></div>';
      var nc = $('#nc2'); if (nc) nc.onclick = newCharacterModal;
      box.onchange = async function (e) {
        var s = e.target.closest('[data-voice]'); if (!s || !s.value) return;
        var id = s.closest('[data-cid]').getAttribute('data-cid');
        try { await api('/v1/cartoon/characters/' + id, { method: 'PATCH', body: { voice: s.value } }); toast('Voice saved. Re-voice scenes to hear it.'); } catch (e2) { err(e2); }
      };
      box.onclick = async function (e) {
        var card = e.target.closest('[data-cid]'); if (!card) return;
        var id = card.getAttribute('data-cid');
        if (e.target.closest('[data-listen]')) {
          var v = card.querySelector('[data-voice]').value || ccat().narrator_default;
          return listenVoice(v, e.target.closest('[data-listen]'));
        }
        if (e.target.closest('[data-delc]')) {
          var m = modal('Delete this character?', '<p>Stories that use this character keep their scenes.</p>', '<button class="btn" data-close>Cancel</button><button class="btn danger" id="yes">Delete</button>');
          m.el.querySelector('#yes').onclick = async function () {
            try { await api('/v1/cartoon/characters/' + id, { method: 'DELETE' }); m.close(); CT.chars = CT.chars.filter(function (c) { return c.character_id !== id; }); drawCartoonHome(); toast('Deleted'); }
            catch (e2) { err(e2); }
          };
        }
      };
      return;
    }
    box.onchange = null;
    box.innerHTML = CT.projects.length ? '<div class="stories">' + CT.projects.map(function (p) {
      return '<a class="story" href="#/cartoon/story?id=' + esc(p.project_id) + '"><div class="sicon">' + I.cartoon + '</div><div class="grow"><h3>' + esc(p.title) + '</h3>' +
        '<p class="small muted">' + esc(p.scene_count) + ' scenes · ' + (p.aspect_ratio === '9:16' ? 'Vertical (Shorts)' : 'Wide (YouTube)') + ' · ' + esc(when(p.created_at)) + '</p>' +
        '<p class="small" style="margin:6px 0 0">' + esc((p.idea || '').slice(0, 160)) + '</p></div><span class="go">Open →</span></a>';
    }).join('') + '</div>'
      : '<div class="blank"><b>No stories yet.</b><br>' + (CT.chars.length ? 'Click "New story" to write your first episode.' : 'First create your characters, then write a story with them.') +
        '<div class="row" style="justify-content:center;margin-top:14px">' + (CT.chars.length ? '<a class="btn grad" href="#/cartoon/new">' + I.spark + 'New story</a>' : '<button class="btn grad" id="nc3">' + I.cartoon + 'Create a character</button>') + '</div></div>';
    var n3 = $('#nc3'); if (n3) n3.onclick = newCharacterModal;
    box.onclick = null;
  }

  function newCharacterModal() {
    var styles = ccat().styles, pic = null, mode = 'ai', cost = costOf('image:standard', 10);
    var m = modal('New character',
      '<div class="field"><label for="cn">Name</label><input class="input" id="cn" maxlength="40" placeholder="e.g. Ameer"></div>' +
      '<div class="field"><label for="cd">What do they look like?</label><textarea class="textarea" id="cd" maxlength="600" style="min-height:90px" placeholder="e.g. A 6-year-old boy with curly black hair, big brown eyes, red hoodie and blue jeans"></textarea></div>' +
      '<div class="field"><label for="cp">Personality <span class="muted">(optional)</span></label><input class="input" id="cp" maxlength="200" placeholder="e.g. curious, kind, loves dinosaurs"></div>' +
      '<div class="field"><span class="label">Style</span>' + segHtml('cstyle', styles.map(function (s) { return [s.key, esc(s.label)]; }), styles[0] ? styles[0].key : '') + '</div>' +
      '<div class="field"><span class="label">Picture</span>' + segHtml('cmode', [['ai', 'Design with AI · ' + cost + ' credits'], ['own', 'Use my own picture · free']], 'ai') + '</div>' +
      '<div id="ownbox" class="hidden"><div class="drop" id="cdrop">' + I.upload + '<div><b>Upload a picture</b> of the character</div><input type="file" accept="image/png,image/jpeg,image/webp" hidden></div><div class="thumbs" id="cthumb"></div>' +
        '<label class="check" style="margin-top:10px"><input type="checkbox" id="cr"><span>I created this picture or have the right to use it.</span></label></div>',
      '<button class="btn" data-close>Cancel</button><button class="btn grad" id="csave">Create character</button>');
    var style = styles[0] ? styles[0].key : '3d_cartoon';
    var segS = m.el.querySelector('[data-seg="cstyle"]'), segM = m.el.querySelector('[data-seg="cmode"]');
    segS.onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; style = b.getAttribute('data-v'); $$('button', segS).forEach(function (x) { x.classList.toggle('on', x === b); }); };
    segM.onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; mode = b.getAttribute('data-v'); $$('button', segM).forEach(function (x) { x.classList.toggle('on', x === b); }); m.el.querySelector('#ownbox').classList.toggle('hidden', mode !== 'own'); };
    dropzone(m.el.querySelector('#cdrop'), async function (files) {
      try { pic = await readImage(files[0]); m.el.querySelector('#cthumb').innerHTML = '<div class="thumb"><img src="' + pic.preview + '" alt=""></div>'; } catch (e) { err(e); }
    });
    m.el.querySelector('#csave').onclick = async function () {
      var b = this, name = m.el.querySelector('#cn').value.trim(), desc = m.el.querySelector('#cd').value.trim(), pers = m.el.querySelector('#cp').value.trim();
      if (!name) return toast('Please give your character a name.', true);
      if (desc.length < 3) return toast('Please describe what they look like.', true);
      var body = { name: name, description: desc, personality: pers || null, style: style };
      if (mode === 'own') {
        if (!pic) return toast('Please upload a picture, or choose "Design with AI".', true);
        if (!m.el.querySelector('#cr').checked) return toast('Please confirm you may use this picture.', true);
        body.image = { data: pic.data, mime: pic.mime }; body.rights_confirmed = true;
      } else body.design_with_ai = true;
      b.disabled = true; b.textContent = 'Creating…';
      try {
        var c = await api('/v1/cartoon/characters', { method: 'POST', idem: mode === 'ai' ? uid() : null, body: body });
        m.close();
        CT.chars = (CT.chars || []).concat([c]);
        CT.tab = 'characters';
        refreshWallet();
        toast(mode === 'ai' ? name + ' is being designed — about 30 seconds.' : name + ' is ready.');
        if (route().name === 'cartoon') { pageCartoon(route()); } else if (route().name === 'cartoon/new') { pageNewStory(); }
      } catch (e) { b.disabled = false; b.textContent = 'Create character'; handleCreateError(e, cost); }
    };
  }

  var NS = { idea: '', ids: [], language: 'en', style: null, aspect: '16:9', scenes: 6 };
  async function pageNewStory() {
    var cc = ccat();
    if (!NS.style && cc.styles.length) NS.style = cc.styles[0].key;
    var paid = planName() !== 'free';
    $('#main').innerHTML = withSidebar('cartoon',
      '<div class="crumbs"><a href="#/">Dashboard</a> / <a href="#/cartoon">Cartoon Studio</a> / New story</div><div class="page-head"><div><h1>New story</h1><p>Tell us the idea. We write a full storyboard with your characters — scenes, narration and dialogue.</p></div></div>' +
      '<div class="work"><div class="panel pad form">' +
        '<div class="field"><label for="idea">Story idea</label><textarea class="textarea" id="idea" maxlength="1000" placeholder="e.g. Ameer and Panda plant a little tree in the park and learn to take care of it">' + esc(NS.idea) + '</textarea></div>' +
        '<div class="field"><span class="label">Characters <span class="muted">(choose 1 to 4)</span></span><div id="pick"><span class="small muted">Loading…</span></div></div>' +
        '<div class="field"><span class="label">Number of scenes</span>' + segHtml('scn', cc.scene_counts.map(function (n) {
          var locked = n >= cc.paid_only_from && !paid;
          return [n, n + (locked ? ' ★' : '') + ' · ~' + (n * 10 >= 60 ? Math.round(n * 10 / 60) + ' min' : n * 10 + ' s')];
        }), NS.scenes) +
          '<div class="hint">' + (paid ? '' : '★ ' + cc.paid_only_from + ' scenes or more are part of the paid plans. ') + 'Stories with ' + cc.long_story + '+ scenes: voices cost ' + cc.voice_scene_credits + ' credits per scene.</div></div>' +
        '<div class="field"><span class="label">Format</span>' + segHtml('fmt', [['16:9', ratioIcon('16:9') + ' · YouTube'], ['9:16', ratioIcon('9:16') + ' · Shorts & Reels']], NS.aspect) + '</div>' +
        '<div class="field"><span class="label">Style</span>' + segHtml('cst', cc.styles.map(function (s) { return [s.key, esc(s.label)]; }), NS.style) + '</div>' +
        '<div class="field"><label for="slang">Language</label><select class="select" id="slang">' + cc.languages.map(function (x) {
          return '<option value="' + esc(x.key) + '"' + (x.key === NS.language ? ' selected' : '') + '>' + esc(x.label) + '</option>'; }).join('') + '</select></div>' +
        '<div class="cost"><span>Writing the story is <b>free</b></span><span class="muted small">Drawing: ' + costOf('image:standard', 10) + ' credits per scene</span></div>' +
        '<button class="btn grad lg block" id="write">' + I.spark + 'Write my story</button>' +
      '</div><section class="panel stage"><div class="panel-h"><h3>How it works</h3></div><div class="pad" style="padding:22px">' +
        '<ol class="howto"><li><b>Write the story</b><span>We write the scenes, narration and dialogue in your language.</span></li>' +
        '<li><b>Draw the scenes</b><span>Draw all scenes at once — your characters look the same in every scene.</span></li>' +
        '<li><b>Add voices</b><span>Every character speaks with their own voice, plus a narrator.</span></li>' +
        '<li><b>Animate (optional)</b><span>Bring scenes to life as 5-second clips.</span></li>' +
        '<li><b>Make the episode</b><span>Music, subtitles and voices joined into one video to download.</span></li></ol>' +
        '<div class="empty"><div class="art"><img src="img/bus_wave.jpg" alt=""><img src="img/tree.jpg" alt=""><img src="img/bus_sing.jpg" alt=""></div></div></div></section></div>');
    $('#idea').oninput = function (e) { NS.idea = e.target.value; };
    bindSeg('scn', function (v) {
      var n = Number(v);
      if (n >= cc.paid_only_from && !paid) {
        toast('Long stories are part of the paid plans. Choose fewer scenes, or upgrade.', true);
        $$('[data-seg="scn"] button').forEach(function (x) { x.classList.toggle('on', Number(x.getAttribute('data-v')) === NS.scenes); });
        return;
      }
      NS.scenes = n;
    });
    bindSeg('fmt', function (v) { NS.aspect = v; });
    bindSeg('cst', function (v) { NS.style = v; });
    $('#slang').onchange = function (e) { NS.language = e.target.value; };
    if (!CT.chars) { try { CT.chars = (await api('/v1/cartoon/characters')).items || []; } catch (e) { CT.chars = []; err(e); } }
    drawPick();
    function drawPick() {
      var box = $('#pick'); if (!box) return;
      var ready = CT.chars.filter(function (c) { return c.status === 'completed'; });
      NS.ids = NS.ids.filter(function (id) { return ready.some(function (c) { return c.character_id === id; }); });
      box.innerHTML = (ready.length ? '<div class="pickgrid">' + ready.map(function (c) {
        var on = NS.ids.indexOf(c.character_id) >= 0;
        return '<button type="button" class="pickc' + (on ? ' on' : '') + '" data-p="' + esc(c.character_id) + '">' + (c.image_url ? '<img src="' + esc(c.image_url) + '" alt="">' : '') + '<span>' + esc(c.name) + '</span></button>';
      }).join('') + '</div>' : '<div class="notice info">Create a character first — it only takes a moment.</div>') +
        '<button class="btn sm" id="addc" style="margin-top:10px">' + I.cartoon + 'New character</button>' +
        (CT.chars.some(function (c) { return c.status !== 'completed' && c.status !== 'failed'; }) ? '<div class="hint">Some characters are still being designed — they appear here when ready.</div>' : '');
      box.onclick = function (e) {
        if (e.target.closest('#addc')) return newCharacterModal();
        var b = e.target.closest('[data-p]'); if (!b) return;
        var id = b.getAttribute('data-p'), i = NS.ids.indexOf(id);
        if (i >= 0) NS.ids.splice(i, 1); else if (NS.ids.length < 4) NS.ids.push(id); else return toast('Up to 4 characters per story.', true);
        b.classList.toggle('on', NS.ids.indexOf(id) >= 0);
      };
      if (CT.chars.some(function (c) { return c.status !== 'completed' && c.status !== 'failed'; })) {
        clearCartoonTimer();
        CT.timer = setTimeout(async function () {
          try { CT.chars = (await api('/v1/cartoon/characters')).items || []; } catch (e) { /* try again later */ }
          if (route().name === 'cartoon/new') drawPick();
        }, 5000);
      }
    }
    $('#write').onclick = async function () {
      var b = this;
      if (NS.idea.trim().length < 3) return toast('Please write your story idea.', true);
      if (!NS.ids.length) return toast('Please choose at least one character.', true);
      b.disabled = true; b.innerHTML = '<span class="spinner" style="width:18px;height:18px;border-width:2px;margin:0"></span> Writing your story… (up to a minute)';
      try {
        var p = await api('/v1/cartoon/projects', { method: 'POST', timeout: 240000, body: { idea: NS.idea.trim(), character_ids: NS.ids, language: NS.language, style: NS.style, aspect_ratio: NS.aspect, scenes: NS.scenes } });
        CT.project = p; CT.projects = null; NS.idea = '';
        go('#/cartoon/story?id=' + p.project_id);
      } catch (e) { b.disabled = false; b.innerHTML = I.spark + 'Write my story'; err(e); }
    };
  }

  function busy(st) { return st === 'submitted' || st === 'queued' || st === 'processing'; }
  async function pageStory(id) {
    if (!CT.project || CT.project.project_id !== id) {
      $('#main').innerHTML = withSidebar('cartoon', '<div class="blank"><div class="spinner"></div>Opening your story…</div>');
      try { CT.project = await api('/v1/cartoon/projects/' + id); } catch (e) { err(e); $('#main').innerHTML = withSidebar('cartoon', '<div class="blank">' + esc(e.message) + ' <a href="#/cartoon">Back to Cartoon Studio</a></div>'); return; }
    }
    drawStory();
  }
  function scheduleStory() {
    clearCartoonTimer();
    var p = CT.project; if (!p) return;
    var scenes = p.scenes || [];
    var working = (p.bulk && p.bulk.status === 'running') || (p.episode && p.episode.status === 'building') ||
      scenes.some(function (s) { return busy(s.image_status) || busy(s.video_status); });
    if (!working) return;
    CT.timer = setTimeout(async function () {
      if (route().name !== 'cartoon/story' || !CT.project || CT.project.project_id !== p.project_id) return;
      try {
        CT.project = await api('/v1/cartoon/projects/' + p.project_id);
        drawStory(true);
        refreshWallet();
      } catch (e) { scheduleStory(); }
    }, 5000);
  }
  function drawStory(keepScroll) {
    var p = CT.project, cc = ccat();
    var scenes = p.scenes || [], drawCost = costOf('image:standard', 10), animCost = costOf('video:5s', 70), vcost = p.voice_cost || 0;
    var lang = cc.languages.filter(function (x) { return x.key === p.language; })[0], dir = lang && lang.rtl ? ' dir="rtl"' : '';
    var bulkRun = p.bulk && p.bulk.status === 'running', epBuild = p.episode && p.episode.status === 'building';
    var undrawn = scenes.filter(function (s) { return !s.image_status || s.image_status === 'failed'; }).length;
    var unanim = scenes.filter(function (s) { return s.image_status === 'completed' && (!s.video_status || s.video_status === 'failed'); }).length;
    var unvoiced = scenes.filter(function (s) { return !(s.voice_lines && s.voice_lines.length); }).length;
    var ready = scenes.filter(function (s) { return s.image_status === 'completed'; }).length;
    var anyBusy = bulkRun || epBuild || scenes.some(function (s) { return busy(s.image_status) || busy(s.video_status); });
    var y = window.scrollY;
    var bulkHtml = '';
    if (p.bulk && p.bulk.status) {
      var verb = { draw: 'Drawing', animate: 'Animating', voice: 'Voicing' }[p.bulk.action] || 'Working on';
      bulkHtml = bulkRun ? '<div class="notice info"><b>' + verb + ' scenes: ' + (p.bulk.done || 0) + ' of ' + (p.bulk.total || 0) + '</b><div class="progress" style="margin:10px 0 6px;width:100%"><i></i></div>This runs on our server — you can leave this page and come back.</div>'
        : (p.bulk.error ? '<div class="notice warn">' + esc(p.bulk.error) + '</div>' : '');
    }
    var ep = p.episode;
    var epHtml = '<div class="panel pad episode"><div class="row" style="align-items:flex-start"><div class="grow"><h2>Make the episode</h2><p class="muted" style="margin:6px 0 0">Joins ' + ready + ' of ' + scenes.length + ' scenes into one video with voices, music and subtitles. Free.</p>' +
      (unvoiced && ready ? '<p class="small" style="color:var(--warn);margin:6px 0 0">' + unvoiced + ' scene(s) have no voices yet — click "Voice all scenes" first if you want them.</p>' : '') + '</div></div>';
    if (ep && ep.status === 'building') epHtml += '<div class="working" style="padding:18px 0"><div class="spinner"></div><b>Building your episode… ' + esc(ep.progress || '') + '</b><p class="small">This takes a few minutes. You can leave this page — it keeps going.</p></div>';
    else {
      if (ep && ep.status === 'completed' && ep.url) epHtml += '<div class="epvideo"><video src="' + esc(ep.url) + '" controls playsinline style="aspect-ratio:' + (p.aspect_ratio === '9:16' ? '9/16;max-height:640px' : '16/9') + '"></video><div class="row wrap" style="margin-top:10px"><button class="btn primary" id="epdl">' + I.download + 'Download episode</button>' + (ep.duration ? '<span class="muted small">' + Math.round(ep.duration) + ' seconds</span>' : '') + '</div></div>';
      if (ep && ep.status === 'failed') epHtml += '<div class="notice bad">' + esc(ep.error || 'The episode could not be built.') + ' Please try again.</div>';
      epHtml += '<div class="row wrap" style="margin-top:14px;align-items:flex-end"><div><span class="label">Background music</span><select class="select" id="music" style="width:220px">' +
        cc.music_moods.map(function (mm) { return '<option value="' + esc(mm.key) + '"' + ((ep && ep.music || 'playful') === mm.key ? ' selected' : '') + '>' + esc(mm.label) + '</option>'; }).join('') + '</select></div>' +
        '<label class="switch" style="margin-bottom:10px"><input type="checkbox" id="subs"' + (!ep || ep.subtitles !== false ? ' checked' : '') + '>Subtitles</label>' +
        '<button class="btn grad" id="mkep"' + (ready && !anyBusy ? '' : ' disabled') + '>' + I.video + (ep && ep.status === 'completed' ? 'Make it again' : 'Make episode') + '</button></div>';
    }
    epHtml += '</div>';

    $('#main').innerHTML = withSidebar('cartoon',
      '<div class="crumbs"><a href="#/">Dashboard</a> / <a href="#/cartoon">Cartoon Studio</a> / Storyboard</div>' +
      '<div class="page-head"' + dir + '><div class="grow"><h1>' + esc(p.title) + '</h1>' + (p.moral ? '<p>♥ ' + esc(p.moral) + '</p>' : '') + '</div>' +
        '<div class="row"><button class="btn sm ghost" id="srep">' + I.flag + 'Report</button><button class="btn sm danger" id="sdel">' + I.trash + 'Delete story</button></div></div>' +
      '<div class="chars-row">' + (p.characters || []).map(function (c) { return '<span class="cchip">' + (c.image_url ? '<img src="' + esc(c.image_url) + '" alt="">' : '') + esc(c.name) + '</span>'; }).join('') +
        '<span class="cchip nar">🎙 Narrator: <select id="narr">' + voiceOptions(p.narrator_voice) + '</select><button class="btn sm ghost" id="narl" title="Listen">' + I.play + '</button></span></div>' +
      '<div class="row wrap" style="margin:14px 0">' +
        (undrawn && !bulkRun ? '<button class="btn grad" data-bulk="draw"' + (anyBusy ? ' disabled' : '') + '>' + I.image + 'Draw all ' + undrawn + ' scenes · ' + fmt(undrawn * drawCost) + ' credits</button>' : '') +
        (unvoiced && !bulkRun ? '<button class="btn" data-bulk="voice"' + (anyBusy ? ' disabled' : '') + '>🎤 Voice all ' + unvoiced + ' scenes · ' + (vcost ? fmt(unvoiced * vcost) + ' credits' : 'free') + '</button>' : '') +
        (unanim > 1 && !undrawn && !bulkRun ? '<button class="btn" data-bulk="animate"' + (anyBusy ? ' disabled' : '') + '>' + I.video + 'Animate all ' + unanim + ' scenes · ' + fmt(unanim * animCost) + ' credits</button>' : '') +
        '<span class="sp"></span><span class="small muted">You have <b data-credits>' + fmt(credits()) + '</b> credits</span></div>' +
      bulkHtml + epHtml +
      '<h2 style="margin:28px 0 14px">Scenes</h2><div class="scenes' + (p.aspect_ratio === '9:16' ? ' tall' : '') + '">' + scenes.map(function (s) {
        var media;
        if (s.video_status === 'completed' && s.video_url) media = '<video src="' + esc(s.video_url) + '" controls loop playsinline poster="' + esc(s.image_url || '') + '"></video>';
        else if (busy(s.image_status)) media = '<div class="state"><div><div class="spinner"></div>Drawing…</div></div>';
        else if (s.image_status === 'completed' && s.image_url) media = '<img src="' + esc(s.image_url) + '" alt="">' + (busy(s.video_status) ? '<div class="state over"><div><div class="spinner"></div>Animating…</div></div>' : '');
        else media = '<div class="state">' + (s.image_status === 'failed' ? esc(s.image_error || 'This scene did not work — credits refunded.') : 'Not drawn yet') + '</div>';
        var lines = s.voice_lines || [];
        var st = !!CT.starting[s.number] || bulkRun, vo = !!CT.voicing[s.number] || bulkRun;
        return '<article class="scene" data-n="' + s.number + '"><div class="smedia">' + media + '</div><div class="sbody"' + dir + '>' +
          '<h3>Scene ' + s.number + ' · ' + esc(s.setting || '') + '</h3>' +
          (s.narration ? '<p class="narr">' + esc(s.narration) + '</p>' : '') +
          (s.dialogue || []).map(function (d) { return '<p class="line"><b>' + esc(d.character) + ':</b> ' + esc(d.line) + '</p>'; }).join('') +
          (lines.length ? '<div class="voices"><div class="row"><b class="grow">🎙 Voices</b><button class="btn sm" data-playall>' + I.play + 'Play scene</button><button class="btn sm ghost" data-stop>Stop</button></div>' +
            lines.map(function (l, i) { return '<button class="vline" data-line="' + i + '"' + (l.url ? '' : ' disabled') + '>' + I.play + '<span><b>' + esc(l.who) + '</b> · ' + esc(voiceLabel(l.voice)) + '<br><span class="small">' + esc(l.text) + '</span></span></button>'; }).join('') + '</div>' : '') +
          '</div><div class="sactions">' +
            '<button class="btn sm" data-a="draw"' + (st || busy(s.image_status) ? ' disabled' : '') + '>' + I.image + (s.image_status === 'completed' ? 'Redraw' : 'Draw') + ' · ' + drawCost + '</button>' +
            '<button class="btn sm" data-a="animate"' + (s.image_status !== 'completed' || st || busy(s.video_status) ? ' disabled' : '') + '>' + I.video + (s.video_status === 'completed' ? 'Re-animate' : 'Animate') + ' · ' + animCost + '</button>' +
            '<button class="btn sm" data-a="voice"' + (vo ? ' disabled' : '') + '>🎤 ' + (vo && CT.voicing[s.number] ? 'Recording…' : lines.length ? 'Re-voice' : 'Voice') + (vcost ? ' · ' + vcost : '') + '</button>' +
            (s.image_status === 'completed' && s.image_url ? '<button class="btn sm ghost" data-a="dl">' + I.download + '</button>' : '') +
          '</div></article>';
      }).join('') + '</div>');
    if (keepScroll) window.scrollTo(0, y);
    bindStory();
    scheduleStory();
  }
  function bindStory() {
    var p = CT.project;
    $('#sdel').onclick = function () {
      var m = modal('Delete this story?', '<p>The storyboard, voices and episode are removed. Drawn scenes stay in My Creations.</p>', '<button class="btn" data-close>Cancel</button><button class="btn danger" id="yes">Delete</button>');
      m.el.querySelector('#yes').onclick = async function () {
        try { await api('/v1/cartoon/projects/' + p.project_id, { method: 'DELETE' }); m.close(); CT.project = null; CT.projects = null; CT.tab = 'stories'; go('#/cartoon'); toast('Story deleted'); } catch (e) { err(e); }
      };
    };
    $('#srep').onclick = function () {
      var m = modal('Report this story', '<div class="field"><label>What is wrong?</label><textarea class="textarea" id="rm" maxlength="2000"></textarea></div>', '<button class="btn" data-close>Cancel</button><button class="btn primary" id="send">Send report</button>');
      m.el.querySelector('#send').onclick = async function () {
        var msg = m.el.querySelector('#rm').value.trim(); if (msg.length < 3) return toast('Please write a few words.', true);
        try { await api('/v1/reports', { method: 'POST', body: { category: 'report_content', message: msg, project_id: p.project_id } }); m.close(); toast('Thank you — we received your report.'); } catch (e) { err(e); }
      };
    };
    $('#narr').onchange = async function (e) {
      try { await api('/v1/cartoon/projects/' + p.project_id + '/narrator', { method: 'PATCH', body: { voice: e.target.value } }); p.narrator_voice = e.target.value; toast('Narrator saved. Re-voice scenes to hear it.'); } catch (e2) { err(e2); }
    };
    $('#narl').onclick = function () { listenVoice($('#narr').value, this); };
    $$('[data-bulk]').forEach(function (b) {
      b.onclick = async function () {
        var action = b.getAttribute('data-bulk');
        var scenes = p.scenes || [];
        var n = action === 'draw' ? scenes.filter(function (s) { return !s.image_status || s.image_status === 'failed'; }).length
          : action === 'animate' ? scenes.filter(function (s) { return s.image_status === 'completed' && (!s.video_status || s.video_status === 'failed'); }).length
          : scenes.filter(function (s) { return !(s.voice_lines && s.voice_lines.length); }).length;
        var need = action === 'draw' ? n * costOf('image:standard', 10) : action === 'animate' ? n * costOf('video:5s', 70) : n * (p.voice_cost || 0);
        if (need > credits()) return outOfCredits(need);
        async function start() {
          b.disabled = true;
          try { CT.project = await api('/v1/cartoon/projects/' + p.project_id + '/bulk', { method: 'POST', body: { action: action, with_audio: false } }); refreshWallet(); drawStory(true); }
          catch (e) { b.disabled = false; handleCreateError(e, need); }
        }
        if (action === 'animate') {
          var m = modal('Animate ' + n + ' scenes?', '<p>This uses <b>' + fmt(need) + ' credits</b> (' + costOf('video:5s', 70) + ' per scene). Scenes that fail are refunded. It takes a few minutes.</p>', '<button class="btn" data-close>Cancel</button><button class="btn grad" id="yes">Animate</button>');
          m.el.querySelector('#yes').onclick = function () { m.close(); start(); };
        } else start();
      };
    });
    var mk = $('#mkep');
    if (mk) mk.onclick = async function () {
      mk.disabled = true;
      try { CT.project = await api('/v1/cartoon/projects/' + p.project_id + '/episode', { method: 'POST', body: { music: $('#music').value, subtitles: $('#subs').checked } }); drawStory(true); toast('Building your episode — a few minutes.'); }
      catch (e) { mk.disabled = false; err(e); }
    };
    var dl = $('#epdl'); if (dl) dl.onclick = function () { download(p.episode.url, 'episode-' + p.project_id); };
    $$('.scene').forEach(function (card) {
      var n = Number(card.getAttribute('data-n'));
      var s = (p.scenes || []).filter(function (x) { return x.number === n; })[0];
      card.onclick = async function (e) {
        var lb = e.target.closest('[data-line]');
        if (lb) { stopAudio(); var l = s.voice_lines[Number(lb.getAttribute('data-line'))]; if (l && l.url) playUrl(l.url, lb); return; }
        if (e.target.closest('[data-stop]')) return stopAudio();
        if (e.target.closest('[data-playall]')) {
          stopAudio(); CT.queue = true;
          var btns = $$('[data-line]', card);
          for (var i = 0; i < s.voice_lines.length; i++) {
            if (!CT.queue) break;
            if (s.voice_lines[i].url) await playUrl(s.voice_lines[i].url, btns[i]);
            await new Promise(function (r) { setTimeout(r, 250); });
          }
          CT.queue = false; return;
        }
        var ab = e.target.closest('[data-a]'); if (!ab) return;
        var a = ab.getAttribute('data-a');
        if (a === 'dl') return download(s.image_url, 'scene-' + n);
        if (a === 'voice') {
          if (p.voice_cost && credits() < p.voice_cost) return outOfCredits(p.voice_cost);
          CT.voicing[n] = true; drawStory(true);
          try { await api('/v1/cartoon/projects/' + p.project_id + '/scenes/' + n + '/voice', { method: 'POST', timeout: 150000 }); CT.project = await api('/v1/cartoon/projects/' + p.project_id); refreshWallet(); }
          catch (e2) { handleCreateError(e2, p.voice_cost || 0); }
          delete CT.voicing[n]; drawStory(true); return;
        }
        var need = a === 'draw' ? costOf('image:standard', 10) : costOf('video:5s', 70);
        if (need > credits()) return outOfCredits(need);
        CT.starting[n] = true; drawStory(true);
        try {
          await api('/v1/cartoon/projects/' + p.project_id + '/scenes/' + n + '/' + (a === 'draw' ? 'image' : 'video'), { method: 'POST', idem: uid(), body: a === 'draw' ? undefined : { with_audio: false } });
          CT.project = await api('/v1/cartoon/projects/' + p.project_id); refreshWallet();
        } catch (e3) { handleCreateError(e3, need); }
        delete CT.starting[n]; drawStory(true);
      };
    });
  }

  // ---------------------------------------------------------------- my creations
  var CR = { items: [], filter: 'all', loading: false, end: false };
  function pageCreations() {
    $('#main').innerHTML = '<div class="page"><div class="page-head"><div><h1>My Creations</h1><p>Everything you make is saved here privately. Only you can see it.</p></div><span class="sp"></span><a class="btn grad" href="#/image">' + I.spark + 'Create new</a></div>' +
      '<div class="tabs" id="crtabs">' + [['all', 'All'], ['image', 'Pictures'], ['video', 'Videos'], ['fav', 'Favorites']].map(function (t) {
        return '<button data-f="' + t[0] + '" class="' + (CR.filter === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<section class="gallery big" id="crgrid"></section><div class="center" style="margin-top:22px" id="crmore"></div></div>';
    $('#crtabs').onclick = function (e) {
      var b = e.target.closest('[data-f]'); if (!b) return;
      var f = b.getAttribute('data-f');
      var reload = (f === 'fav') !== (CR.filter === 'fav');
      CR.filter = f;
      $$('#crtabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
      if (reload) loadCreations(true); else drawCreations();
    };
    if (!CR.items.length || CR.stale) loadCreations(true); else drawCreations();
  }
  async function loadCreations(reset) {
    if (CR.loading) return;
    CR.loading = true; CR.stale = false;
    if (reset) { CR.items = []; CR.end = false; drawCreations(); }
    try {
      var before = CR.items.length ? CR.items[CR.items.length - 1].created_at : null;
      var r = await api('/v1/generations', { query: { limit: 40, before: before, favorites: CR.filter === 'fav' ? 'true' : null } });
      var page = r.items || [];
      CR.items = CR.items.concat(page);
      CR.end = page.length < 40;
      page.forEach(function (g) { if (g.status !== 'completed' && g.status !== 'failed') poll(g); });
    } catch (e) { err(e); }
    CR.loading = false;
    drawCreations();
  }
  function drawCreations() {
    var grid = $('#crgrid');
    if (!grid) return;
    var list = CR.items.filter(function (g) {
      if (CR.filter === 'image') return g.generation_type !== 'video';
      if (CR.filter === 'video') return g.generation_type === 'video';
      return true;
    });
    if (!list.length) grid.innerHTML = CR.loading ? '<div class="blank" style="grid-column:1/-1"><div class="spinner"></div>Loading…</div>'
      : '<div class="blank" style="grid-column:1/-1">Nothing here yet. <a href="#/image">Create something →</a></div>';
    else grid.innerHTML = list.map(tileHtml).join('');
    bindTiles();
    var more = $('#crmore');
    more.innerHTML = CR.end || !CR.items.length ? '' : '<button class="btn" id="loadmore"' + (CR.loading ? ' disabled' : '') + '>' + (CR.loading ? 'Loading…' : 'Load more') + '</button>';
    var lm = $('#loadmore'); if (lm) lm.onclick = function () { loadCreations(false); };
  }

  // ---------------------------------------------------------------- plans & credits
  // ---------------------------------------------------------------- web payments (RevenueCat Web Billing, paid through Stripe)
  // The website only opens the checkout. Credits are added by our server when RevenueCat confirms the payment
  // (the same webhook as Google Play), so the page can never give itself credits.
  var RC = { inst: null, pkgs: null, info: null, loading: null };
  function rcReady() { return !!(C.rcWebKey && window.Purchases && window.Purchases.Purchases); }
  async function rcLoad() {
    if (!rcReady()) return null;
    if (RC.loading) return RC.loading;
    RC.loading = (async function () {
      var P = window.Purchases.Purchases;
      if (!RC.inst) {
        RC.inst = P.isConfigured && P.isConfigured() ? P.getSharedInstance() : P.configure({ apiKey: C.rcWebKey, appUserId: S.me.profile.user_id });
      }
      var o = await RC.inst.getOfferings();
      RC.pkgs = {};
      var cur = o.current || (o.all && o.all['default']);
      (cur ? cur.availablePackages : []).forEach(function (pk) { RC.pkgs[pk.webBillingProduct.identifier] = pk; RC.pkgs[pk.identifier] = pk; });
      try { RC.info = await RC.inst.getCustomerInfo(); } catch (e) { RC.info = null; }
      return RC.pkgs;
    })();
    try { return await RC.loading; } catch (e) { RC.loading = null; throw e; }
  }
  function rcPrice(productId) {
    var pk = RC.pkgs && RC.pkgs[productId];
    if (!pk) return null;
    var p = pk.webBillingProduct, opt = p.defaultSubscriptionOption, intro = opt && opt.introPrice;
    return { price: p.price.formattedPrice, intro: intro && intro.price ? intro.price.formattedPrice : null };
  }
  async function rcBuy(productId, btn) {
    var pk = RC.pkgs && RC.pkgs[productId];
    if (!pk) return toast('This product is not available right now. Please try again later.', true);
    var before = credits();
    btn.disabled = true;
    try {
      await RC.inst.purchase({ rcPackage: pk, customerEmail: S.me.profile.email || undefined });
    } catch (e) {
      btn.disabled = false;
      var EC = window.Purchases.ErrorCode || {};
      if (e && e.errorCode === EC.UserCancelledError) return;
      return err({ message: (e && e.message) || 'The payment did not go through.' });
    }
    // Paid: wait for our server to add the credits (usually a few seconds).
    var m = modal('Thank you!', '<div class="center"><div class="spinner"></div><p>Payment received. Adding your credits…</p></div>');
    for (var i = 0; i < 30; i++) {
      await new Promise(function (r) { setTimeout(r, 2000); });
      await refreshWallet();
      if (credits() > before) break;
    }
    m.close();
    btn.disabled = false;
    RC.loading = null;
    if (credits() > before) toast('Done! You now have ' + fmt(credits()) + ' credits.');
    else toast('Payment received. Your credits will appear in a minute — refresh the page if needed.');
    if (route().name === 'credits') pageCredits();
  }

  function pageCredits() {
    var plans = S.cat.plans || [], packs = S.cat.credit_packs || [], cur = planName(), w = S.me.wallet, sub = S.me.subscription || {};
    var costRows = [['image:standard', 'Picture'], ['image:hd', 'HD picture'], ['image:edit', 'Photo edit'], ['image:remove_bg', 'Remove background'],
      ['video:5s', '5-second video'], ['video:5s_audio', '5-second video with sound'], ['video:10s', '10-second video'], ['video:10s_audio', '10-second video with sound']]
      .filter(function (r) { return S.costs[r[0]] != null; });
    var webPay = rcReady();
    var test = webPay && /^rcb_sb_/.test(C.rcWebKey);
    var manage = RC.info && RC.info.managementURL;
    function planProduct(p) { return p.store_product_id || ('pp_' + p.plan_id + '_monthly'); }
    function priceHtml(productId, fallback, monthly) {
      var rp = rcPrice(productId);
      var main = rp ? rp.price : fallback;
      return '<div class="p">' + esc(main) + (monthly ? '<span>/month</span>' : '') + '</div>' +
        (rp && rp.intro && planName() === 'free' ? '<div class="introtag">' + esc(rp.intro) + ' first month · 30% off</div>' : '');
    }
    $('#main').innerHTML = '<div class="page">' +
      '<div class="page-head"><div><h1>Plans & Credits</h1><p>One credit balance for everything, on the web and on your phone.</p></div></div>' +
      '<section class="hello" style="grid-template-columns:360px 1fr"><div class="wallet"><div class="wplan">' + esc(cap(cur)) + ' plan</div><div class="num" data-credits>' + fmt(credits()) + '</div><div>credits</div>' +
        '<div class="split">' + fmt(w.plan_credits) + ' plan credits · ' + fmt(w.bonus_credits) + ' bonus credits</div>' +
        (sub.renewal_date ? '<div class="split" style="margin-top:6px">' + (sub.status === 'canceled' ? 'Ends ' : 'Renews ') + esc(new Date(sub.renewal_date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })) + '</div>' : '') +
        (manage ? '<a class="btn" href="' + esc(manage) + '" target="_blank" rel="noopener">Manage or cancel</a>' : '') + '</div>' +
        '<div class="panel pad"><h3 style="margin-bottom:10px">What things cost</h3><table class="costs">' + costRows.map(function (r) { return '<tr><td>' + r[1] + '</td><td>' + fmt(S.costs[r[0]]) + ' credits</td></tr>'; }).join('') +
        '</table><p class="small muted" style="margin:12px 0 0">Plan credits renew every month. Bonus credits (welcome gift, packs, refunds) never expire. Social packs and short-story voices are free with daily limits. Failed creations are always refunded.</p></div></section>' +
      (test ? '<div class="notice warn" style="margin-bottom:22px"><b>Test mode:</b> no real money is charged. Pay with the test card <b>4242 4242 4242 4242</b>, any future date (e.g. 12/34), any 3 digits.</div>' : '') +
      (webPay ? '' : '<div class="notice info" style="margin-bottom:22px">Card payments are not available right now. You can buy plans and credit packs in the PromptPearl app on Android — your credits show up here right away.</div>') +
      '<div class="section-h"><h2>Monthly plans</h2>' + (webPay ? '<span class="muted small">Secure card payment · cancel anytime</span>' : '') + '</div><section class="plans">' + plans.map(function (p) {
        var feats = Array.isArray(p.features) ? p.features : [];
        var isCur = p.plan_id === cur, pid = planProduct(p);
        return '<div class="plan' + (isCur ? ' cur' : '') + '">' + (isCur ? '<span class="now">Your plan</span>' : '') + '<h3>' + esc(p.display_name) + '</h3>' +
          (p.plan_id === 'free' ? '<div class="p">$0</div>' : priceHtml(pid, '$' + Number(p.monthly_price_usd || 0).toFixed(2), true)) +
          '<div class="c">' + fmt(p.credits) + ' credits' + (p.plan_id === 'free' ? ' to start' : ' every month') + '</div>' +
          '<ul>' + feats.filter(function (f) { return !/Google Play|welcome credits/i.test(f); }).map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' +
          (isCur ? '<button class="btn block" disabled>Current plan</button>' : p.plan_id === 'free' ? '' : '<button class="btn block grad" data-buy="' + esc(pid) + '" data-kind="plan">Get ' + esc(p.display_name) + '</button>') + '</div>';
      }).join('') + '</section>' +
      (packs.length ? '<div class="section-h"><h2>Credit packs</h2><span class="muted small">One-time. Never expire.</span></div><section class="packs">' + packs.map(function (k) {
        return '<div class="plan"><h3>' + esc(k.display_name) + (k.badge ? ' <span class="tag wait">' + esc(k.badge) + '</span>' : '') + '</h3>' + priceHtml(k.pack_id, '$' + Number(k.price_usd).toFixed(2), false) +
          '<div class="c">' + fmt(k.credits) + ' credits</div><ul></ul><button class="btn block" data-buy="' + esc(k.pack_id) + '" data-kind="pack">Buy pack</button></div>';
      }).join('') + '</section>' : '') +
      '<p class="small muted" style="margin-top:22px">Plans renew monthly until you cancel. Plans bought on the website are managed here ("Manage or cancel"); plans bought in the Android app are managed in Google Play → Payments & subscriptions. <a href="' + C.site + '/subscriptions.html" target="_blank" rel="noopener">Subscriptions & Refunds</a></p>' +
      '</div>';
    $$('[data-buy]').forEach(function (b) {
      b.onclick = async function () {
        if (!webPay) {
          return modal('Buy in the app for now', '<p>Card payments on the website are not available right now. Buy plans and credit packs in the <b>PromptPearl app on Android</b> with the same account — your credits appear here instantly.</p>',
            '<button class="btn" data-close>OK</button><a class="btn grad" href="' + C.site + '/get.html" target="_blank" rel="noopener">Get the app</a>');
        }
        var pid = b.getAttribute('data-buy');
        if (b.getAttribute('data-kind') === 'plan' && cur !== 'free') {
          var m = modal('You already have a plan', '<p>You are on the <b>' + esc(cap(cur)) + '</b> plan. Buying another plan starts a second monthly payment. To change plans, cancel the current one first' +
            (manage ? ' with "Manage or cancel"' : ' in Google Play') + ', or buy a one-time credit pack instead.</p>',
            '<button class="btn" data-close>Cancel</button><button class="btn grad" id="anyway">Buy anyway</button>');
          m.el.querySelector('#anyway').onclick = function () { m.close(); go2(); };
          return;
        }
        go2();
        async function go2() {
          try { if (!RC.pkgs) { b.disabled = true; await rcLoad(); } } catch (e) { b.disabled = false; return err({ message: 'Checkout could not load. Please try again.' }); }
          rcBuy(pid, b);
        }
      };
    });
    if (webPay && !RC.pkgs && !RC.loading) {
      rcLoad().then(function () { if (route().name === 'credits') pageCredits(); }).catch(function () { /* prices from our catalog stay */ });
    }
  }

  // ---------------------------------------------------------------- profile
  function pageProfile() {
    var p = S.me.profile;
    $('#main').innerHTML = '<div class="page narrow"><div class="page-head"><div><h1>Profile & settings</h1><p>Your account works on the web and in the phone app.</p></div></div>' +
      '<div class="panel pad" style="margin-bottom:18px"><h3 style="margin-bottom:16px">Your details</h3>' +
        '<div class="field"><label for="fn">Name</label><div class="row"><input class="input" id="fn" maxlength="80" value="' + esc(p.full_name || '') + '"><button class="btn" id="savename">Save</button></div></div>' +
        '<div class="field"><span class="label">Email</span><div>' + esc(p.email || '') + '</div></div>' +
        '<div class="field" style="margin:0"><span class="label">Plan</span><div>' + esc(cap(planName())) + ' · <a href="#/credits">Plans & credits</a></div></div></div>' +
      '<div class="panel pad" style="margin-bottom:18px"><h3 style="margin-bottom:12px">Password</h3><div class="row"><input class="input" id="np" type="password" minlength="8" placeholder="New password (8+ characters)" autocomplete="new-password"><button class="btn" id="savepw">Change password</button></div></div>' +
      '<div class="panel pad" style="margin-bottom:18px"><h3 style="margin-bottom:12px">Help & your data</h3><div class="row wrap">' +
        '<button class="btn" id="help2">Help & support</button><button class="btn" id="export">' + I.download + 'Download my data</button><button class="btn" id="so2">Sign out</button></div>' +
        '<p class="small muted" style="margin:14px 0 0"><a href="' + C.site + '/terms.html" target="_blank" rel="noopener">Terms</a> · <a href="' + C.site + '/privacy.html" target="_blank" rel="noopener">Privacy Policy</a> · <a href="' + C.site + '/content-policy.html" target="_blank" rel="noopener">Content Policy</a> · <a href="' + C.site + '/subscriptions.html" target="_blank" rel="noopener">Subscriptions & Refunds</a></p></div>' +
      '<div class="panel pad" style="border-color:#f5c2c2"><h3 style="margin-bottom:8px;color:var(--bad)">Delete account</h3><p class="muted" style="margin:0 0 14px">Deletes your account, credits and every creation for good. Cancel any Google Play subscription first.</p><button class="btn danger" id="delacc">Delete my account</button></div>' +
      '</div>';
    $('#savename').onclick = async function () {
      var n = $('#fn').value.trim();
      if (!n) return toast('Please enter your name.', true);
      var r = await sb.from('users').update({ full_name: n }).eq('user_id', p.user_id);
      if (r.error) return err(r.error);
      p.full_name = n; toast('Saved'); renderShell(route());
    };
    $('#savepw').onclick = async function () {
      var v = $('#np').value;
      if (v.length < 8) return toast('Use at least 8 characters.', true);
      var r = await sb.auth.updateUser({ password: v });
      if (r.error) return err(r.error);
      $('#np').value = ''; toast('Password changed');
    };
    $('#help2').onclick = helpModal;
    $('#so2').onclick = signOut;
    $('#export').onclick = async function () {
      try {
        var data = await api('/v1/account/export');
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        a.download = 'promptpearl-my-data.json'; document.body.appendChild(a); a.click(); a.remove();
      } catch (e) { err(e); }
    };
    $('#delacc').onclick = function () {
      var m = modal('Delete your account?', '<p>This deletes your account, credits and all creations. It cannot be undone.</p><div class="field"><label for="dc">Type DELETE to confirm</label><input class="input" id="dc" autocomplete="off"></div>',
        '<button class="btn" data-close>Cancel</button><button class="btn danger" id="yes">Delete forever</button>');
      m.el.querySelector('#yes').onclick = async function () {
        if (m.el.querySelector('#dc').value !== 'DELETE') return toast('Type DELETE in capital letters.', true);
        try { await api('/v1/account/delete', { method: 'POST', body: { confirm: 'DELETE' } }); m.close(); await signOut(); toast('Your account was deleted.'); }
        catch (e) { err(e); }
      };
    };
  }

  // ---------------------------------------------------------------- sign in / sign up
  function authFrame(inner) {
    $('#app').innerHTML = '<div class="auth"><div class="auth-art"><div class="mosaic">' +
      ['panda_bamboo', 'cat_space', 'bus_wave', 'fox_explorer', 'ocean', 'kite_run', 'puppy_pond', 'tree', 'fox_astronaut', 'cat_street', 'bus_sing', 'kite'].map(function (p) { return '<img src="img/' + p + '.jpg" alt="">'; }).join('') +
      '</div><a class="logo" href="' + C.site + '/"><img src="img/favicon.png" alt="">PromptPearl AI</a>' +
      '<div><h2>Your imagination. Powered by AI.</h2><p>Pictures, videos, photo edits and social posts — right here in your browser, with the same account as the phone app.</p></div>' +
      '<p class="small" style="opacity:.6">© 2026 PrimeEdge Solutions LLC</p></div>' +
      '<div class="auth-form"><div class="auth-box">' + inner + '</div></div></div>';
  }
  function googleButton() {
    return '<button type="button" class="btn lg block gbtn" id="google"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h6a5.1 5.1 0 0 1-2.2 3.4v2.8h3.6c2.1-2 3.2-4.9 3.2-8.2z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4z"/></svg>Continue with Google</button><div class="or"><span>or with email</span></div>';
  }
  function bindGoogle() {
    var b = $('#google'); if (!b) return;
    b.onclick = async function () {
      b.disabled = true;
      var r = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: APP_URL } });
      if (r.error) { b.disabled = false; err(r.error); }
    };
  }
  function renderAuth(name) {
    if (name === 'signup') {
      authFrame('<h1>Create your account</h1><p>Start with <b>100 free credits</b>. No card needed.</p>' +
        googleButton() +
        '<form id="f"><div class="field"><label for="n">Your name</label><input class="input" id="n" required maxlength="80" autocomplete="name"></div>' +
        '<div class="field"><label for="e">Email</label><input class="input" id="e" type="email" required autocomplete="email"></div>' +
        '<div class="field"><label for="p">Password</label><input class="input" id="p" type="password" required minlength="8" autocomplete="new-password"><div class="hint">At least 8 characters</div></div>' +
        '<button class="btn grad lg block" id="b">Create account</button></form>' +
        '<div id="msg"></div><div class="auth-alt">Already have an account? <a href="#/login">Sign in</a></div>');
      bindGoogle();
      $('#f').onsubmit = async function (ev) {
        ev.preventDefault();
        var b = $('#b'); b.disabled = true;
        var r = await sb.auth.signUp({ email: $('#e').value.trim(), password: $('#p').value,
          options: { data: { full_name: $('#n').value.trim() }, emailRedirectTo: APP_URL } });
        b.disabled = false;
        if (r.error) return err(r.error);
        if (!r.data.session) $('#msg').innerHTML = '<div class="notice ok" style="margin-top:16px">Almost done! We sent a link to <b>' + esc($('#e').value.trim()) + '</b>. Open it to confirm your email, then sign in.</div>';
      };
      return;
    }
    if (name === 'reset') {
      authFrame('<h1>Reset your password</h1><p>We will email you a link to choose a new password.</p>' +
        '<form id="f"><div class="field"><label for="e">Email</label><input class="input" id="e" type="email" required autocomplete="email"></div>' +
        '<button class="btn primary lg block" id="b">Send link</button></form><div id="msg"></div><div class="auth-alt"><a href="#/login">Back to sign in</a></div>');
      $('#f').onsubmit = async function (ev) {
        ev.preventDefault();
        var r = await sb.auth.resetPasswordForEmail($('#e').value.trim(), { redirectTo: APP_URL });
        if (r.error) return err(r.error);
        $('#msg').innerHTML = '<div class="notice ok" style="margin-top:16px">Check your email for the link.</div>';
      };
      return;
    }
    authFrame('<h1>Welcome back</h1><p>Sign in to your PromptPearl account.</p>' +
      googleButton() +
      '<form id="f"><div class="field"><label for="e">Email</label><input class="input" id="e" type="email" required autocomplete="email"></div>' +
      '<div class="field"><label for="p">Password</label><input class="input" id="p" type="password" required autocomplete="current-password"><div class="hint"><a href="#/reset">Forgot your password?</a></div></div>' +
      '<button class="btn grad lg block" id="b">Sign in</button></form>' +
      '<div class="auth-alt">New to PromptPearl? <a href="#/signup">Create a free account</a></div>');
    bindGoogle();
    $('#f').onsubmit = async function (ev) {
      ev.preventDefault();
      var b = $('#b'); b.disabled = true; b.textContent = 'Signing in…';
      var r = await sb.auth.signInWithPassword({ email: $('#e').value.trim(), password: $('#p').value });
      if (r.error) { b.disabled = false; b.textContent = 'Sign in'; return err({ message: /invalid/i.test(r.error.message) ? 'Wrong email or password.' : r.error.message }); }
      go('#/');
    };
  }
  function renderNewPassword() {
    authFrame('<h1>Choose a new password</h1><p>Then you are signed in.</p><form id="f"><div class="field"><label for="p">New password</label><input class="input" id="p" type="password" required minlength="8" autocomplete="new-password"></div><button class="btn primary lg block">Save password</button></form>');
    $('#f').onsubmit = async function (ev) {
      ev.preventDefault();
      var r = await sb.auth.updateUser({ password: $('#p').value });
      if (r.error) return err(r.error);
      S.recovering = false; toast('Password saved'); go('#/'); render();
    };
  }
  function renderConsent() {
    authFrame('<h1>One last step</h1><p>PromptPearl AI is for adults. Please confirm to continue.</p>' +
      '<label class="check" style="margin-bottom:14px"><input type="checkbox" id="a">I am 18 years or older.</label>' +
      '<label class="check" style="margin-bottom:22px"><input type="checkbox" id="t"><span>I agree to the <a href="' + C.site + '/terms.html" target="_blank" rel="noopener">Terms</a>, <a href="' + C.site + '/privacy.html" target="_blank" rel="noopener">Privacy Policy</a> and <a href="' + C.site + '/content-policy.html" target="_blank" rel="noopener">Content Policy</a>.</span></label>' +
      '<button class="btn grad lg block" id="b" disabled>Continue</button><div class="auth-alt"><a href="#" id="out">Sign out</a></div>');
    function upd() { $('#b').disabled = !($('#a').checked && $('#t').checked); }
    $('#a').onchange = upd; $('#t').onchange = upd;
    $('#out').onclick = function (e) { e.preventDefault(); signOut(); };
    $('#b').onclick = async function () {
      var now = new Date().toISOString();
      var r = await sb.from('users').update({ age_confirmed_at: now, terms_accepted_at: now }).eq('user_id', S.me.profile.user_id);
      if (r.error) return err(r.error);
      S.me.profile.age_confirmed_at = now; render();
    };
  }
  async function signOut() {
    closeMenu();
    await sb.auth.signOut();
    S.me = null; S.recent = []; CR.items = [];
    ['image', 'video', 'photo'].forEach(function (k) { F[k].items = []; F[k].cur = null; });
    F.social.history = null; F.social.pack = null;
    go('#/login');
  }

  // ---------------------------------------------------------------- start
  sb.auth.onAuthStateChange(function (event, session) {
    var had = !!S.session;
    S.session = session;
    if (event === 'PASSWORD_RECOVERY') { S.recovering = true; render(); return; }
    if (event === 'SIGNED_OUT') { S.me = null; render(); return; }
    if (event === 'SIGNED_IN' && !had) {
      if (/access_token=/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/');
      S.me = null; render();
    }
  });
  window.addEventListener('hashchange', render);
  sb.auth.getSession().then(function (r) {
    S.session = r.data.session;
    if (S.session && /access_token=/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/');
    render();
  });
})();
