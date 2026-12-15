const sb = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {auth:{experimental:{passkey:true}}});
const PK_OK = !!(window.PublicKeyCredential && sb.auth.passkey);
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TYPES = {brand:'Brand', tasting:'Tasting room', ecom:'Ecommerce'};
const PAGE = 50;
const S = {user:null, ads:[], brands:[], parents:[], bmap:{}, pmap:{}, members:new Map(), group:true, mode:'table', tags:[], grades:{}, utags:{}, watch:new Set(), views:[], sel:null,
  view:'library', page:0, sort:{k:'date', dir:-1}, f:{q:'',region:'',parent:'',brand:'',type:'',tag:'',ai:'',my:'',watch:false,status:''}, urls:{}};
const EMPTY_F = () => ({q:'',region:'',parent:'',brand:'',type:'',tag:'',ai:'',my:'',watch:false,status:''});

// ---------- beta usage tracking ----------
// Targets for the admin "Beta usage" panel. Edit these numbers to change what counts as green / amber / red.
const USAGE_TARGETS = {
  activationViews: 10,   // ad detail views within 48 hours of the invite (pass/fail)
  activeDays: 2,         // distinct days with a session in the last 14 days
  adViewsPerWeek: 15,    // ad detail views in the last 7 days
  filtersPerWeek: 3,     // filters or searches applied in the last 7 days
  gradesPerWeek: 1,      // grades saved in the last 7 days
  engagedMin: 3,         // "engaged" = hits at least this many of the 4 weekly targets above (activeDays, views, filters, grades)
  greenDays: 7,          // last seen within this many days = green
  amberDays: 14          // within this many days = amber, longer (or never) = red
};
const usageQ = []; let usageTimer = null;
function track(event, o = {}){
  if (!S.user) return;
  usageQ.push({user_id: S.user.id, event, ad_id: o.ad_id || null, brand_id: o.brand_id || null, meta: o.meta || {}});
  if (usageQ.length >= 20) return flushUsage();
  clearTimeout(usageTimer); usageTimer = setTimeout(flushUsage, 4000);
}
function flushUsage(){
  clearTimeout(usageTimer); if (!usageQ.length) return;
  const rows = usageQ.splice(0, usageQ.length);
  sb.from('usage_events').insert(rows).then(r => { if (r?.error) console.warn('usage log failed', r.error.message); }, () => {});   // never let logging break the app
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushUsage(); });
window.addEventListener('pagehide', flushUsage);
function trackSession(){   // one "session" per browser tab per 30 minutes
  try { const t = +sessionStorage.getItem('lastSession') || 0; if (Date.now() - t < 30*60*1000) return; sessionStorage.setItem('lastSession', Date.now()); } catch(e){}
  track('session');
}

// ---------- helpers ----------
const starsOf = m => m >= 4.5 ? 5 : m >= 3.75 ? 4 : m >= 2.75 ? 3 : m >= 2 ? 2 : 1;
const starHtml = n => n ? `<span class="stars" role="img" aria-label="${n} of 5 stars">${'★'.repeat(n)}<span class="off">${'★'.repeat(5-n)}</span></span>` : '<span class="muted" aria-label="Not graded">–</span>';
const typePills = a => (a.ad_types||[]).map(t => `<span class="pill t-${t}">${esc(TYPES[t]||t)}</span>`).join('');
const lastSeen = a => (a.seen_dates||[]).slice(-1)[0] || a.start_date || '';
function bn(id){ return `<span class="bn"><span class="brandname">${esc(brandName(id))}</span></span>`; }
const fmtDate = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric'}) : '–';
const userInitials = e => { const p = String(e||'?').split('@')[0].split(/[._-]+/).filter(Boolean); return ((p[0]||'?')[0] + (p[1]?.[0] || p[0]?.[1] || '')).toUpperCase(); };
const theme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
function setTheme(t){ document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch(e){} }
const hl = a => (a.headline||'').trim() || (a.body||'').trim().split(/\n/)[0].slice(0,90) || '(no copy)';
const brandName = id => S.bmap[id]?.name || '';
const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// independent = the parent company is just the winery itself (one brand, same or near-same name)
function isIndependent(pid){
  const p = S.pmap[pid]; if (!p) return false;
  const bs = S.brands.filter(b => b.parent_id === pid); if (bs.length !== 1) return false;
  const a = norm(p.name), b = norm(bs[0].name); return a === b || a.startsWith(b) || b.startsWith(a);
}
const parentLabel = bid => { const pid = S.bmap[bid]?.parent_id; return !pid ? 'Independent' : isIndependent(pid) ? 'Independent' : (S.pmap[pid]?.name || ''); };
const REGIONS = ['Napa Valley','Sonoma County','Other California','Oregon','Washington','Other US','International','Non-winery'];
const regionOf = bid => S.bmap[bid]?.region_group || 'Unassigned';
const parentName = bid => S.pmap[S.bmap[bid]?.parent_id]?.name || '';
const firstSeen = a => [...(a.seen_dates||[]), a.start_date].filter(Boolean).sort()[0] || '';
const daysRun = a => { const st = a.start_date || firstSeen(a); if (!st) return null;
  const en = a.status === 'Active' ? new Date() : new Date(a.end_date || lastSeen(a) || st); return Math.max(0, Math.round((en - new Date(st)) / 864e5)); };
function promoOf(a){
  const t = `${a.offer||''} ${a.headline||''} ${a.body||''}`, out = [];
  let m = t.match(/(\d{1,2})\s?%\s*off/i) || t.match(/save\s+(\d{1,2})\s?%/i); if (m) out.push(m[1] + '% off');
  m = t.match(/\$\s?(\d+)\s*off/i); if (m) out.push('$' + m[1] + ' off');
  if (/free shipping|ships free/i.test(t)) out.push('Free shipping');
  if (/buy \d+.*(get|save)|case discount/i.test(t)) out.push('Volume deal');
  if (!out.length && (a.tags||[]).includes('Sale / discount')) out.push('Sale');
  return out;
}
const promoPills = a => promoOf(a).map(p => `<span class="pill promo">${esc(p)}</span>`).join('');
const norm = x => String(x||'').toLowerCase().replace(/\s+/g,' ').trim();
const groupKey = a => [a.brand_id, norm(a.headline), norm(a.body).slice(0,120)].join('|');
function visibleRows(){
  const rows = filtered(); S.members = new Map();
  if (!S.group) return rows;
  const byKey = new Map(), out = [];
  for (const a of rows) { const k = groupKey(a); if (!norm(a.headline) && !norm(a.body)) { out.push(a); continue; }
    if (byKey.has(k)) { byKey.get(k).push(a); } else { const arr = [a]; byKey.set(k, arr); S.members.set(a.id, arr); out.push(a); } }
  return out;
}
function fail(el, e){ el.textContent = e.message || String(e); }

