/* CSIE Printing: a simpler print page for SavaPage. Must be served from the same origin as SavaPage,
   because it calls /api with SavaPage's session cookie. Set window.CSIE_TEST = true to block real print jobs. */
(() => {
  if (top !== self) throw Error('framed'); // never run inside another site's frame
  if (localStorage['csie.theme'] === 'dark') document.documentElement.dataset.theme = 'dark';
  const $ = s => document.querySelector(s), VIEWS = ['login', 'home', 'job', 'done', 'log', 'help'], PREVIEW = 12;
  let shape = '', costErr = false, lastTotal = 0, vanilla = true, merged = false, order = null, limit = PREVIEW, drawn = '';
  let user = localStorage['sp.auth.user.name'] || '', printer = null, tray = null, defaults = {}, conf = {}, jobs = [], sel = [], picked = new Set(), trouble = new Map(), tracking = 0, o = {}, costSeq = 0, costTimer, from = 'home', busy = false;

  // Showing the login view also drops everything that belonged to the previous user
  function wipe() { jobs = []; sel = []; picked = new Set(); trouble = new Map(); printer = null; tracking++; images.clear(); drawn = ''; ['#who', '#bal', '#pending', '#log', '#logAll', '#pages', '#dlist', '#jname', '#jmeta', '#dsum', '#askName', '#track'].forEach(s => $(s).replaceChildren()); }
  const show = v => { if (v === 'login') wipe(); VIEWS.forEach(x => $('#v-' + x).hidden = x !== v); $('#nav').hidden = v === 'login'; scrollTo(0, 0); };
  const say = t => { $('#msg').textContent = (t || '').replace(/。$/, ''); $('#msg').hidden = !t; };
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const text = html => { const d = new DOMParser().parseFromString(String(html ?? ''), 'text/html'); d.querySelectorAll('script,style,template').forEach(x => x.remove()); return d.body.textContent.replace(/\s+/g, ' ').trim().slice(0, 200); };

  // URLs that come back from the API must stay on this site and under the expected path
  const local = (u, prefix) => { if (typeof u !== 'string' || !u.startsWith(prefix)) throw Error('伺服器回傳的網址不正確'); return u; };
  const money = s => String(s ?? '').replace(/^\s*\$\s*/, 'NT$');

  async function api(request, extra = {}) {
    const r = await fetch('/api', { method: 'POST', redirect: 'error', body: new URLSearchParams({ request, webAppType: 'USER', ...(user && request !== 'login' ? { user } : {}), ...extra }) }).catch(() => { throw Error('連線中斷，請再試一次'); });
    const j = await r.json().catch(() => { throw Error('伺服器沒有正常回應，請再試一次'); });
    if (!j || !j.result) throw Error('伺服器沒有正常回應，請再試一次');
    if (j.result.code === '9') { show('login'); throw Object.assign(Error('請重新登入'), { fromServer: true, expired: true }); }
    if (j.result.code !== '0') throw Object.assign(Error(text(j.result.txt) || '發生錯誤，請再試一次'), { fromServer: true });
    return j;
  }
  // Files are addressed by position when writing, so right before every write check that the inbox still looks the way it did at the last lookup.
  // This narrows the gap to one request; a change from SavaPage's own page inside that gap cannot be detected from here
  const sig = j => j.jobs.map(x => x.title + '\u0000' + x.pages).join('\u0001') + '|' + j.pages.reduce((a, p) => a + p.pages, 0);
  async function still() { const j = await api('inbox-job-pages', { 'first-detail-page': '0', 'unique-url-value': String(Date.now()), base64: 'false' }); if (sig(j) !== shape) throw Object.assign(Error('檔案清單剛剛有變動，沒有執行，請再試一次'), { fromServer: true }); }
  // Identify documents by SavaPage's file id, not by position, so we never touch the wrong one
  async function loadJobs() {
    // SavaPage returns details for only a few pages at a time and lumps the rest together (sometimes across files), so ask again for the missing ones
    const ask = n => api('inbox-job-pages', { 'first-detail-page': String(n), 'unique-url-value': String(Date.now()), base64: 'false' });
    const [j, v] = await Promise.all([ask(0), api('inbox-is-vanilla')]), slots = [];
    const fill = r => { let g = 0; for (const p of r.pages) { const m = p.url.match(/\/j\/([^/]+)(?:\/p\/(\d+))?/) || []; slots[g] = { job: p.job, id: m[1], src: +(m[2] || 0), media: p.media }; g += p.pages; } return g; };
    const total = fill(j), starts = []; let at = 0; shape = sig(j);
    // vanilla: no page has been moved or deleted. Once edited, SavaPage refuses to print a single document, so use page ranges over the whole inbox
    vanilla = v.vanilla !== false; j.jobs.forEach(x => { starts.push(at); at += x.pages; });
    const need = vanilla ? starts.filter(g => g < total) : Array.from({ length: total }, (_, g) => g);
    for (const g of need) if (!slots[g]) { if (fill(await ask(g + 1)) !== total || !slots[g]) throw Error('檔案清單有變動，請重新整理'); }
    const stamp = Date.now(), tpl = local(j.url_template, '/page-image/'), url = n => tpl.replace('{0}', n).replace('{1}', stamp);
    jobs = j.jobs.map((x, i) => ({ index: i, title: x.title, pages: 0, landscape: !!x.landscapeView, media: x.media, mediaUi: x.mediaUi, sizes: new Set(), id: null, pos: [], src: [] }));
    if (vanilla) jobs.forEach((x, i) => { x.id = slots[starts[i]]?.id; for (let k = 0; k < j.jobs[i].pages; k++) { x.pos.push(starts[i] + k); x.src.push(k); } });
    slots.forEach((p, g) => { const x = jobs[p.job]; if (!x) return; x.sizes.add(p.media); if (!vanilla) { x.id = p.id; x.pos.push(g); x.src.push(p.src); } });
    jobs = jobs.filter(x => x.pos.length); // after reordering, deleted documents stay in the list with no pages
    jobs.forEach(x => { x.pages = x.pos.length; x.gone = j.jobs[x.index].pages - x.pages; x.img = n => url(x.pos[n]); });
    return jobs;
  }
  async function findAll(ids) { const all = await loadJobs(); return ids.map(id => { const f = all.find(x => x.id === id); if (!f) throw Error('找不到檔案，可能已經列印或刪除'); return f; }); }
  const find = async id => (await findAll([id]))[0];
  async function balance() { const j = await api('user-get-stats'); $('#bal').textContent = money(j.stats.accountInfo.balance); $('#who').textContent = user; }

  // SavaPage shows UTC; convert to Taiwan time, or leave as is if the format is unknown
  function when(s) {
    const m = s.match(/(\d{4})\/(\d+)\/(\d+)\s*(上午|下午)(\d+):(\d+)/); if (!m) return s;
    const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], (+m[5] % 12) + (m[4] === '下午' ? 12 : 0), +m[6]));
    return new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  }
  // Print history and balance changes are parsed from SavaPage's HTML. Most likely part to break after an upgrade
  async function records(kind, page, max) {
    const print = kind === 'print', input = print ? { select: { doc_type: 'PRINT' }, sort: { field: 'date', ascending: false } } : { select: { user_id: null, account_id: null, trxType: null, date_from: null, date_to: null, text: null }, sort: { field: 'TRX_DATE', ascending: false } };
    const r = await fetch(`/pages/${print ? 'DocLogPage' : 'AccountTrxPage'}?sp-app=USER`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ user, data: JSON.stringify({ page, maxResults: max, ...input }) }) }).catch(() => { throw Error('連線中斷，請再試一次'); });
    if (r.type === 'opaqueredirect') { show('login'); throw Error('請重新登入'); } // an expired session answers with a redirect
    if (!r.ok) throw Error('讀不到紀錄，請再試一次');
    const d = new DOMParser().parseFromString(await r.text(), 'text/html'), clean = x => (x?.textContent || '').replace(/\s+/g, ' ').trim(); let last = 1;
    if (d.querySelector('#sp-button-continue-after-expire')) { show('login'); throw Error('請重新登入'); }
    try { last = JSON.parse(d.querySelector('.json-rsp').textContent).lastPage || 1; } catch { /* no paging info: assume one page */ }
    const rows = [...d.querySelectorAll('ul[data-role=listview] > li')].map(li => {
      const w = [...li.querySelectorAll('div.sp-txt-wrap')], time = when(clean(li.querySelector('.ui-li-aside span')) || clean(li.querySelector('.ui-li-aside')));
      const info = (print ? clean(w[2]) : clean(w[0])).split('•').map(x => x.trim()), pages = info.find(x => /\d+ (頁|page)/i.test(x)) || '', at = info.findIndex(x => /#\s*\d+/.test(x)); // "工作 # 263 • 已完成": the status comes right after the job number
      if (print) return { title: clean(w[1]), pages, time, num: +(info[at]?.match(/\d+/)?.[0] || 0), state: at < 0 ? clean(w[2]?.querySelector('.sp-txt-valid, .sp-txt-warn, .sp-txt-error')) : info[at + 1] || '', sides: info.find(x => /^(單面|雙面)$/.test(x)) || '', cost: money(info.find(x => /^\$/.test(x)) || '') };
      const amount = clean(w[0]?.querySelector('[class*=sp-amount]')).replace(/\$ ?-/, '−NT$').replace(/^\$ ?/, '+NT$'), file = clean(w[0]?.querySelector('div')).replace(/^[^(]*\((.*)\)$/, '$1');
      return { title: clean(li.querySelector('h3')) + (file ? `：${file}` : ''), pages, time, cost: amount, left: `餘額 ${money(info[0])}` };
    });
    return { rows, last };
  }
  const grade = s => /完成|completed/i.test(s) ? 'good' : /取消|中止|中斷|失敗|錯誤|過期|cancel|abort|fail|error|expired/i.test(s) ? 'bad' : 'wait';
  const badge = (s, cls = grade(s)) => el('span', s, 'badge ' + cls);
  const line = (x, full) => { const li = el('li'); li.append(el('b', x.title), el('span', (full ? [x.pages, x.sides, x.cost, x.left, x.time] : [x.pages, x.time]).filter(Boolean).join(' · '))); if (x.state) li.append(badge(x.state)); return li; };
  async function loadLog() { const { rows } = await records('print', 1, 5); $('#log').replaceChildren(...(rows.length ? rows.map(x => line(x)) : [el('li', '還沒有列印紀錄', 'mute')])); $('#allLog').hidden = false; }
  let logKind = 'print', logPage = 1;
  async function openLog(kind, page = 1) {
    logKind = kind; logPage = page; show('log'); $('#logKind').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === kind)); if (page === 1) $('#logAll').replaceChildren(el('li', '載入中', 'mute')); $('#logMore').hidden = true;
    const { rows, last } = await records(kind, page, 20); if (page === 1) $('#logAll').replaceChildren();
    $('#logAll').append(...rows.map(x => line(x, true))); if (!$('#logAll').children.length) $('#logAll').append(el('li', '還沒有紀錄', 'mute')); $('#logMore').hidden = page >= last;
  }
  async function home() {
    tracking++; await loadJobs(); show('home');
    $('#pendingWrap').hidden = !jobs.length;
    $('#pending').replaceChildren(...jobs.map(f => { const li = el('li'), b = el('button', '預覽與列印', 'plain'); b.onclick = () => run(() => openJobs([f.id]));
      const label = el('label', null, 'pick'), c = el('input'); c.type = 'checkbox'; c.value = f.id; c.checked = picked.has(f.id); c.hidden = jobs.length < 2; c.onchange = () => { c.checked ? picked.add(f.id) : picked.delete(f.id); pick(); };
      label.append(c, el('b', f.title)); li.append(label, el('span', f.pages + ' 頁'), badge(...(trouble.get(f.id) || ['待列印', 'wait'])), b); return li; }));
    pick();
    await Promise.all([balance(), loadLog()]);
  }

  // Printing together needs at least two selected files
  function pick() {
    picked = new Set(jobs.map(x => x.id).filter(id => picked.has(id))); $('#pickRow').hidden = jobs.length < 2;
    $('#all').checked = picked.size === jobs.length; $('#together').disabled = picked.size < 2; $('#together').textContent = picked.size < 2 ? '一起列印選取的檔案' : `一起列印選取的 ${picked.size} 個檔案`;
  }

  // Printing one file, several files as separate jobs (apart), or several as one job (merged)
  const apart = () => sel.length > 1 && !merged, flat = () => sel.flatMap(job => job.pos.map((_, i) => ({ job, i }))), units = () => apart() ? sel.map(x => [x]) : [sel];
  async function openJobs(ids) {
    sel = await findAll(ids); merged = false; o = { copies: 1, duplex: 1, nup: 1, flip: 1, rot: 1, nogfx: 1 }; $('#range').value = ''; $('#big').checked = false; $('#v-job details').open = false;
    document.querySelectorAll('#v-job .seg').forEach(g => g.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', i === 0)));
    refresh(); show('job');
  }
  function refresh() {
    const many = sel.length > 1, cur = sel[0], odd = sel.filter(resize); order = null; limit = PREVIEW; images.clear(); drawn = '';
    $('#mergeRow').hidden = !many; $('#del').hidden = many; $('#rangeRow').hidden = $('#pdf').hidden = apart();
    $('#jname').textContent = many ? `${merged ? '合併' : '一起'}列印 ${sel.length} 個檔案` : cur.title;
    $('#jmeta').textContent = merged ? `共 ${flat().length} 頁\n所有檔案接成一份，後面的檔案會接著印，不會從新的一張紙開始` : many ? '每個檔案都用相同的設定、列印全部頁數，並照下面的順序分開送出\n這裡只顯示每個檔案的第 1 頁' : `共 ${cur.pages} 頁`;
    $('#fit').hidden = !odd.length; $('#fit').textContent = many ? `有 ${odd.length} 個檔案的紙張大小不是 A4，會縮放成 A4 列印` : odd.length && cur.sizes.size > 1 ? '這個檔案有不同大小的頁面，會縮放成 A4 列印' : `這個檔案的紙張大小是 ${cur.mediaUi || '其他尺寸'}，會縮放成 A4 列印`;
    controls(); calc();
  }
  // Load each page image once and move the same element around when options change
  const images = new Map();
  function image({ job, i }) {
    const key = `${job.id}/${i}`;
    if (!images.has(key)) { const im = el('img'); im.alt = `${job.title} 第 ${i + 1} 頁`; im.draggable = false; im.onerror = () => { const t = el('span', '無法預覽', 'noimg'); im.replaceWith(t); images.set(key, t); }; images.set(key, im); im.src = job.img(i); }
    return images.get(key);
  }
  function picks(spec, pages) { const a = []; if (isNaN(count(spec, pages))) return a; const s = new Set(); spec ? spec.split(',').forEach(p => { const [x, y] = p.split('-'); for (let i = +x; i <= (y === undefined ? +x : +y || pages); i++) s.add(i - 1); }) : Array.from({ length: pages }, (_, i) => s.add(i)); return [...s].sort((x, y) => x - y); }
  const GRID = { 1: [1, 1], 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3] };
  // Preview: each cell is one printed side, following pages per side, duplex and page range
  function draw() {
    const moving = !!order, many = sel.length > 1 && (moving || !merged), all = many ? sel.map(job => ({ job, i: 0 })) : flat(), list = order || (many ? sel.map((_, i) => i) : picks(spec(), all.length)), nup = moving || many ? 1 : o.nup;
    const key = JSON.stringify([list, nup, o.duplex, limit, moving, merged]); if (key === drawn) return; drawn = key;
    const faces = Math.ceil(list.length / nup), n = Math.min(faces, limit), wide = !many && sel[0].landscape, turn = nup === 2 || nup === 6, box = $('#pages'); // the sheet is landscape for 2 and 6 pages per side
    let [c, r] = GRID[nup]; if (turn && wide) [c, r] = [r, c];
    box.className = 'pages' + (nup > 1 && turn !== wide ? ' wide' : '');
    box.replaceChildren(...Array.from({ length: n }, (_, f) => {
      const fg = el('figure'), sheet = el('div', null, 'sheet'), cap = el('figcaption'), items = list.slice(f * nup, f * nup + nup);
      sheet.style.gridTemplate = `repeat(${r}, minmax(0, 1fr)) / repeat(${c}, minmax(0, 1fr))`; if (nup > 1 && turn !== wide || nup === 1 && wide) sheet.classList.add('flat');
      sheet.append(...items.map(i => image(all[i]))); fg.append(sheet, cap);
      if (moving) cap.append(...mover(f, list.length)), dragging(fg, f);
      if (many) cap.append(el('div', `${sel[items[0]].title}（${sel[items[0]].pages} 頁）`));
      else if (!moving) cap.textContent = (o.duplex === 2 ? `第 ${Math.floor(f / 2) + 1} 張${f % 2 ? '背面' : '正面'}` : nup > 1 ? `第 ${f + 1} 張` : '') + (nup > 1 ? `：${items[0] + 1}${items.length > 1 ? `–${items.at(-1) + 1}` : ''} 頁` : `${o.duplex === 2 ? '：' : ''}${items[0] + 1}`);
      return fg;
    }));
    $('#more').hidden = n >= faces; $('#more').textContent = `顯示更多（還有 ${faces - n} ${nup > 1 ? '面' : many ? '個' : '頁'}）`;
  }
  // Reordering happens on screen first; SavaPage is changed only on apply
  function moveTo(a, b) { b = Math.max(0, Math.min(order.length - 1, b)); if (a === b || isNaN(b)) return; order.splice(b, 0, order.splice(a, 1)[0]); draw(); }
  function mover(f, total) {
    const wrap = el('div', null, 'mover'), l = el('button', '←'), n = el('input'), r = el('button', '→'), what = sel.length > 1 ? '檔案' : '頁';
    l.disabled = f === 0; r.disabled = f === total - 1; l.setAttribute('aria-label', `往前移一個位置`); r.setAttribute('aria-label', `往後移一個位置`);
    n.value = f + 1; n.inputMode = 'numeric'; n.setAttribute('aria-label', `移到第幾個位置（目前第 ${f + 1} ${what === '頁' ? '頁' : '個'}）`);
    l.onclick = () => moveTo(f, f - 1); r.onclick = () => moveTo(f, f + 1); n.onchange = () => { const v = parseInt(n.value, 10); if (isNaN(v)) n.value = f + 1; else { moveTo(f, v - 1); if (n.isConnected) n.value = f + 1; } };
    wrap.append(l, n, r);
    if (sel.length === 1) { const x = el('button', '✕', 'cut'); x.setAttribute('aria-label', `刪除第 ${f + 1} 頁`); x.title = '刪除這一頁'; x.disabled = total === 1; x.onclick = () => { order.splice(f, 1); draw(); }; wrap.append(x); }
    return [wrap];
  }
  // Drag and drop: insert at the gap nearest the pointer, marked with a line
  let dragged = null;
  function dragging(fg, f) {
    fg.draggable = true;
    fg.ondragstart = e => { dragged = f; e.dataTransfer.setData('text/plain', ''); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => dragged === f && fg.classList.add('lifted')); };
    fg.ondragend = () => { dragged = null; fg.classList.remove('lifted'); $('#pages .gap')?.remove(); };
  }
  function gapAt(e) {
    const r = [...document.querySelectorAll('#pages figure')].map((x, i) => ({ i, ...x.getBoundingClientRect().toJSON() })), off = x => Math.max(x.top - e.clientY, e.clientY - x.bottom, 0);
    const near = Math.min(...r.map(off)), row = r.filter(x => off(x) === near), line = row.filter(x => Math.abs(x.top - row[0].top) < 5), next = line.find(x => e.clientX < (x.left + x.right) / 2), last = line.at(-1);
    return next ? { at: next.i, x: next.left, box: next } : { at: last.i + 1, x: last.right, box: last };
  }
  function dragOver(e) {
    if (dragged === null || !order) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    const g = gapAt(e), box = $('#pages'), b = box.getBoundingClientRect(), line = $('#pages .gap') || box.appendChild(el('i', null, 'gap')), half = 6; // half of the 12px gap between pages
    line.hidden = g.at === dragged || g.at === dragged + 1; // same position, nothing to mark
    line.style.cssText = `left:${g.x + (g.at === g.box.i ? -half : half) - b.left + box.scrollLeft - 2}px;top:${g.box.top - b.top + box.scrollTop}px;height:${g.box.height}px`;
  }
  function dropped(e) { if (dragged === null || !order) return; e.preventDefault(); const a = dragged, g = gapAt(e).at; dragged = null; $('#pages .gap')?.remove(); document.querySelector('.lifted')?.classList.remove('lifted'); moveTo(a, g > a ? g - 1 : g); }
  function arrange(on) {
    const contiguous = sel.length > 1 || sel[0].pos.every((p, i) => p === sel[0].pos[0] + i);
    if (on && !contiguous) return say('這個檔案的頁面和其他檔案混在一起，請到 SavaPage 原本的介面調整');
    order = on ? Array.from({ length: sel.length > 1 ? sel.length : sel[0].pages }, (_, i) => i) : null; controls(); say(''); if (on) draw(); else calc();
  }
  function controls() {
    const m = !!order, can = sel.length > 1 || sel[0].pages > 1; $('#arrange').hidden = m || !can; $('#arrange').textContent = sel.length > 1 ? '調整檔案順序' : '調整或刪除頁面'; $('#undel').hidden = m || sel.length > 1 || !sel[0].gone; $('#undel').textContent = `恢復刪除的 ${sel[0].gone} 頁和原本順序`; $('#apply').hidden = $('#cancel').hidden = $('#moveHint').hidden = !m; $('#moveHint').textContent = `把${sel.length > 1 ? '檔案拖到兩個檔案' : '頁面拖到兩頁'}中間放開，或按箭頭、直接輸入位置\n${sel.length > 1 ? '' : '按 ✕ 刪除那一頁，之後可以恢復\n'}完成後按「套用」`; $('#options').inert = m; $('#options').classList.toggle('off', m);
  }
  async function applyOrder() {
    if (sel.length > 1) { sel = order.map(i => sel[i]); return refresh(); }
    const whole = j => { if (!j.pos.every((p, i) => p === j.pos[0] + i)) throw Error('這個檔案的頁面和其他檔案混在一起，請到 SavaPage 原本的介面調整'); };
    let job = await find(sel[0].id); same(job, sel[0]); whole(job); await still(); const want = order.map(i => job.src[i]), cut = job.pos.filter((_, i) => !order.includes(i));
    try {
      if (cut.length) { await api('page-delete', { ranges: ranges(cut.map(p => p + 1)) }); job = await find(job.id); whole(job); }
      const now = job.src.slice(), base = job.pos[0];
      for (let i = 0; i < want.length; i++) { const at = now.indexOf(want[i], i); if (at < 0) throw Error('頁面有變動，請重新打開檔案'); if (at !== i) { await api('page-move', { ranges: String(base + at + 1), position: String(base + i + 1) }); now.splice(i, 0, now.splice(at, 1)[0]); } }
    } finally { sel = [await find(job.id)]; refresh(); }
    if (sel[0].src.join() !== want.join()) throw Error('沒有完全套用，請看左邊的預覽確認目前的頁面');
  }
  async function undelete() { const job = await find(sel[0].id); await still(); await api('inbox-job-edit', { ijob: String(job.index), data: JSON.stringify({ rotate: false, undelete: true }) }); sel = [await find(job.id)]; refresh(); }
  // SavaPage always prints in ascending page order, so for merged jobs move the files to the front if the inbox order differs from the screen
  async function gather(list) {
    const ids = list.map(x => x.id), sorted = x => x.flatMap(j => j.pos).every((p, i, a) => !i || p > a[i - 1]); let now = await findAll(ids); now.forEach((x, i) => same(x, list[i]));
    if (sorted(now)) return now;
    for (const id of ids.slice().reverse()) { const x = await find(id); if (x.pos.at(-1) !== x.pages - 1) { await still(); await api('page-move', { ranges: ranges(x.pos.map(p => p + 1)), position: '1' }); } }
    now = await findAll(ids); now.forEach((x, i) => same(x, list[i])); if (!sorted(now)) throw Error('檔案順序沒有排好，請重新打開再試一次'); return now;
  }
  // An unedited single file can be addressed directly; otherwise use page numbers over the whole inbox
  // An empty range means every page to SavaPage, so never send one for an invalid range
  const target = list => { const all = list.flatMap(x => x.pos), s = mine(), p = picks(s, all.length); if (!p.length) throw Error('頁數範圍格式不正確'); return list.length === 1 && vanilla ? { jobIndex: String(list[0].index), ranges: s && ranges(p.map(i => i + 1)) } : { jobIndex: '-1', ranges: ranges(p.map(i => all[i] + 1).sort((a, b) => a - b)) }; };
  const nameOf = list => list.length > 1 ? `${list[0].title} 等 ${list.length} 個檔案` : list[0].title;
  async function pdf() {
    if (isNaN(count(mine(), flat().length))) throw Error('頁數範圍格式不正確');
    const list = merged ? await gather(sel) : await findAll(sel.map(x => x.id)); list.forEach((x, i) => same(x, sel[i])); sel = list; refreshImages();
    const r = await fetch('/api?' + new URLSearchParams({ webAppType: 'USER', request: 'pdf', user, ...target(list), PdfOutDto: JSON.stringify({ removeGraphics: o.nogfx === 2, ecoprint: false, grayscale: false, rasterize: false, links: false }), unique: String(Date.now()) }), { redirect: 'error' }).catch(() => { throw Error('連線中斷，請再試一次'); });
    if (!/pdf/.test(r.headers.get('content-type') || '')) throw Error('無法下載 PDF，請重新打開檔案再試一次');
    const a = el('a'), url = URL.createObjectURL(await r.blob()); a.href = url; a.download = nameOf(list).replace(/\.[^.\s]{1,5}(?=$| 等 )/, '') + '.pdf'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function refreshImages() { images.clear(); drawn = ''; draw(); } // image URLs change after pages move
  function count(spec, pages) {
    if (!spec) return pages; const seen = new Set();
    for (const p of spec.split(',')) { const m = p.match(/^(\d+)(?:-(\d*))?$/); if (!m) return NaN; const a = +m[1], b = m[2] === undefined ? a : m[2] ? +m[2] : pages; if (a < 1 || b > pages || a > b) return NaN; for (let i = a; i <= b; i++) seen.add(i); }
    return seen.size;
  }
  // Spaces between numbers separate pages ("1 2" is pages 1 and 2, not page 12); full-width digits are accepted
  const spec = () => $('#range').value.normalize('NFKC').replace(/[、;]/g, ',').replace(/\s*([-,])\s*/g, '$1').trim().replace(/\s+/g, ',').replace(/,+$/, '');
  // If the file does not match the paper in the tray (e.g. Letter), SavaPage cannot pick a tray, so set the tray and scale to fit
  const resize = job => !!tray && (job.media !== tray.media || job.sizes.size > 1);
  // Format page numbers as "1-3,5"
  const ranges = a => { const out = []; for (let i = 0; i < a.length; i++) { let k = i; while (a[k + 1] === a[k] + 1) k++; out.push(k > i ? `${a[i]}-${a[k]}` : String(a[i])); i = k; } return out.join(','); };
  const mine = () => apart() ? '' : spec();
  const dto = (list, costOnly) => { const fit = list.some(resize), at = target(list); return {
    calcCostMode: costOnly, user, accountId: null, printer: printer.name, readerName: null, jobName: nameOf(list), jobIndex: at.jobIndex, landscapeView: list[0].landscape, pageScaling: fit ? conf.fit : conf.scaling,
    copies: o.copies, ranges: at.ranges, collate: true, removeGraphics: o.nogfx === 2, ecoprint: false, clearScope: at.jobIndex === '-1' ? 'PAGES' : 'JOBS', separateDocs: null, archive: false,
    options: { ...defaults, ...(fit ? { 'media-source': tray.source, media: tray.media } : {}), sides: o.duplex === 1 ? 'one-sided' : o.flip === 1 ? 'two-sided-long-edge' : 'two-sided-short-edge', 'number-up': String(o.nup), 'org.savapage.int-page-rotate180': o.rot === 2 ? '1' : '0' },
    delegation: null, jobTicket: false, jobTicketType: 'PRINT', jobTicketDomain: null, jobTicketUse: null, jobTicketTag: null, jobTicketCopyPages: null, jobTicketDate: null, jobTicketHrs: null, jobTicketMin: null, jobTicketRemark: null }; };
  function calc() {
    const ns = apart() ? sel.map(x => x.pages) : [count(spec(), flat().length)], e = $('#est'), go = $('#go'), seq = ++costSeq; clearTimeout(costTimer);
    $('#copies').textContent = o.copies; $('#flipRow').hidden = o.duplex === 1; go.disabled = true; go.textContent = '列印';
    if (ns.some(isNaN)) { e.textContent = `頁數範圍格式不正確，或超出 1-${flat().length}`; e.className = 'warn'; $('#bigWrap').hidden = true; return; }
    const sum = f => ns.reduce((a, n) => a + f(Math.ceil(n / o.nup)), 0) * o.copies, total = sum(x => x), sheets = sum(x => Math.ceil(x / o.duplex)); // every file starts on a new sheet
    draw();
    e.className = ''; e.textContent = `${apart() ? `${sel.length} 個檔案，共 ` : ''}${ns.reduce((a, n) => a + n)} 頁 × ${o.copies} 份，約 ${sheets} 張紙`; $('#bigWrap').hidden = total <= 100; o.sum = e.textContent; if (total !== lastTotal) { $('#big').checked = false; lastTotal = total; } // confirm again whenever the amount changes
    costTimer = setTimeout(async () => {
      try {
        const costs = [];
        for (const x of units()) { const j = await api('printer-print', { dto: JSON.stringify(dto(x, true)) }); if (seq !== costSeq) return; costs.push(money(text(j.dto && j.dto.cost))); }
        if (costs.some(c => !/\d/.test(c))) throw Error('無法試算費用，請再試一次');
        o.cost = addCosts(costs); go.textContent = `列印 · ${o.cost}`; go.disabled = total > 100 && !$('#big').checked; if (costErr) { say(''); costErr = false; } // only clear a message this estimate put up
      } catch (err) { if (seq === costSeq) { say(err.message); costErr = true; } }
    }, 350);
  }
  const addCosts = c => { if (c.length === 1) return c[0]; const n = c.map(x => parseFloat(x.replace(/[^\d.]/g, ''))); return n.some(isNaN) ? c.join(' + ') : c[0].replace(/[\d.,]+/, n.reduce((a, b) => a + b).toFixed(2)); };
  const same = (a, b) => { if (a.title !== b.title || a.pages !== b.pages || a.src.join() !== b.src.join()) throw Error('檔案內容有變動，請重新打開'); };
  // Send jobs one by one. Printed files are cleared and positions shift, so look them up again before each job. Stop on the first error and list each result
  async function print() {
    tracking++; $('#track').hidden = true; if (isNaN(count(mine(), flat().length))) throw Error('頁數範圍格式不正確');
    // What gets sent must be what the price was shown for
    const frozen = () => JSON.stringify([spec(), merged, o.copies, o.duplex, o.nup, o.flip, o.rot, o.nogfx]), snap = frozen();
    const list = units(); (await findAll(sel.map(x => x.id))).forEach((x, i) => same(x, sel[i]));
    if (window.CSIE_TEST) throw Error('測試模式：沒有送出列印');
    const last = await newest(), state = list.map(() => ['沒有送出', 'bad']), names = list.map(nameOf); let ok = 0, fail = null;
    for (const x of list) {
      let sending = false;
      try { const now = await gather(x); await still(); if (frozen() !== snap) throw Object.assign(Error('設定在送出前被更改，沒有送出'), { fromServer: true }); sending = true; await api('printer-print', { dto: JSON.stringify(dto(now, false)) }); state[ok++] = ['已送出', 'wait']; x.forEach(f => { picked.delete(f.id); trouble.delete(f.id); }); }
      catch (e) {
        const unsure = sending && !e.fromServer; if (unsure) x.forEach(f => picked.delete(f.id)); // unselect to avoid printing twice
        x.forEach(f => trouble.set(f.id, unsure ? ['無法確認有沒有送出', 'unsure'] : ['列印失敗', 'bad']));
        if (e.expired) throw Error(ok ? `登入已過期，前 ${ok} 個檔案已送出，其他沒有送出，請重新登入` : '請重新登入');
        if (list.length === 1) throw unsure ? Error('連線中斷，無法確認有沒有送出，請先回首頁看「最近的列印」') : e;
        fail = e; if (unsure) state[ok] = ['無法確認有沒有送出，請先看「最近的列印」', 'unsure']; break;
      }
    }
    $('#dtitle').textContent = fail ? `已送出 ${ok} 個檔案，共 ${list.length} 個` : '已送出列印工作'; $('.done').classList.toggle('part', !!fail);
    $('#dsum').textContent = fail ? fail.message.replace('，請再試一次', '') : `${o.sum}，${o.cost}`;
    const tags = state.map(s => badge(...s)); $('#dlist').replaceChildren(...names.map((n, i) => { const li = el('li'); li.append(el('b', n), tags[i]); return li; }));
    $('#pickup').hidden = !ok; show('done'); await balance().catch(() => {});
    track(names.slice(0, ok), tags, last);
  }
  // After sending, find records with a job number newer than before and update their status. If records cannot be read, skip tracking; printing is unaffected
  const newest = () => records('print', 1, 20).then(r => Math.max(0, ...r.rows.map(x => x.num)), () => null);
  async function track(names, tags, last) {
    const id = ++tracking, note = $('#track'), tell = (t, cls = '') => { note.textContent = t; note.className = cls; }; note.hidden = !names.length || last === null; if (note.hidden) return;
    const live = () => id === tracking; tell('正在等印表機回報，這裡會自動更新');
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 4000)); if (!live()) return; if ($('#v-done').hidden) continue; // paused while another view (help) is open
      const got = await records('print', 1, 20).catch(() => null); if (!live()) return; if (!got) continue;
      const rows = got.rows.filter(x => x.num > last).sort((a, b) => a.num - b.num), used = new Set();
      const mine = names.map(n => { const x = rows.find(x => x.title === n && !used.has(x)); if (x) used.add(x); return x; }); // match by title only, never by position, so another job's status is not shown as ours
      mine.forEach((x, k) => { if (x?.state) { tags[k].textContent = x.state; tags[k].className = 'badge ' + grade(x.state); } });
      const g = mine.map(x => x?.state ? grade(x.state) : 'wait'); if (g.includes('wait')) continue;
      return g.includes('bad') ? tell('有檔案沒有印出來，請看印表機面板上的訊息', 'warn') : tell(names.length < tags.length ? '已送出的檔案印好了，其他檔案還沒有列印' : '列印已完成，可以去取件了', 'ok');
    }
    tell('等了一段時間還沒有完成，請到印表機看面板上的訊息', 'warn');
  }
  async function upload(file) {
    if (!file) return; const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
    if (!conf.ext.includes(ext)) throw Error('不支援這種檔案，請先轉成 PDF');
    if (file.size > conf.max) throw Error('檔案超過 50 MB');
    const before = new Set((await loadJobs()).map(x => x.id)), label = $('#drop').firstChild, old = label.textContent; label.textContent = '上傳中…';
    try {
      const fd = new FormData(); fd.append(conf.field, file);
      const r = await fetch(conf.url + (ext === '.txt' ? `?${encodeURIComponent(conf.font)}=CJK` : ''), { method: 'POST', redirect: 'error', body: fd }).catch(() => { throw Error('上傳失敗，請重新整理後再試一次'); }), j = await r.json().catch(() => { throw Error('上傳失敗，請重新整理後再試一次'); });
      if (j.result.code !== '0') throw Error(text(j.result.txt) || '上傳失敗');
      // Open the file just uploaded, not whichever new file shows up first (another tab may be uploading too)
      for (let i = 0; i < 10; i++) { const fresh = (await loadJobs()).filter(x => !before.has(x.id)), f = fresh.find(x => x.title === file.name) || (i >= 3 ? fresh.at(-1) : null); if (f) return await openJobs([f.id]); await new Promise(s => setTimeout(s, 1000)); }
      throw Error('檔案已上傳，但還沒處理完，請稍後重新整理');
    } finally { label.textContent = old; }
  }
  // One tab at a time, so this page's own tabs cannot change the inbox under each other. While busy the page ignores mouse and keyboard
  const locked = f => navigator.locks ? navigator.locks.request('csie-inbox', f) : f();
  async function run(f) { if (busy) return; busy = true; document.body.classList.add('busy'); $('main').inert = true; say(''); try { await locked(f); } catch (e) { say(e.message); } finally { busy = false; document.body.classList.remove('busy'); $('main').inert = false; } }

  async function start() {
    const c = await api('constants', { authMode: '' }); conf = { url: local(c.webPrintUploadUrl, '/upload/'), field: c.webPrintUploadFileParm, font: c.webPrintUploadFontParm, ext: c.webPrintFileExt, max: c.webPrintMaxBytes, scaling: c.printScalingMatch.value, fit: c.printScalingClash.value };
    if (!user) return show('login');
    const q = await api('printer-quick-search-user', { dto: JSON.stringify({ filter: '', jobTicket: null, maxResults: 2 }) }); if (!q.dto.items.length) throw Error('目前沒有可用的印表機');
    printer = q.dto.items[0].printer; const d = await api('printer-detail', { printer: printer.name }); defaults = {}; tray = d.printer.mediaSources?.[0] || null;
    d.printer.groups.forEach(g => g.options.forEach(x => defaults[x.keyword] = x.defchoice));
    $('#prn').textContent = $('#prn2').textContent = printer.location ? `${printer.alias}（${printer.location}）` : printer.alias; await home();
  }

  // Login happens on SavaPage's own page, so this page never sees a password. SavaPage stores the username in localStorage after login
  // If the account changes in another tab, or the page comes back from the back/forward cache, start over so nothing of the previous user stays on screen
  const stored = () => localStorage['sp.auth.user.name'] || '';
  const signedIn = asked => { if (busy) return; if ($('#v-login').hidden) { if (stored() !== user) location.reload(); return; } if (stored()) run(() => { user = stored(); return start(); }); else if (asked) say('還沒有登入，請先按「前往登入」'); };
  addEventListener('storage', e => { if (e.key === 'sp.auth.user.name' || e.key === null) signedIn(); }); addEventListener('focus', () => signedIn());
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  $('#recheck').onclick = () => signedIn(true);
  $('#logout').onclick = e => { e.preventDefault(); run(async () => {
    // Clear this device even when the server cannot be reached or the session has already expired
    let failed = false; try { await api('logout', { dto: JSON.stringify({ authToken: localStorage['sp.auth.user.token'] || null }) }); } catch (err) { failed = !err.expired; }
    user = ''; delete localStorage['sp.auth.user.name']; delete localStorage['sp.auth.user.token']; show('login');
    if (failed) throw Error('這台裝置上的登入資料已清除，但無法確認伺服器已登出，請到 SavaPage 原本的介面確認'); location.reload(); }); };
  $('#drop').onclick = () => $('#file').click(); $('#file').onchange = e => { const f = e.target.files[0]; run(() => upload(f)).then(() => e.target.value = ''); };
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(n => addEventListener(n, e => { e.preventDefault(); $('#drop').classList.toggle('over', n === 'dragenter' || n === 'dragover'); if (n === 'drop' && !$('#v-home').hidden) run(() => upload(e.dataTransfer.files[0])); }));
  $('#plus').onclick = () => { if (busy) return; o.copies = Math.min(30, o.copies + 1); calc(); }; $('#minus').onclick = () => { if (busy) return; o.copies = Math.max(1, o.copies - 1); calc(); };
  ['duplex', 'nup', 'flip', 'rot', 'nogfx'].forEach(k => $('#' + k).onclick = e => { if (busy || !e.target.dataset.v) return; o[k] = +e.target.dataset.v; $('#' + k).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === e.target)); calc(); });
  $('#all').onchange = e => { document.querySelectorAll('#pending input').forEach(c => { c.checked = e.target.checked; c.checked ? picked.add(c.value) : picked.delete(c.value); }); pick(); };
  $('#together').onclick = () => run(() => openJobs(jobs.map(x => x.id).filter(id => picked.has(id))));
  $('#pages').ondragover = dragOver; $('#pages').ondrop = dropped; $('#pages').ondragleave = e => { if (!$('#pages').contains(e.relatedTarget)) $('#pages .gap')?.remove(); };
  $('#merge').onclick = e => { if (busy || !e.target.dataset.v) return; merged = e.target.dataset.v === '2'; $('#range').value = ''; $('#merge').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === e.target)); refresh(); };
  $('#pdf').onclick = () => run(pdf); $('#undel').onclick = () => run(undelete);
  $('#allLog').onclick = () => run(() => openLog('print')); $('#logKind').onclick = e => { if (e.target.dataset.v) run(() => openLog(e.target.dataset.v)); }; $('#logMore').onclick = () => run(() => openLog(logKind, logPage + 1));
  $('#arrange').onclick = () => arrange(true); $('#cancel').onclick = () => arrange(false); $('#apply').onclick = () => run(applyOrder); $('#more').onclick = () => { limit += PREVIEW; draw(); };
  $('#range').oninput = calc; $('#big').onchange = calc; $('#go').onclick = () => run(print);
  $('#del').onclick = () => { $('#askName').textContent = sel[0].title; $('#ask').showModal(); };
  $('#askNo').onclick = () => $('#ask').close(); $('#ask').onclick = e => { const r = $('#ask').getBoundingClientRect(); if (e.detail && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) $('#ask').close(); }; // clicking outside also cancels
  $('#askYes').onclick = () => { $('#ask').close(); run(async () => { const j = await find(sel[0].id); await api('inbox-job-delete', { ijob: String(j.index) }); await home(); }); };
  $('#home').onclick = $('#back').onclick = $('#logBack').onclick = $('#again').onclick = e => { e.preventDefault(); if (user && printer) run(home); };
  $('#helpLink').onclick = e => { e.preventDefault(); from = VIEWS.find(x => x !== 'help' && !$('#v-' + x).hidden) || from; show('help'); }; $('#helpBack').onclick = () => show(from);
  const theme = () => { $('#theme').textContent = document.documentElement.dataset.theme ? '淺色' : '深色'; }; theme();
  $('#theme').onclick = () => { const r = document.documentElement; if (r.dataset.theme) { delete r.dataset.theme; delete localStorage['csie.theme']; } else { r.dataset.theme = 'dark'; localStorage['csie.theme'] = 'dark'; } theme(); };
  run(start);
})();