// ---------- auth + MFA gate ----------
async function boot(){
  const {data:{session}} = await sb.auth.getSession();
  if (!session) return authScreen();
  const {data:aal} = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal.currentLevel === 'aal2') { S.user = session.user; return startApp(); }
  // A passkey sign-in is aal1 at Supabase but counts as two-factor in our database rules (see migration 005); ask the database.
  const {data:ok} = await sb.rpc('is_aal2'); if (ok === true) { S.user = session.user; return startApp(); }
  if (aal.nextLevel === 'aal2') return challengeScreen();
  return enrollScreen(true);
}
function bindOut(){ const b = document.getElementById('out'); if (b) b.onclick = async () => { await sb.auth.signOut(); boot(); }; }
function shell(inner){ $app.innerHTML = `<div class="authwrap"><div class="auth"><h1>Wine Ad Tracker</h1>${inner}</div></div>`; }
function authScreen(mode='in'){
  shell(`<div class="muted">${mode==='in'?'Sign in to your account':mode==='up'?'Create your account (invite only)':'Reset your password'}</div>
  <form id="f"><input type="email" id="em" placeholder="Email" aria-label="Email" required autocomplete="email">
  ${mode==='reset'?'':'<input type="password" id="pw" placeholder="Password (min 10 characters)" aria-label="Password, at least 10 characters" minlength="10" required autocomplete="'+(mode==='in'?'current':'new')+'-password">'}
  <button class="primary">${mode==='in'?'Sign in':mode==='up'?'Create account':'Send reset link'}</button><div class="err" id="err" role="alert"></div></form>
  ${mode==='in'&&PK_OK?'<button type="button" id="pk" style="width:100%;margin-top:8px">Sign in with a passkey</button>':''}
  <div class="small">${mode==='in'?'<button class="link" id="a1">Create account</button> · <button class="link" id="a2">Forgot password?</button>':'<button class="link" id="a1">Back to sign in</button>'}</div>
  ${mode==='up'?'<ol class="steps small muted"><li>Use the exact email you were invited with.</li><li>Choose a password of 10 or more characters.</li><li>Next, scan a QR code with an authenticator app (Google Authenticator, 1Password or Authy), unless your invite says 2FA is off.</li></ol>':''}
  <div class="small helpline">${mode==='in'?'New to the beta? ':'Need help? '}<a href="help.html" target="_blank" rel="noopener">How sign-up works and FAQ<span class="sr-only"> (opens in a new window)</span></a></div>`);
  document.getElementById('a1').onclick = () => authScreen(mode==='in'?'up':'in');
  if (mode==='in') document.getElementById('a2').onclick = () => authScreen('reset');
  const pkb = document.getElementById('pk');
  if (pkb) pkb.onclick = async () => { const err = document.getElementById('err'); err.textContent = '';
    const {error} = await sb.auth.signInWithPasskey();
    if (error) return err.textContent = /cancel|abort|NotAllowed/i.test(error.message||error.name||'') ? 'Passkey sign-in was cancelled.' : error.message;
    boot(); };   // boot() asks for the authenticator code unless this is an approved passkey
  document.getElementById('f').onsubmit = async ev => {
    ev.preventDefault(); const err = document.getElementById('err'); err.textContent = '';
    const email = em.value.trim().toLowerCase(), password = document.getElementById('pw')?.value;
    let r;
    if (mode==='in') r = await sb.auth.signInWithPassword({email, password});
    else if (mode==='up') { r = await sb.auth.signUp({email, password, options:{emailRedirectTo: location.href.split('#')[0]}}); if (!r.error) {
      if (r.data?.session) return boot();   // email confirmation is off: go straight on to the 2FA setup
      shell('<p><b>Almost there</b></p><p class="small muted">If email confirmation is turned on, click the link we emailed you, then sign in. Otherwise you can sign in now.</p><button class="primary" id="bk">Go to sign in</button>');
      return document.getElementById('bk').addEventListener('click', () => authScreen('in')); } }
    else { r = await sb.auth.resetPasswordForEmail(email, {redirectTo: location.href.split('#')[0]}); if (!r.error) return shell('<p>If that email has an account, a reset link is on its way.</p>'); }
    if (r.error) {
      if (mode==='up' && /database error saving new user/i.test(r.error.message)) err.textContent = 'This email has not been invited yet. Ask your account admin to add it, then try again.';
      else if (mode==='up' && /already registered|already exists/i.test(r.error.message)) err.textContent = 'This email already has an account. Go back to sign in, or use Forgot password.';
      else fail(err, r.error);
      return;
    }
    boot();
  };
}
// Supabase returns the QR as raw SVG markup (or sometimes a data URI); encode it so it is safe inside src="..."
const qrSrc = q => q.startsWith('data:') ? q.replace(/"/g, '%22') : 'data:image/svg+xml;utf8,' + encodeURIComponent(q);
async function enrollScreen(required){
  const {data:fs} = await sb.auth.mfa.listFactors();
  for (const f of fs?.all || []) if (f.factor_type==='totp' && f.status==='unverified') await sb.auth.mfa.unenroll({factorId:f.id});
  const {data, error} = await sb.auth.mfa.enroll({factorType:'totp', friendlyName:'Authenticator '+new Date().toISOString().slice(0,10)});
  if (error) return shell(`<div class="err">${esc(error.message)}</div>`);
  shell(`<p><b>Set up two-factor authentication</b></p><p class="small muted">Scan this code with Google Authenticator, 1Password or Authy, then enter the 6-digit code.${required?' 2FA is required for every account.':''}</p>
  <img class="qr" src="${qrSrc(data.totp.qr_code)}" alt="QR code to scan with your authenticator app"><div class="small muted">Can't scan? Secret: <code>${esc(data.totp.secret)}</code></div>
  <form id="f"><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" aria-label="6-digit authentication code" required autofocus><button class="primary">Verify</button><div class="err" id="err" role="alert"></div></form>
  <p class="small muted">Stuck? <a href="help.html#faq-2fa" target="_blank" rel="noopener">2FA help<span class="sr-only"> (opens in a new window)</span></a></p>
  ${required?'<button class="link" id="out">Sign out</button>':''}`);
  if (required) document.getElementById('out').onclick = async () => { await sb.auth.signOut(); boot(); };
  document.getElementById('f').onsubmit = async ev => {
    ev.preventDefault();
    const {data:ch, error:e1} = await sb.auth.mfa.challenge({factorId:data.id}); if (e1) return fail(err, e1);
    const {error:e2} = await sb.auth.mfa.verify({factorId:data.id, challengeId:ch.id, code:code.value.trim()}); if (e2) return fail(err, e2);
    boot();
  };
}
async function challengeScreen(){
  const {data:fs} = await sb.auth.mfa.listFactors();
  const f = fs.totp[0];
  shell(`<p><b>Two-factor code</b></p><p class="small muted">Enter the 6-digit code from your authenticator app.</p>
  <form id="f"><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" aria-label="6-digit authentication code" required autofocus><button class="primary">Verify</button><div class="err" id="err" role="alert"></div></form>
  <button class="link" id="out">Sign out</button><p class="small muted">Lost your device? Use a second enrolled device, or ask the account admin to reset your 2FA. <a href="help.html#faq-2fa" target="_blank" rel="noopener">More help<span class="sr-only"> (opens in a new window)</span></a></p>`);
  document.getElementById('out').onclick = async () => { await sb.auth.signOut(); boot(); };
  document.getElementById('f').onsubmit = async ev => {
    ev.preventDefault();
    const {data:ch, error:e1} = await sb.auth.mfa.challenge({factorId:f.id}); if (e1) return fail(err, e1);
    const {error:e2} = await sb.auth.mfa.verify({factorId:f.id, challengeId:ch.id, code:code.value.trim()}); if (e2) return fail(err, e2);
    boot();
  };
}
sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') recoveryScreen(); });
function recoveryScreen(){
  shell(`<p><b>Choose a new password</b></p><form id="f"><input type="password" id="pw" minlength="10" required placeholder="New password" aria-label="New password"><button class="primary">Save</button><div class="err" id="err" role="alert"></div></form>`);
  document.getElementById('f').onsubmit = async ev => { ev.preventDefault(); const {error} = await sb.auth.updateUser({password:pw.value}); if (error) return fail(err, error); boot(); };
}

// ---------- data ----------
async function fetchAll(table, select='*'){
  let out = [], from = 0;
  for (;;) { const {data, error} = await sb.from(table).select(select).range(from, from+999); if (error) throw error; out = out.concat(data); if (data.length < 1000) break; from += 1000; }
  return out;
}
async function loadData(){
  const [ads, brands, parents, tags, grades, utags, watch, views] = await Promise.all([fetchAll('ads'), fetchAll('brands'), fetchAll('parent_companies'), fetchAll('tags'), fetchAll('user_grades'), fetchAll('user_tags'), fetchAll('watchlist'), fetchAll('saved_views')]);
  S.ads = ads; S.brands = brands.sort((a,b)=>a.name.localeCompare(b.name)); S.parents = parents.sort((a,b)=>a.name.localeCompare(b.name));
  S.bmap = Object.fromEntries(S.brands.map(b => [b.id, b])); S.pmap = Object.fromEntries(S.parents.map(p => [p.id, p])); S.tags = tags.sort((a,b)=>a.sort-b.sort).map(t=>t.name);
  S.grades = Object.fromEntries(grades.map(g => [g.ad_id, g]));
  S.utags = {}; for (const t of utags) (S.utags[t.ad_id] ||= []).push(t.tag);
  S.watch = new Set(watch.map(w => w.brand_id)); S.views = views.sort((a,b)=>a.name.localeCompare(b.name));
}
async function startApp(){
  $app.innerHTML = '<div class="authwrap"><div class="auth"><div class="muted" role="status">Loading…</div></div></div>';
  const {data:prof} = await sb.from('profiles').select('*').eq('id', S.user.id).maybeSingle();
  S.profile = prof;
  if (!prof) return shell('<p><b>No access yet</b></p><p class="small muted">Your account is not on the invite list. Ask the account admin to invite this email.</p><button class="link" id="out">Sign out</button>') || bindOut();
  if (prof.disabled) return shell('<p><b>Access paused</b></p><p class="small muted">Your access has been turned off. Contact the account admin.</p><button class="link" id="out">Sign out</button>') || bindOut();
  try { await loadData(); } catch(e){ return shell(`<div class="err">${esc(e.message)}</div>`); }
  trackSession();
  render();
}

// ---------- filtering ----------
function filtered(){
  const f = S.f, q = f.q.toLowerCase();
  let r = S.ads.filter(a => {
    if (f.region && regionOf(a.brand_id) !== f.region) return false;
    if (f.parent && S.bmap[a.brand_id]?.parent_id !== f.parent) return false;
    if (f.brand && a.brand_id !== f.brand) return false;
    if (f.type && !(a.ad_types||[]).includes(f.type)) return false;
    if (f.tag && !(a.tags||[]).includes(f.tag) && !(S.utags[a.id]||[]).includes(f.tag)) return false;
    if (f.status && a.status !== f.status) return false;
    if (f.watch && !S.watch.has(a.brand_id)) return false;
    if (f.ai && (a.ai_stars||0) < +f.ai) return false;
    if (f.my === 'none' && S.grades[a.id]?.stars) return false;
    if (f.my && f.my !== 'none' && (S.grades[a.id]?.stars||0) < +f.my) return false;
    if (q && !`${a.headline} ${a.body} ${a.offer} ${a.wine_sku} ${a.notes} ${brandName(a.brand_id)} ${parentName(a.brand_id)}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const {k, dir} = S.sort;
  const val = a => k==='parent'?parentName(a.brand_id):k==='first'?firstSeen(a):k==='days'?(daysRun(a)??-1):k==='brand'?brandName(a.brand_id):k==='ai'?(a.ai_stars||0):k==='my'?(S.grades[a.id]?.stars||0):k==='headline'?(a.headline||''):lastSeen(a);
  return r.sort((a,b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * dir);
}
async function signUrls(ads){
  const need = [...new Set(ads.map(a => a.creative_paths?.[0]).filter(p => p && !S.urls[p]))];
  if (!need.length) return;
  const {data, error} = await sb.storage.from('creatives').createSignedUrls(need, 3600);
  if (error) { console.error('signed url error', error); return; }
  (data||[]).forEach(d => { if (d.signedUrl && !d.error) S.urls[d.path] = d.signedUrl; else console.warn('no image for', d.path, d.error); });
}
function paintImages(root){
  root.querySelectorAll('img[data-p]').forEach(img => {
    const u = S.urls[img.dataset.p];
    if (u && img.getAttribute('src') !== u) img.setAttribute('src', u);
    img.onerror = () => { if (img.dataset.retried) return; img.dataset.retried = '1'; delete S.urls[img.dataset.p];
      signUrls([{creative_paths:[img.dataset.p]}]).then(() => { const n = S.urls[img.dataset.p]; if (n) img.setAttribute('src', n); }); };
  });
}

// ---------- render ----------
function render(){
  const nav = [['library','Library'],['brands','Brands'],['dashboard','Dashboard']]; if (S.profile?.role === 'admin') nav.push(['admin','Admin']);
  const latest = S.ads.flatMap(a => a.seen_dates || []).sort().pop();
  const brandsWithAds = new Set(S.ads.map(a => a.brand_id)).size;
  $app.innerHTML = `<a class="skip" href="#body">Skip to content</a><header class="topbar"><h1 class="logo">Wine Ad Tracker<span class="beta">Beta</span></h1><nav aria-label="Main">${nav.map(([k,l])=>`<button data-v="${k}" class="${S.view===k?'on':''}" ${S.view===k?'aria-current="page"':''}>${l}</button>`).join('')}</nav><div class="spacer"></div>
    <span class="upd" title="Date of the most recent ad sighting">Last updated ${esc(fmtDate(latest))}</span>
    <button id="fb" class="tb" aria-haspopup="dialog">Send feedback</button>
    <button id="tt" aria-label="${theme()==='dark'?'Switch to light mode':'Switch to dark mode'}" title="Toggle dark mode">${theme()==='dark'?'☀':'☾'}</button>
    <button id="av" class="avatar" aria-label="Account menu for ${esc(S.user.email)}" aria-haspopup="menu" title="${esc(S.user.email)}">${esc(userInitials(S.user.email))}</button></header>
    <main id="body" tabindex="-1"></main>
    <footer class="foot" aria-label="Site footer"><a href="https://digitalmarketingwine.com" target="_blank" rel="noopener noreferrer">A DigitalMarketingWine.com project</a><span>·</span><span>${pl(S.ads.length,'ad','ads')} · ${pl(brandsWithAds,'brand','brands')} · Source: Meta Ad Library</span><span>·</span>
      <a href="privacy.html" target="_blank">Privacy</a><a href="terms.html" target="_blank">Terms</a><a href="contact.html" target="_blank">Contact</a><a href="help.html" target="_blank" rel="noopener">Help</a><button class="link" id="fb2">Send feedback</button><span class="note">Ads are shown for research and analysis.</span></footer>`;
  document.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { S.view = b.dataset.v; render(); });
  document.getElementById('fb').onclick = e => { e.stopPropagation(); feedbackDialog(e.currentTarget); };
  document.getElementById('fb2').onclick = e => { e.stopPropagation(); feedbackDialog(e.currentTarget); };
  document.getElementById('tt').onclick = () => { setTheme(theme()==='dark'?'light':'dark'); render(); };
  document.getElementById('av').onclick = e => { e.stopPropagation(); const old = document.querySelector('.menu'); if (old) return old.remove();
    const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role','menu'); e.currentTarget.setAttribute('aria-expanded','true');
    m.innerHTML = `<div class="who">${esc(S.user.email)}${S.profile?.role?` · ${esc(S.profile.role)}`:''}</div><button id="m-acc" role="menuitem">Account &amp; 2FA</button><button id="m-so" role="menuitem">Sign out</button>`;
    document.querySelector('.topbar').appendChild(m);
    document.getElementById('m-acc').focus();
    m.onkeydown = ev => { if (ev.key === 'Escape') { m.remove(); document.getElementById('av')?.focus(); } };
    document.getElementById('m-acc').onclick = () => { S.view = 'account'; render(); };
    document.getElementById('m-so').onclick = async () => { await sb.auth.signOut(); S.user = null; boot(); }; };
document.title = ({library:'Library',brands:'Brands',dashboard:'Dashboard',account:'Account',admin:'Admin'})[S.view] + ' · Wine Ad Tracker';
  ({library:libraryView, brands:brandsView, dashboard:dashView, account:accountView, admin:adminView})[S.view]();
}
async function libraryView(){
  // keep scroll positions when only the selection changes; jump to top when the list itself changes
  const sig = JSON.stringify([S.f, S.page, S.mode, S.sort, S.group]), same = sig === S.lastSig; S.lastSig = sig;
  const keep = {main: document.querySelector('.layout .main')?.scrollTop || 0, side: document.querySelector('.layout .side')?.scrollTop || 0,
    det: (S.lastSel === S.sel) ? (document.querySelector('.layout .detailp')?.scrollTop || 0) : 0};
  S.lastSel = S.sel;
  const rows = visibleRows(), pages = Math.max(1, Math.ceil(rows.length/(S.mode==='grid'?36:PAGE))), PG = S.mode==='grid'?36:PAGE; S.page = Math.min(S.page, pages-1);
  const slice = rows.slice(S.page*PG, S.page*PG+PG);
  const f = S.f, sel = S.sel && S.ads.find(a => a.id === S.sel);
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${String(cur)===String(v)?'selected':''}>${esc(l)}</option>`;
  const brandOpts = S.parents.map(p => { const bs = S.brands.filter(b => b.parent_id === p.id && (!f.parent || f.parent === p.id)); return bs.length ? `<optgroup label="${esc(p.name)}">${bs.map(b=>opt(b.id,b.name,f.brand)).join('')}</optgroup>` : ''; }).join('');
  const dup = a => { const m = S.members.get(a.id); return m && m.length > 1 ? `<span class="pill dup" title="${m.length} ads share this creative and copy">×${m.length}</span>` : ''; };
  const img = (a, cls) => a.creative_paths?.[0] ? `<img class="${cls}" data-p="${esc(a.creative_paths[0])}" alt="">` : `<div class="${cls}"></div>`;
  const run = a => { const d = daysRun(a); return d == null ? '' : `${d} day${d===1?'':'s'}`; };
  const body = document.getElementById('body');
  const list = S.mode === 'grid'
   ? `<div class="grid">${slice.map(a=>`<div class="gcard k-${(a.ad_types||[])[0]||''} ${a.id===S.sel?'sel':''}" data-id="${a.id}" tabindex="0" role="button" aria-pressed="${a.id===S.sel}" aria-label="${esc(brandName(a.brand_id)+': '+hl(a))}">${img(a,'gimg')}<div class="gbody"><div class="small muted">${esc(parentLabel(a.brand_id))}</div>${bn(a.brand_id)} ${dup(a)}<div class="gh">${esc(hl(a))}</div><div>${typePills(a)}${promoPills(a)}</div><div class="small">${daysRun(a)>=30?`<span class="pill long">${daysRun(a)}d running</span> `:''}${starHtml(a.ai_stars)} ${S.grades[a.id]?.stars?'· mine '+starHtml(S.grades[a.id].stars):''}</div></div></div>`).join('')}</div>`
   : `<table><caption class="sr-only">Ads. Select a row for details; column headers sort the list.</caption><thead><tr><th scope="col"><span class="sr-only">Creative</span></th>${[['brand','Brand / parent'],['headline','Ad'],['','Type / promo'],['ai','AI'],['my','Mine'],['first','First seen'],['days','Run'],['date','Last seen']].map(([k,l])=>k?`<th data-sort="${k}" tabindex="0" scope="col" aria-sort="${S.sort.k===k?(S.sort.dir>0?'ascending':'descending'):'none'}">${l}${S.sort.k===k?(S.sort.dir>0?' ▲':' ▼'):''}</th>`:`<th scope="col">${l}</th>`).join('')}</tr></thead>
    <tbody>${slice.map(a=>`<tr class="row ${a.id===S.sel?'sel':''}" data-id="${a.id}" tabindex="0" aria-selected="${a.id===S.sel}"><td>${img(a,'thumb')}</td>
      <td>${bn(a.brand_id)}${S.watch.has(a.brand_id)?' ★':''}<div class="small muted">${esc(parentLabel(a.brand_id))}</div></td>
      <td><b>${esc(hl(a))}</b> ${dup(a)}<div class="clip small muted">${esc(a.body||'')}</div><div>${(a.tags||[]).slice(0,4).map(t=>`<span class="pill">${esc(t)}</span>`).join('')}</div></td>
      <td>${typePills(a)}<div>${promoPills(a)}</div></td><td>${starHtml(a.ai_stars)}</td><td>${starHtml(S.grades[a.id]?.stars)}</td>
      <td class="small nowrap">${esc(firstSeen(a))}</td><td class="small nowrap ${daysRun(a)>=30?'long':''}">${esc(run(a))}${daysRun(a)>=30?' 🔥':''}<div class="muted">${esc(a.status||'')}</div></td><td class="small nowrap">${esc(lastSeen(a))}</td></tr>`).join('')}</tbody></table>`;
  body.innerHTML = `<div class="layout ${sel?'detail':''}">
  <aside class="side" aria-label="Filters"><input type="search" id="q" aria-label="Search ads" placeholder="Search ( / )" value="${esc(f.q)}">
    <h2 class="sh">Filters</h2>
    <label>Region<select id="fregion">${opt('','All regions',f.region)}${[...REGIONS,'Unassigned'].map(r=>opt(r,r,f.region)).join('')}</select></label>
    <label>Parent company<select id="fparent">${opt('','All parent companies',f.parent)}${S.parents.filter(p=>S.brands.some(b=>b.parent_id===p.id)).map(p=>opt(p.id,p.name,f.parent)).join('')}</select></label>
    <label>Brand<select id="fbrand">${opt('','All brands',f.brand)}${brandOpts}</select></label>
    <label>Ad type<select id="ftype">${opt('','All types',f.type)}${Object.entries(TYPES).map(([k,l])=>opt(k,l,f.type)).join('')}</select></label>
    <label>Tag<select id="ftag">${opt('','Any tag',f.tag)}${S.tags.map(t=>opt(t,t,f.tag)).join('')}</select></label>
    <label>Status<select id="fstatus">${opt('','Any',f.status)}${opt('Active','Active',f.status)}${opt('Inactive','Inactive',f.status)}</select></label>
    <label>AI grade<select id="fai">${opt('','Any',f.ai)}${[5,4,3,2].map(n=>opt(n,n+'★ and up',f.ai)).join('')}</select></label>
    <label>My grade<select id="fmy">${opt('','Any',f.my)}${opt('none','Not yet graded',f.my)}${[5,4,3,2].map(n=>opt(n,n+'★ and up',f.my)).join('')}</select></label>
    <label><input type="checkbox" id="fwatch" ${f.watch?'checked':''}> Watched brands only</label>
    <button id="clr" class="link">Clear filters</button>
    <h2 class="sh">Saved views</h2>${S.views.map(v=>`<div class="view-item" data-view="${v.id}"><span>${esc(v.name)}</span><button class="link" data-del="${v.id}" aria-label="Delete view ${esc(v.name)}">×</button></div>`).join('')||'<div class="small muted">None yet</div>'}
    <div style="margin-top:8px"><input type="text" id="vname" placeholder="Name this view" aria-label="Name for this view"><button id="vsave" style="margin-top:4px">Save current filters</button></div>
    <p class="small muted" style="margin-top:18px"><kbd>j</kbd>/<kbd>k</kbd> next/prev · <kbd>1</kbd>-<kbd>5</kbd> grade · <kbd>w</kbd> watch brand · <kbd>/</kbd> search · <kbd>Esc</kbd> close</p>
  </aside>
  <section class="main" aria-label="Ads"><div class="row" style="margin-bottom:8px"><span class="small muted" aria-live="polite">${S.group?pl(rows.length,'unique creative','unique creatives'):pl(rows.length,'ad','ads')}${S.group?` (${pl(filtered().length,'ad','ads')})`:''}</span><span class="spacer"></span>
    <label class="small"><input type="checkbox" id="grp" ${S.group?'checked':''}> Group duplicates</label>
    <button id="mt" class="${S.mode==='table'?'primary':''}">Table</button><button id="mg" class="${S.mode==='grid'?'primary':''}">Grid</button><button id="csv">Export CSV</button></div>
    ${parentStrip()}
    ${brandCard()}
    ${rows.length ? list : `<div class="empty"><b>No ads match these filters</b><div class="muted">Try removing a filter or searching for something broader.</div><p><button id="clr2">Clear filters</button></p></div>`}
    <div class="pager"><button id="prev" ${S.page?'':'disabled'}>‹ Prev</button><span class="small">Page ${S.page+1} of ${pages}</span><button id="next" ${S.page<pages-1?'':'disabled'}>Next ›</button></div>
  </section>${sel?'<aside class="detailp" id="det" tabindex="-1" aria-label="Ad details"></aside>':''}</div>`;
  bindBrandCard();
  const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);
  on('q','input', e => { f.q = e.target.value; S.page = 0; clearTimeout(S.qt2); if (f.q.trim().length >= 2) S.qt2 = setTimeout(() => track('search', {meta:{len:f.q.trim().length}}), 1200); clearTimeout(S.qt); S.qt = setTimeout(() => { libraryView().then(()=>{const q=document.getElementById('q');q.focus();q.setSelectionRange(99,99);}); }, 250); });
  for (const [id,key] of [['fregion','region'],['fparent','parent'],['fbrand','brand'],['ftype','type'],['ftag','tag'],['fstatus','status'],['fai','ai'],['fmy','my']]) on(id,'change', e => { f[key] = e.target.value; if (key==='parent') f.brand = ''; S.page = 0; track('filter', {brand_id: key==='brand' && e.target.value ? e.target.value : null, meta:{key, value:e.target.value}}); if (key==='brand' && e.target.value) track('brand_view', {brand_id:e.target.value}); libraryView(); });
  on('fwatch','change', e => { f.watch = e.target.checked; S.page = 0; libraryView(); });
  on('grp','change', e => { S.group = e.target.checked; S.page = 0; libraryView(); });
  on('mt','click', () => { S.mode = 'table'; S.page = 0; libraryView(); }); on('mg','click', () => { S.mode = 'grid'; S.page = 0; libraryView(); });
  on('csv','click', exportCsv);
  on('clr','click', () => { S.f = EMPTY_F(); S.page = 0; libraryView(); });
  document.getElementById('clr2')?.addEventListener('click', () => { S.f = EMPTY_F(); S.page = 0; libraryView(); });
  on('prev','click', () => { S.page--; libraryView(); }); on('next','click', () => { S.page++; libraryView(); });
  body.querySelectorAll('[data-sort]').forEach(th => { th.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); th.click(); } }; th.onclick = () => { const k = th.dataset.sort; if (!k) return; S.sort = {k, dir: S.sort.k===k ? -S.sort.dir : -1}; libraryView(); }; });
  body.querySelectorAll('[data-id]').forEach(el => { if (el.dataset.id) el.onclick = () => { const m = body.querySelector('.main').getBoundingClientRect(); S.anchor = {id: el.dataset.id, off: el.getBoundingClientRect().top - m.top}; S.sel = el.dataset.id; S.focusPanel = true; libraryView(); };
    el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } }; });
  body.querySelectorAll('[data-view]').forEach(el => el.onclick = e => { if (e.target.dataset.del) return; const v = S.views.find(x => x.id === el.dataset.view); S.f = {...EMPTY_F(), ...v.filters}; S.page = 0; libraryView(); });
  body.querySelectorAll('[data-del]').forEach(el => el.onclick = async () => { await sb.from('saved_views').delete().eq('id', el.dataset.del); S.views = S.views.filter(v => v.id !== el.dataset.del); libraryView(); });
  on('vsave','click', async () => { const name = document.getElementById('vname').value.trim(); if (!name) return;
    const {data, error} = await sb.from('saved_views').insert({name, filters:{...S.f}}).select().single(); if (error) return alert(error.message); S.views.push(data); libraryView(); });
  const mainEl = body.querySelector('.main'), sideEl = body.querySelector('.side');
  if (same) { mainEl.scrollTop = keep.main; }
  sideEl.scrollTop = keep.side;
  // the grid reflows when the panel opens or closes; keep the clicked card at the same place on screen
  const A = S.anchor, anc = A && body.querySelector(`[data-id="${A.id}"]`); S.anchor = null;
  if (anc && same) mainEl.scrollTop += anc.getBoundingClientRect().top - mainEl.getBoundingClientRect().top - A.off;
  else body.querySelector('.sel')?.scrollIntoView({block:'nearest'});
  if (sel) detailPanel(sel).then(() => { const d = document.getElementById('det'); if (!d) return; d.scrollTop = keep.det; if (S.focusPanel) { d.focus({preventScroll:true}); } S.focusPanel = false; });
  else if (S.refocus) { body.querySelector(`[data-id="${S.refocus}"]`)?.focus({preventScroll:true}); }
  S.refocus = null;
  paintImages(body);
  await signUrls(slice);
  paintImages(body);
}
function parentStrip(){
  if (!S.f.parent) return '';
  const ids = new Set(S.brands.filter(b => b.parent_id === S.f.parent).map(b => b.id));
  const ads = S.ads.filter(a => ids.has(a.brand_id)), act = ads.filter(a => a.status === 'Active');
  const t = k => ads.filter(a => (a.ad_types||[]).includes(k)).length, g = ads.filter(a => a.ai_stars), avg = g.length ? (g.reduce((x,a)=>x+a.ai_stars,0)/g.length).toFixed(1) : '–';
  const long = act.filter(a => daysRun(a) >= 30).length;
  return `<div class="stats strip"><div class="stat"><b>${esc(S.pmap[S.f.parent]?.name||'')}</b>${isIndependent(S.f.parent)?'Independent winery':pl(ids.size,'brand','brands')}</div><div class="stat"><b>${act.length}</b>active of ${pl(ads.length,'ad','ads')}</div>
  <div class="stat"><b>${t('brand')} / ${t('tasting')} / ${t('ecom')}</b>brand / tasting room / ecommerce</div><div class="stat"><b>${avg}★</b>avg AI grade</div><div class="stat"><b>${long}</b>active 30+ days</div></div>`;
}
// ---------- brand profile card ----------
const safeUrl = u => { if (typeof u !== 'string' || !u.trim() || /^(null|undefined|none|n\/a)$/i.test(u.trim())) return ''; u = u.trim(); try { const x = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const handleOf = v => { v = String(v||'').trim(); if (!v) return ''; try { if (/^https?:\/\//i.test(v) || /\.(com|tv)\//i.test(v)) { const x = new URL(/^https?:/i.test(v) ? v : 'https://' + v); v = x.pathname.split('/').filter(Boolean)[0] || ''; } } catch {} return v.replace(/^@/, '').replace(/[?#].*$/, '').trim(); };
const SOCIALS = [['instagram','Instagram',h=>'https://www.instagram.com/'+encodeURIComponent(h)+'/'], ['facebook','Facebook',h=>'https://www.facebook.com/'+encodeURIComponent(h)], ['tiktok','TikTok',h=>'https://www.tiktok.com/@'+encodeURIComponent(h)]];
function brandProfileId(){
  if (S.f.brand) return S.f.brand;
  if (S.f.parent) { const bs = S.brands.filter(b => b.parent_id === S.f.parent && S.ads.some(a => a.brand_id === b.id)); if (bs.length === 1) return bs[0].id; }
  return '';
}
function brandCard(){
  const id = brandProfileId(), b = S.bmap[id]; if (!b) return '';
  const admin = S.profile?.role === 'admin', L = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}<span class="sr-only"> (opens in a new tab)</span></a>`;
  if (S.editBrand === id && admin) return `<form class="card bprofile" id="bform"><b>Edit ${esc(b.name)}</b>
    <div class="bgrid"><label>Website<input name="website" value="${esc(b.website||'')}" placeholder="https://"></label><label>Region<select name="region_group"><option value="">Unassigned</option>${REGIONS.map(r=>`<option ${b.region_group===r?'selected':''}>${r}</option>`).join('')}</select></label><label>AVA / sub-region<input name="region" value="${esc(b.region||'')}" placeholder="Rutherford, Napa Valley"></label>
    <label style="grid-column:1/-1">Address<input name="address" value="${esc(b.address||'')}" placeholder="Street, city, state ZIP"></label>
    <label>Instagram<input name="instagram" value="${esc(b.instagram||'')}" placeholder="handle or URL"></label><label>Facebook<input name="facebook" value="${esc(b.facebook||'')}" placeholder="page name or URL"></label><label>TikTok<input name="tiktok" value="${esc(b.tiktok||'')}" placeholder="handle or URL"></label></div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:8px"><button class="primary">Save</button><button type="button" id="bcancel">Cancel</button><span class="err" id="berr" role="alert"></span></div></form>`;
  const facts = [];
  const site = b.website && safeUrl(b.website); if (site) facts.push(['Website', L(site, site.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))]);
  if (b.region_group) facts.push(['Region', esc(b.region_group)]);
  if (b.region) facts.push(['AVA / sub-region', esc(b.region)]);
  if (b.address) facts.push(['Address', L('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(b.address), b.address)]);
  const soc = SOCIALS.filter(([k]) => b[k]).map(([k,n,u]) => L(u(b[k]), n + ' @' + b[k]));
  if (!b.facebook && b.meta_page_id) soc.push(L('https://www.facebook.com/' + encodeURIComponent(b.meta_page_id), 'Facebook page'));
  if (soc.length) facts.push(['Social', soc.join(' · ')]);
  if (b.meta_page_id) facts.push(['Meta Ad Library', L('https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=US&view_all_page_id=' + encodeURIComponent(b.meta_page_id), 'All US ads for this page')]);
  if (!facts.length && !admin) return '';
  return `<div class="card bprofile"><div style="display:flex;justify-content:space-between;align-items:center"><b class="brandname" style="font-size:24px">${esc(b.name)}</b>${admin?`<button class="link" id="bedit">Edit details</button>`:''}</div>
    ${facts.length ? `<dl class="bfacts">${facts.map(([k,v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : '<div class="small muted">No details yet. Use Edit details to add a website, address and social handles.</div>'}</div>`;
}
function bindBrandCard(){
  const id = brandProfileId();
  const e = document.getElementById('bedit'); if (e) e.onclick = () => { S.editBrand = id; libraryView(); };
  const c = document.getElementById('bcancel'); if (c) c.onclick = () => { S.editBrand = null; libraryView(); };
  const f = document.getElementById('bform'); if (f) f.onsubmit = async ev => { ev.preventDefault(); const d = Object.fromEntries(new FormData(f)), err = document.getElementById('berr');
    const site = d.website.trim() ? safeUrl(d.website.trim()) : null; if (d.website.trim() && !site) return err.textContent = 'That website address is not valid.';
    const patch = {website: site, region_group: d.region_group || null, region: d.region.trim() || null, address: d.address.trim() || null, instagram: handleOf(d.instagram) || null, facebook: handleOf(d.facebook) || null, tiktok: handleOf(d.tiktok) || null};
    const {error} = await sb.from('brands').update(patch).eq('id', id); if (error) return err.textContent = error.message;
    Object.assign(S.bmap[id], patch); S.editBrand = null; libraryView(); };
}
function exportCsv(){
  const cols = ['region','parent_company','brand','headline','body','ad_types','tags','promo','ai_stars','my_stars','first_seen','last_seen','days_running','status','format','platforms','landing_url','library_url'];
  const q = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };  // neutralize spreadsheet formulas
  const lines = [cols.join(',')].concat(filtered().map(a => [regionOf(a.brand_id), parentName(a.brand_id), brandName(a.brand_id), hl(a), a.body, (a.ad_types||[]).join('; '), (a.tags||[]).join('; '), promoOf(a).join('; '), a.ai_stars, S.grades[a.id]?.stars, firstSeen(a), lastSeen(a), daysRun(a), a.status, a.format, (a.platforms||[]).join('; '), a.landing_url, a.library_url].map(q).join(',')));
  const url = URL.createObjectURL(new Blob([lines.join('\n')], {type:'text/csv'}));
  const l = document.createElement('a'); l.href = url; l.download = 'wine-ads-view.csv'; l.click(); URL.revokeObjectURL(url);
}
async function detailPanel(a){
  if (S.lastViewed !== a.id) { S.lastViewed = a.id; track('ad_view', {ad_id:a.id, brand_id:a.brand_id}); }
  const el = document.getElementById('det'), g = S.grades[a.id] || {}, mine = S.utags[a.id] || [];
  await signUrls([a]);
  const imgs = (a.creative_paths||[]).slice(0,1).map(p => `<img data-p="${esc(p)}" alt="Ad creative: ${esc(hl(a))}">`).join('');
  const rub = ['hook','visual','offer','brand'];
  el.innerHTML = `<div class="small muted">${esc(parentLabel(a.brand_id))}</div><div class="row">${bn(a.brand_id)} <button class="link" id="watch">${S.watch.has(a.brand_id)?'★ Watching':'☆ Watch brand'}</button> <button class="link" id="close" style="float:right" aria-label="Close ad details">Close ✕</button></div>
  ${imgs}<div class="card"><b>My grade</b> ${starHtml(g.stars)}
    <div class="rubric" style="margin-top:8px">${rub.map(r=>`<span class="small">${r[0].toUpperCase()+r.slice(1)}</span><select data-r="${r}" aria-label="My ${r} score"><option value="">–</option>${[1,2,3,4,5].map(n=>`<option ${g[r]===n?'selected':''}>${n}</option>`).join('')}</select>`).join('')}
    <span class="small">Overall</span><span class="starpick">${[1,2,3,4,5].map(n=>`<button data-s="${n}" class="${g.stars>=n?'on':''}" aria-label="${n} star${n>1?'s':''}" aria-pressed="${g.stars===n}">★</button>`).join('')}</span></div>
    <textarea id="note" rows="3" placeholder="My notes" aria-label="My notes" style="width:100%;margin-top:8px">${esc(g.note||'')}</textarea><button id="gsave" class="primary" style="margin-top:6px">Save grade</button></div>
  <div>${typePills(a)}${promoPills(a)}${(a.tags||[]).map(t=>`<span class="pill">${esc(t)}</span>`).join('')}</div>
  <h2 style="margin:8px 0 2px;font-size:18px">${esc(hl(a))}</h2><p style="white-space:pre-wrap">${esc(a.body||'')}</p>
  <p class="small muted">${esc(a.cta||'')}${safeUrl(a.landing_url)?` · <a href="${esc(safeUrl(a.landing_url))}" target="_blank" rel="noopener noreferrer">${esc(a.landing_page_type||'Landing page')}</a>`:''}${safeUrl(a.library_url)?` · <a href="${esc(safeUrl(a.library_url))}" target="_blank" rel="noopener noreferrer">Meta Ad Library</a>`:''}<br>${esc(a.format||'')} · ${esc((a.platforms||[]).join(', '))} · ${esc(a.status||'')} · first seen ${esc(firstSeen(a))}${daysRun(a)!=null?' · running '+pl(daysRun(a),'day','days'):''}<br>seen ${esc((a.seen_dates||[]).join(', '))}</p>
  ${(S.members.get(a.id)||[]).length>1?`<div class="card small"><b>${S.members.get(a.id).length} ads share this creative</b>${S.members.get(a.id).map(m=>`<div>${safeUrl(m.library_url)?`<a href="${esc(safeUrl(m.library_url))}" target="_blank" rel="noopener noreferrer">${esc(m.library_id)}</a>`:'no library id'} · ${esc(m.status||'')} · first seen ${esc(firstSeen(m))}</div>`).join('')}</div>`:''}
  <div class="card"><b>AI grade</b> ${starHtml(a.ai_stars)}<div class="small muted">Hook ${a.ai_hook??'–'} · Visual ${a.ai_visual??'–'} · Offer ${a.ai_offer??'–'} · Brand ${a.ai_brand??'–'}</div><div class="small">${esc(a.ai_reason||'')}</div></div>
  <div class="card"><b>My tags</b><div id="mytags">${mine.map(t=>`<span class="pill">${esc(t)} <button class="link" data-rt="${esc(t)}" aria-label="Remove tag ${esc(t)}">×</button></span>`).join('')}</div>
    <input id="newtag" aria-label="Add a personal tag" placeholder="Add a tag and press Enter" style="width:100%;margin-top:6px"></div>`;
  paintImages(el);
  document.getElementById('close').onclick = () => { const c = document.querySelector(`[data-id="${S.sel}"]`), m = document.querySelector('.layout .main'); if (c) S.anchor = {id: S.sel, off: c.getBoundingClientRect().top - m.getBoundingClientRect().top}; S.refocus = S.sel; S.sel = null; libraryView(); };
  document.getElementById('watch').onclick = () => toggleWatch(a.brand_id);
  let draft = {...g};
  const saveGrade = async () => {
    const m = rub.map(r => draft[r]).filter(Boolean);
    if (!draft.stars && m.length === 4) draft.stars = starsOf(m.reduce((x,y)=>x+y,0)/4);
    if (!draft.stars) return alert('Pick an overall star rating or fill all four rubric scores.');
    const row = {ad_id:a.id, hook:draft.hook||null, visual:draft.visual||null, offer:draft.offer||null, brand:draft.brand||null, stars:draft.stars, note:document.getElementById('note').value||null, updated_at:new Date().toISOString()};
    const {data, error} = await sb.from('user_grades').upsert(row, {onConflict:'user_id,ad_id'}).select().single();
    if (error) return alert(error.message); S.grades[a.id] = data; track('grade_save', {ad_id:a.id, brand_id:a.brand_id}); libraryView();
  };
  el.querySelectorAll('select[data-r]').forEach(s => s.onchange = () => { draft[s.dataset.r] = +s.value || null; const m = rub.map(r=>draft[r]).filter(Boolean); if (m.length===4) draft.stars = starsOf(m.reduce((x,y)=>x+y,0)/4); detailPaint(); });
  const detailPaint = () => el.querySelectorAll('.starpick button').forEach(b => b.classList.toggle('on', draft.stars >= +b.dataset.s));
  el.querySelectorAll('.starpick button').forEach(b => b.onclick = () => { draft.stars = +b.dataset.s; detailPaint(); });
  document.getElementById('gsave').onclick = saveGrade;
  S.quickGrade = n => { draft.stars = n; saveGrade(); };
  document.getElementById('newtag').onkeydown = async e => { if (e.key !== 'Enter') return; const tag = e.target.value.trim(); if (!tag) return;
    const {error} = await sb.from('user_tags').upsert({ad_id:a.id, tag}, {onConflict:'user_id,ad_id,tag'}); if (error) return alert(error.message); (S.utags[a.id] ||= []).push(tag); S.utags[a.id] = [...new Set(S.utags[a.id])]; detailPanel(a); };
  el.querySelectorAll('[data-rt]').forEach(b => b.onclick = async () => { await sb.from('user_tags').delete().eq('ad_id', a.id).eq('tag', b.dataset.rt); S.utags[a.id] = S.utags[a.id].filter(t => t !== b.dataset.rt); detailPanel(a); });
}
async function toggleWatch(brandId){
  if (S.watch.has(brandId)) { await sb.from('watchlist').delete().eq('brand_id', brandId); S.watch.delete(brandId); }
  else { const {error} = await sb.from('watchlist').insert({brand_id:brandId}); if (error) return alert(error.message); S.watch.add(brandId); }
  render();
}
function brandsView(){
  const counts = {}; S.ads.forEach(a => { const c = counts[a.brand_id] ||= {n:0, s:0, g:0}; c.n++; if (a.ai_stars) { c.s += a.ai_stars; c.g++; } });
  document.getElementById('body').innerHTML = `<div class="main" style="height:calc(100vh - var(--chrome))"><table><thead><tr><th>Brand</th><th>Parent company</th><th>Ads</th><th>Avg AI grade</th><th>Watch</th></tr></thead><tbody>${S.brands.filter(b=>counts[b.id]).map(b => { const c = counts[b.id];
    return `<tr><td><button class="link" data-b="${b.id}">${bn(b.id)}</button></td><td>${esc(parentLabel(b.id))}</td><td>${c.n}</td><td>${c.g?(c.s/c.g).toFixed(1):'–'}</td><td><button data-w="${b.id}">${S.watch.has(b.id)?'★ Watching':'☆ Watch'}</button></td></tr>`; }).join('')}</tbody></table></div>`;
  document.querySelectorAll('[data-w]').forEach(b => b.onclick = () => toggleWatch(b.dataset.w));
  document.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { track('brand_view', {brand_id:b.dataset.b}); S.f = {...EMPTY_F(), brand: b.dataset.b}; S.view = 'library'; S.page = 0; render(); });
}
function dashView(){
  const n = k => S.ads.filter(a => (a.ad_types||[]).includes(k)).length;
  const graded = Object.values(S.grades).length, wAds = S.ads.filter(a => S.watch.has(a.brand_id));
  const byParent = S.parents.map(p => { const bids = new Set(S.brands.filter(b => b.parent_id === p.id).map(b => b.id)); const ads = S.ads.filter(a => bids.has(a.brand_id));
    const t = {}; ads.forEach(a => (a.ad_types||[]).forEach(x => t[x] = (t[x]||0)+1)); return {id:p.id, name:p.name, n:ads.length, nb:[...bids].filter(id => S.ads.some(a => a.brand_id===id)).length, t}; }).filter(p => p.n).sort((a,b) => b.n - a.n);
  const byRegion = [...REGIONS,'Unassigned'].map(r => { const bids = new Set(S.brands.filter(b => (b.region_group||'Unassigned') === r).map(b => b.id)); const ads = S.ads.filter(a => bids.has(a.brand_id));
    const t = {}; ads.forEach(a => (a.ad_types||[]).forEach(x => t[x] = (t[x]||0)+1)); const g = ads.filter(a => a.ai_stars);
    return {name:r, n:ads.length, nb:[...bids].filter(id => S.ads.some(a => a.brand_id===id)).length, t, avg:g.length?(g.reduce((x,a)=>x+a.ai_stars,0)/g.length).toFixed(1):'–'}; }).filter(r => r.n);
  const top = [...S.ads].filter(a=>a.ai_stars===5).slice(0,8);
  document.getElementById('body').innerHTML = `<div class="main" style="height:calc(100vh - var(--chrome))"><div class="statgroups">
  <section class="sg sg-db" aria-label="In the database"><h3>In the database</h3><div class="stats">
    <div class="stat"><b>${S.ads.length.toLocaleString()}</b>${S.ads.length===1?'ad':'ads'} tracked</div><div class="stat"><b>${S.brands.length.toLocaleString()}</b>${S.brands.length===1?'winery / brand':'wineries / brands'}</div></div></section>
  <section class="sg sg-type" aria-label="Ads by purpose"><h3>Ads by purpose</h3><div class="stats">
    ${Object.entries(TYPES).map(([k,l])=>`<div class="stat"><b>${n(k).toLocaleString()}</b>${k==='brand'?'Brand-building':l}</div>`).join('')}</div></section>
  <section class="sg sg-me" aria-label="My activity"><h3>My activity</h3><div class="stats">
    <div class="stat"><b>${graded}</b>graded by me</div><div class="stat"><b>${wAds.length}</b>${wAds.length===1?'ad':'ads'} from watched brands</div></div></section></div>
  <div class="card"><b>By region</b><table style="margin-top:8px"><thead><tr><th>Region</th><th>Brands</th><th>Ads</th>${Object.values(TYPES).map(l=>`<th>${l}</th>`).join('')}<th>Avg AI</th></tr></thead><tbody>${byRegion.map(r=>`<tr><td><button class="link" data-reg="${esc(r.name)}">${esc(r.name)}</button></td><td>${r.nb}</td><td>${r.n}</td>${Object.keys(TYPES).map(k=>`<td>${r.t[k]||0}</td>`).join('')}<td>${r.avg}</td></tr>`).join('')}</tbody></table></div>
  <div class="card"><b>By parent company</b><table style="margin-top:8px"><thead><tr><th>Parent</th><th>Brands</th><th>Ads</th>${Object.values(TYPES).map(l=>`<th>${l}</th>`).join('')}</tr></thead><tbody>${byParent.map(p=>`<tr><td><button class="link" data-par="${p.id}">${esc(p.name)}</button></td><td>${p.nb}</td><td>${p.n}</td>${Object.keys(TYPES).map(k=>`<td>${p.t[k]||0}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <div class="card"><b>5★ by AI grade</b>${top.map(a=>`<div class="small" style="padding:3px 0">${esc(brandName(a.brand_id))} — ${esc(hl(a))}</div>`).join('')}</div></div>`;
  document.querySelectorAll('[data-reg]').forEach(b => b.onclick = () => { S.f = {...EMPTY_F(), region: b.dataset.reg}; S.view = 'library'; S.page = 0; render(); });
  document.querySelectorAll('[data-par]').forEach(b => b.onclick = () => { S.f = {...EMPTY_F(), parent: b.dataset.par}; S.view = 'library'; S.page = 0; render(); });
}
async function accountView(){
  const {data:fs} = await sb.auth.mfa.listFactors();
  const pks = PK_OK ? ((await sb.auth.passkey.list()).data || []) : [];
  const appr = new Set(PK_OK ? ((await sb.from('approved_passkeys').select('passkey_id')).data || []).map(r => r.passkey_id) : []);
  document.getElementById('body').innerHTML = `<div class="main" style="height:calc(100vh - var(--chrome));max-width:640px"><div class="card"><b>Signed in as</b> ${esc(S.user.email)}</div>
  ${PK_OK?`<div class="card"><b>Passkeys</b>${pks.map(k=>`<div style="padding:4px 0">${esc(k.friendly_name||'Passkey')} <span class="small muted">added ${esc((k.created_at||'').slice(0,10))}${appr.has(k.id)?'':' · not yet approved for sign-in'}</span> ${appr.has(k.id)?'':`<button class="link" data-pkok="${k.id}">Approve</button> `}<button class="link" data-pkren="${k.id}">Rename</button> <button class="link" data-pkdel="${k.id}">Remove</button></div>`).join('')||'<div class="small muted" style="padding:4px 0">No passkeys yet.</div>'}
  <p class="small muted">Sign in with Face ID, Touch ID, Windows Hello or a security key instead of typing your password. A passkey replaces both your password and the authenticator code. Passwords still need the code.</p><button id="pkadd">Add a passkey</button><div class="err" id="pkerr" role="alert"></div></div>`:''}
  <div class="card"><b>Two-factor devices</b>${(fs.totp||[]).map(f=>`<div style="padding:4px 0">${esc(f.friendly_name||'Authenticator')} <button class="link" data-rm="${f.id}">Remove</button></div>`).join('')}
  <p class="small muted">Enroll a second device as a backup in case you lose your phone. You must always keep at least one.</p><button id="add">Add another device</button></div>
  <div class="card"><b>Change password</b><form id="pwf" style="display:flex;gap:8px;margin-top:6px"><input type="password" id="np" minlength="10" required placeholder="New password" aria-label="New password"><button>Update</button></form><div class="err" id="err" role="alert"></div></div></div>`;
  document.getElementById('add').onclick = () => enrollScreen(false);
  const pka = document.getElementById('pkadd');
  if (pka) pka.onclick = async () => { const {data:nk, error} = await sb.auth.registerPasskey(); if (error) { if (!/cancel|abort|NotAllowed/i.test(error.message||error.name||'')) document.getElementById('pkerr').textContent = error.message; return; }
    const r = await sb.from('approved_passkeys').insert({passkey_id: nk.id}); if (r.error) return document.getElementById('pkerr').textContent = 'Passkey added, but approving it failed: ' + r.error.message; accountView(); };
  document.querySelectorAll('[data-pkok]').forEach(b => b.onclick = async () => { const r = await sb.from('approved_passkeys').insert({passkey_id:b.dataset.pkok}); if (r.error) return document.getElementById('pkerr').textContent = r.error.message; accountView(); });
  document.querySelectorAll('[data-pkdel]').forEach(b => b.onclick = async () => { if (!confirm('Remove this passkey?')) return; await sb.auth.passkey.delete({passkeyId:b.dataset.pkdel}); await sb.from('approved_passkeys').delete().eq('passkey_id', b.dataset.pkdel); accountView(); });
  document.querySelectorAll('[data-pkren]').forEach(b => b.onclick = async () => { const n = prompt('Name this passkey'); if (!n) return; await sb.auth.passkey.update({passkeyId:b.dataset.pkren, friendlyName:n.slice(0,120)}); accountView(); });
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { if ((fs.totp||[]).length < 2) return alert('Enroll a second device before removing your only one.'); await sb.auth.mfa.unenroll({factorId:b.dataset.rm}); accountView(); });
  document.getElementById('pwf').onsubmit = async e => { e.preventDefault(); const {error} = await sb.auth.updateUser({password:np.value}); document.getElementById('err').textContent = error ? error.message : 'Password updated.'; };
}

// ---------- feedback ----------
const FB_CATS = {idea:'Idea', problem:'Something is wrong', question:'Question', other:'Other'};
function feedbackDialog(opener){
  document.getElementById('fbd')?.remove();
  const d = document.createElement('div'); d.id = 'fbd'; d.className = 'modal-bg';
  d.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="fbt"><h2 id="fbt">Send feedback</h2>
    <p class="small muted">Tell us what works, what doesn't, or what you wish it did. It goes to the Wine Ad Tracker team with your account email.</p>
    <form id="fbf"><label class="small" for="fbc">Type</label><select id="fbc">${Object.entries(FB_CATS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
    <label class="small" for="fbm">Your feedback</label><textarea id="fbm" rows="6" maxlength="2000" required placeholder="What were you trying to do?"></textarea>
    <div class="err" id="fbe" role="alert"></div>
    <div class="row"><button type="button" id="fbx">Cancel</button><button class="primary" id="fbs">Send</button></div></form></div>`;
  document.body.appendChild(d);
  const close = () => { d.remove(); opener?.focus?.(); };
  d.onclick = e => { if (e.target === d) close(); };
  d.onkeydown = e => { if (e.key === 'Escape') close(); };
  document.getElementById('fbx').onclick = close;
  document.getElementById('fbm').focus();
  document.getElementById('fbf').onsubmit = async ev => {
    ev.preventDefault(); const msg = fbm.value.trim(), err = document.getElementById('fbe'); if (!msg) return;
    const btn = document.getElementById('fbs'); btn.disabled = true; err.textContent = '';
    const {error} = await sb.from('feedback').insert({message: msg, category: fbc.value, page: S.view});
    if (error) { btn.disabled = false; return err.textContent = /feedback/i.test(error.message) && /relation|schema cache|does not exist/i.test(error.message) ? 'Feedback is not set up yet. Please email brendan@digitalmarketingwine.com instead.' : 'Could not send: ' + error.message; }
    d.querySelector('.modal').innerHTML = '<h2 id="fbt">Thank you</h2><p>Your feedback was sent.</p><div class="row"><button class="primary" id="fbd-ok">Close</button></div>';
    document.getElementById('fbd-ok').onclick = close; document.getElementById('fbd-ok').focus();
  };
}
function feedbackPanel(rows, err, pmail){
  if (err) return `<div class="card"><b>Feedback</b><p class="err small">${esc(err.message)}. Has migration 011 been applied?</p></div>`;
  const list = rows || [], open = list.filter(f => !f.resolved).length;
  const who = id => pmail[id] || 'Unknown tester';
  return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px"><b>Feedback</b><span class="small muted">${pl(open,'open item','open items')} · ${list.length} total</span></div>
    ${list.length ? `<table class="usage"><thead><tr><th>When</th><th>Tester</th><th>Type</th><th>Page</th><th>Feedback</th><th></th></tr></thead><tbody>${list.map(f => `<tr class="${f.resolved?'resolved':''}">
      <td class="small nowrap">${esc(new Date(f.created_at).toLocaleDateString('en-US',{month:'short',day:'numeric'}))}</td><td class="small">${esc(who(f.user_id))}</td>
      <td><span class="pill">${esc(FB_CATS[f.category]||f.category)}</span></td><td class="small muted">${esc(f.page||'')}</td>
      <td class="fbmsg">${esc(f.message)}</td>
      <td><button data-fbr="${f.id}" data-v="${f.resolved?0:1}">${f.resolved?'Reopen':'Mark done'}</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted small">No feedback yet. Testers can send it from the top bar.</p>'}</div>`;
}

// ---------- admin: invites + access ----------
async function adminView(){
  const body = document.getElementById('body');
  body.innerHTML = '<div class="main" style="height:calc(100vh - var(--chrome))">Loading…</div>';
  const [{data:inv, error:e1}, {data:profs, error:e2}] = await Promise.all([sb.from('allowed_emails').select('*').order('created_at'), sb.from('profiles').select('*')]);
  if (e1 || e2) return body.innerHTML = `<div class="main err">${esc((e1||e2).message)}</div>`;
  const pmail = Object.fromEntries(profs.map(p => [p.email.toLowerCase(), p]));
  const {data:usage, error:e3} = await sb.rpc('usage_summary', {p_days: 14});
  const usageHtml = usagePanel(usage, e3);
  const {data:fbRows, error:e4} = await sb.from('feedback').select('*').order('created_at', {ascending:false}).limit(200);
  const fbHtml = feedbackPanel(fbRows, e4, Object.fromEntries(profs.map(p => [p.id, p.email])));
  const roleSel = (id, cur) => `<select data-role="${esc(id)}" aria-label="Role for ${esc(id)}">${['admin','beta','member'].map(r=>`<option ${r===cur?'selected':''}>${r}</option>`).join('')}</select>`;
  const mfaSel = (id, cur, role) => role === 'admin' ? '<span class="small muted">Required</span>' : `<select data-mfa="${esc(id)}" aria-label="Two-factor for ${esc(id)}"><option value="1" ${cur?'':'selected'}>Required</option><option value="0" ${cur?'selected':''}>Not required</option></select>`;
  body.innerHTML = `<div class="main" style="height:calc(100vh - var(--chrome));max-width:1100px">
  ${usageHtml}
  ${fbHtml}
  <div class="card"><b>Invite someone</b><p class="small muted">They can then create an account at this site with that exact email, set up their sign-in. Two-factor (2FA) is required unless you choose "Not required" (beta testers only; admins always need 2FA). Roles: <b>admin</b> manages access, <b>beta</b> is a tester, <b>member</b> is a regular customer.</p>
  <form id="inv" style="display:flex;gap:8px;flex-wrap:wrap"><input type="email" id="iem" aria-label="Email to invite" placeholder="email@company.com" required style="min-width:260px"><select id="irole" aria-label="Role"><option>beta</option><option>member</option><option>admin</option></select><select id="imfa" aria-label="Two-factor"><option value="1">2FA required</option><option value="0">No 2FA (password only)</option></select><input id="inote" aria-label="Note" placeholder="Note (company, why)" style="min-width:200px"><button class="primary">Add invite</button></form><div class="err" id="ierr"></div></div>
  <div class="card" style="padding:0"><table><thead><tr><th>Email</th><th>Role</th><th>2FA</th><th>Status</th><th>Note</th><th></th></tr></thead><tbody>${inv.map(i => { const p = pmail[i.email];
    const status = !p ? '<span class="pill">Invited, not signed up</span>' : p.disabled ? '<span class="pill" style="background:#fde2e0;color:#a12622">Access paused</span>' : '<span class="pill t-tasting">Active</span>';
    const me = p && p.id === S.user.id;
    return `<tr><td>${esc(i.email)}${me?' <span class="muted small">(you)</span>':''}</td><td>${roleSel(i.email, i.role)}</td><td>${mfaSel(i.email, i.mfa_exempt, i.role)}</td><td>${status}</td><td class="small">${esc(i.note||'')}</td>
    <td class="nowrap">${p && !me ? `<button data-tog="${p.id}" data-dis="${p.disabled?0:1}">${p.disabled?'Restore access':'Pause access'}</button> ` : ''}${me?'':`<button class="link" data-rm="${esc(i.email)}">Remove</button>`}</td></tr>`; }).join('')}</tbody></table></div>
  <p class="small muted">Pause access cuts off data immediately but keeps the account and its grades. Remove deletes the invite (an existing account keeps working until paused). To reset someone's 2FA, delete their authenticator in the Supabase dashboard under Authentication &gt; Users.</p></div>`;
  body.querySelectorAll('[data-fbr]').forEach(el => el.onclick = async () => { const {error} = await sb.from('feedback').update({resolved: el.dataset.v === '1'}).eq('id', el.dataset.fbr); if (error) return alert(error.message); adminView(); });
  document.getElementById('inv').onsubmit = async e => { e.preventDefault();
    const email = iem.value.trim().toLowerCase(), role = irole.value;
    const {error} = await sb.from('allowed_emails').upsert({email, role, is_admin: role==='admin', mfa_exempt: role !== 'admin' && imfa.value === '0', note: inote.value.trim() || null}, {onConflict:'email'});
    if (error) return document.getElementById('ierr').textContent = error.message; adminView(); };
  body.querySelectorAll('[data-role]').forEach(el => el.onchange = async () => { const email = el.dataset.role, role = el.value;
    if (email === S.user.email.toLowerCase() && role !== 'admin' && !confirm('Remove your own admin role?')) return adminView();
    const {error} = await sb.from('allowed_emails').update({role, is_admin: role==='admin', ...(role==='admin' ? {mfa_exempt:false} : {})}).eq('email', email); if (error) return alert(error.message);
    const p = pmail[email]; if (p) await sb.from('profiles').update({role, is_admin: role==='admin', ...(role==='admin' ? {mfa_exempt:false} : {})}).eq('id', p.id); adminView(); });
  body.querySelectorAll('[data-mfa]').forEach(el => el.onchange = async () => { const email = el.dataset.mfa, exempt = el.value === '0';
    const {error} = await sb.from('allowed_emails').update({mfa_exempt: exempt}).eq('email', email); if (error) return alert(error.message);
    const p = pmail[email]; if (p) { const r = await sb.from('profiles').update({mfa_exempt: exempt}).eq('id', p.id); if (r.error) return alert(r.error.message); } adminView(); });
  body.querySelectorAll('[data-tog]').forEach(el => el.onclick = async () => { const {error} = await sb.from('profiles').update({disabled: el.dataset.dis === '1'}).eq('id', el.dataset.tog); if (error) return alert(error.message); adminView(); });
  body.querySelectorAll('[data-rm]').forEach(el => el.onclick = async () => { if (!confirm('Remove invite for ' + el.dataset.rm + '?')) return; const {error} = await sb.from('allowed_emails').delete().eq('email', el.dataset.rm); if (error) return alert(error.message); adminView(); });
}

// ---------- admin: beta usage ----------
function usageStatus(u){
  const T = USAGE_TARGETS, day = 86400000;
  const age = u.last_seen ? (Date.now() - new Date(u.last_seen)) / day : Infinity;
  const color = age <= T.greenDays ? 'green' : age <= T.amberDays ? 'amber' : 'red';
  const hits = [u.active_days >= T.activeDays, u.ad_views_7d >= T.adViewsPerWeek, u.filters_7d >= T.filtersPerWeek, u.grades_7d >= T.gradesPerWeek];
  const open = u.invited_at && (Date.now() - new Date(u.invited_at)) < 2 * day;
  const act = u.ad_views_first48h >= T.activationViews ? 'pass' : (open ? 'open' : 'fail');
  return {color, age, hits, score: hits.filter(Boolean).length, act, engaged: hits.filter(Boolean).length >= T.engagedMin};
}
function sparkline(arr){
  const n = arr.length, w = 84, h = 22, max = Math.max(1, ...arr), bw = w / n;
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Activity per day, last ${n} days: ${arr.join(', ')}">${arr.map((v,i) => { const bh = v ? Math.max(2, v / max * (h - 2)) : 1; return `<rect x="${(i*bw+0.5).toFixed(1)}" y="${(h-bh).toFixed(1)}" width="${(bw-1).toFixed(1)}" height="${bh.toFixed(1)}" rx="1" class="${v?'on':''}"/>`; }).join('')}</svg>`;
}
function usagePanel(rows, err){
  if (err) return `<div class="card"><b>Beta usage</b><p class="err small">${esc(err.message)}. Has migration 010 been applied?</p></div>`;
  const T = USAGE_TARGETS, list = (rows || []).map(u => ({u, s: usageStatus(u)}));
  const cnt = c => list.filter(x => x.s.color === c).length, eng = list.filter(x => x.s.engaged).length;
  const cell = (v, t, mark = '') => `<td class="num ${v >= t ? 'hit' : 'miss'}" title="Target ${t}">${v}${mark}</td>`;
  const label = {green:'Active', amber:'Slipping', red:'Inactive'};
  const body = list.map(({u, s}) => `<tr>
    <td><b>${esc(u.email)}</b>${u.note?`<div class="small muted">${esc(u.note)}</div>`:''}${u.disabled?' <span class="pill">paused</span>':''}</td>
    <td><span class="dot ${s.color}" aria-hidden="true"></span> <span class="small">${label[s.color]}</span>${s.engaged?' <span class="pill t-tasting">Engaged</span>':''}</td>
    <td class="small nowrap">${!u.signed_up ? 'Not signed up' : !u.last_seen ? 'No activity' : s.age < 1 ? 'Today' : Math.floor(s.age) + 'd ago'}</td>
    <td class="small nowrap act-${s.act}" title="${u.ad_views_first48h} ad views in the first 48 hours (target ${T.activationViews})">${s.act==='pass'?'✓ Yes':s.act==='open'?'Pending':'✗ No'}</td>
    ${cell(u.active_days, T.activeDays)}${cell(u.ad_views_7d, T.adViewsPerWeek)}${cell(u.filters_7d, T.filtersPerWeek)}${cell(u.grades_7d, T.gradesPerWeek)}
    <td class="num">${u.brands}</td>
    <td class="small">${(u.top_brands||[]).map(b => esc(b.name)).join(', ') || '<span class="muted">–</span>'}</td>
    <td>${sparkline(u.daily || [])}</td></tr>`).join('');
  return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px"><b>Beta usage</b>
    <span class="small muted">${pl(list.length,'tester','testers')} · <span class="dot green"></span>${cnt('green')} <span class="dot amber"></span>${cnt('amber')} <span class="dot red"></span>${cnt('red')} · ${eng} engaged (hit ${T.engagedMin} of 4 targets)</span></div>
    <p class="small muted">Last 14 days. Weekly columns cover the last 7 days. Status is by last seen: green within ${T.greenDays} days, amber within ${T.amberDays}, otherwise red. Numbers in green met the target. Targets are set in <code>USAGE_TARGETS</code> at the top of app.js.</p>
    ${list.length ? `<div style="overflow-x:auto"><table class="usage"><thead><tr><th>Tester</th><th>Status</th><th>Last seen</th><th title="${T.activationViews}+ ad views within 48 hours of invite">Activated</th>
    <th title="Days with a session, last 14 days (target ${T.activeDays})">Active days</th><th title="Ad detail views, last 7 days (target ${T.adViewsPerWeek})">Ad views</th><th title="Filters and searches, last 7 days (target ${T.filtersPerWeek})">Filters</th><th title="Grades saved, last 7 days (target ${T.gradesPerWeek})">Grades</th>
    <th title="Distinct brands viewed, last 14 days">Brands</th><th>Top brands</th><th>14 days</th></tr></thead><tbody>${body}</tbody></table></div>` : '<p class="muted">No beta testers invited yet.</p>'}</div>`;
}

// ---------- keyboard ----------
document.addEventListener('click', () => document.querySelector('.menu')?.remove());
document.addEventListener('keydown', e => {
  if (!S.user || S.view !== 'library' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { if (e.key==='Escape') document.activeElement.blur(); return; }
  const rows = visibleRows(), i = rows.findIndex(a => a.id === S.sel);
  if (e.key === '/') { e.preventDefault(); document.getElementById('q')?.focus(); }
  else if (e.key === 'j' || e.key === 'k') { const n = rows[i + (e.key==='j'?1:-1)] || rows[0]; if (n) { S.sel = n.id; S.page = Math.floor(rows.indexOf(n)/(S.mode==='grid'?36:PAGE)); libraryView(); } }
  else if (/^[1-5]$/.test(e.key) && S.sel) S.quickGrade?.(+e.key);
  else if (e.key === 'w' && S.sel) toggleWatch(S.ads.find(a=>a.id===S.sel).brand_id);
  else if (e.key === 'Escape') { S.refocus = S.sel; S.sel = null; libraryView(); }
});
boot();
