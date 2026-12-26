// Fake SavaPage: intercepts fetch and answers in the browser. Sends no network requests
(() => {
  const A4 = ['iso_a4_210x297mm', 'A4', 'iso-a4'], LT = ['na_letter_8.5x11in', 'Letter', 'na-letter']; let n = 0, bal = 500;
  const mk = (title, pages, m = A4) => ({ id: 'd' + ++n, title, pages, m }), jobs = [mk('作業三.pdf', 3), mk('期末報告.pdf', 8), mk('Lecture 5 slides.pdf', 24, LT)];
  let slots = [], edited = false; const add = j => { for (let i = 0; i < j.pages; i++) slots.push({ j, i }); }; jobs.forEach(add);
  let num = 263; const log = [{ n: 263, t: '上週作業.pdf', p: 2, d: new Date(Date.now() - 864e5) }], trx = [{ k: '初始分配', b: 502, d: new Date(Date.now() - 1728e5) }, { k: '印表機使用', b: 500, c: 2, p: 2, t: '上週作業.pdf', d: new Date(Date.now() - 864e5) }], sleep = ms => new Promise(r => setTimeout(r, ms));
  const page = (t, i) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="595" height="842"><rect width="595" height="842" fill="#fff"/><text x="60" y="90" font-size="28" font-family="sans-serif" fill="#222">${t.replace(/[&<>]/g, '')}</text>${Array.from({ length: 16 }, (_, k) => `<rect x="60" y="${140 + k * 38}" width="${k % 5 === 4 ? 260 : 470}" height="10" fill="#c9cdcb"/>`).join('')}<text x="290" y="805" font-size="20" fill="#666">${i}</text></svg>`);
  const stamp = d => { const h = d.getUTCHours(); return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()} ${h < 12 ? '上午' : '下午'}${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  const reply = (o, code = '0') => ({ ok: true, json: async () => ({ result: { code }, ...o }), text: async () => o });
  const list = (s, n) => { const x = []; (s || `1-${n}`).split(',').forEach(r => { const [a, b] = r.split('-'); for (let i = +a; i <= (b === undefined ? +a : +b || n); i++) x.push(i); }); return x; };
  const chosen = (i, s) => { const all = i === '-1' ? slots : slots.filter(x => x.j === jobs[+i]); return list(s, all.length).map(n => all[n - 1]); };
  // Minimal PDF for the download button; each page shows its original page number
  const pdf = pages => { const o = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']; pages.forEach((x, i) => { const c = `BT /F1 28 Tf 60 750 Td (CSIE Printing demo - page ${x.i + 1}) Tj ET`; o.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${c.length}>>stream\n${c}\nendstream`); }); let t = '%PDF-1.4\n'; const at = o.map((x, i) => { const p = t.length; t += `${i + 1} 0 obj\n${x}\nendobj\n`; return p; }), x = t.length; t += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`; return new Blob([t], { type: 'application/pdf' }); };
  // Previews: app.js builds URLs from url_template; swap them for fake pages when img.src is set
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v) { const m = String(v).match(/^\/page-image\/demo\/(\d+)/); if (m) { const x = slots[+m[1]]; v = page(x.j.title, x.i + 1); } src.set.call(this, v); } });
  window.fetch = async (url, { body } = {}) => {
    await sleep(120);
    if (String(url).startsWith('/pages/')) {
      const { page: n, maxResults: k } = JSON.parse(body.get('data')), esc = t => t.replace(/[&<>]/g, ''), print = String(url).includes('DocLog'), src = (print ? log : trx).slice().reverse();
      const rows = src.slice((n - 1) * k, n * k).map(x => print ? `<li><div class="sp-txt-wrap"></div><div class="sp-txt-wrap">${esc(x.t)}</div><div class="sp-txt-wrap">${x.p} 頁 • 工作 # <span>${x.n}</span> • <span>${Date.now() - x.d < 9000 ? '處理中' : '已完成'}</span> • ${x.s || '單面'} • $ ${(x.c ?? x.p).toFixed(2)}</div><p class="ui-li-aside"><span>${stamp(x.d)}</span></p></li>`
        : `<li><h3>${x.k}</h3><div class="sp-txt-wrap"><span>$ ${x.b.toFixed(2)}</span>${x.c ? ` • <span class="sp-amount-min">$ -${x.c.toFixed(2)}</span> • ${x.p} 頁 •<div>ARIEL (${esc(x.t)})</div>` : ''}</div><p class="ui-li-aside"><span>${stamp(x.d)}</span></p></li>`);
      return reply(`<span class="json-rsp">{"lastPage":${Math.ceil(src.length / k) || 1}}</span><ul data-role="listview">${rows.join('')}</ul>`);
    }
    if (String(url).startsWith('/api?')) { const q = new URLSearchParams(String(url).slice(5)); return { ok: true, headers: new Headers({ 'content-type': 'application/pdf' }), blob: async () => pdf(chosen(q.get('jobIndex'), q.get('ranges'))) }; }
    if (body instanceof FormData) { await sleep(500); const f = body.get('file'); const j = mk(f.name, 4); jobs.push(j); add(j); return reply({}); }
    const q = body.get('request'), dto = JSON.parse(body.get('dto') || '{}');
    if (q === 'constants') return reply({ webPrintUploadUrl: '/upload/webprint', webPrintUploadFileParm: 'file', webPrintUploadFontParm: 'font', webPrintFileExt: '.pdf .doc .docx .jpg .jpeg .png .bmp .tif .tiff .txt .rtf .gif'.split(' '), webPrintMaxBytes: 5e7, printScalingMatch: { value: 'AUTO' }, printScalingClash: { value: 'FIT' } });
    if (q === 'user-get-stats') return reply({ stats: { accountInfo: { balance: '$ ' + bal.toFixed(2) } } });
    if (q === 'printer-quick-search-user') return reply({ dto: { items: [{ printer: { name: 'ARIEL', alias: 'ARIEL', location: 'Next to Elsa' } }] } });
    if (q === 'printer-detail') return reply({ printer: { groups: [], mediaSources: [{ media: A4[0], source: 'tray-1' }] } });
    if (q === 'inbox-job-pages') return reply({ url_template: '/page-image/demo/{0}', jobs: jobs.map(j => ({ title: j.title, pages: j.pages, media: j.m[0], mediaUi: j.m[1] })), pages: slots.map(x => ({ job: jobs.indexOf(x.j), pages: 1, media: x.j.m[2], url: `/j/${x.j.id}/p/${x.i}` })) });
    if (q === 'inbox-is-vanilla') return reply({ vanilla: !edited });
    if (q === 'page-move') { const p = body.get('position') - 1, take = chosen('-1', body.get('ranges')), before = slots.slice(0, p).filter(x => !take.includes(x)), rest = slots.filter(x => !take.includes(x) && !before.includes(x)); slots = [...before, ...take, ...rest]; edited = true; return reply({}); }
    if (q === 'page-delete') { const cut = chosen('-1', body.get('ranges')); slots = slots.filter(x => !cut.includes(x)); edited = true; return reply({}); }
    if (q === 'inbox-job-edit') { const j = jobs[+body.get('ijob')], at = slots.findIndex(x => x.j === j); slots = slots.filter(x => x.j !== j); slots.splice(at, 0, ...Array.from({ length: j.pages }, (_, i) => ({ j, i }))); return reply({}); }
    if (q === 'inbox-job-delete') { const j = jobs.splice(+body.get('ijob'), 1)[0]; slots = slots.filter(x => x.j !== j); return reply({}); }
    if (q === 'printer-print') {
      const take = chosen(dto.jobIndex, dto.ranges), cost = Math.ceil(take.length / dto.options['number-up']) * dto.copies;
      if (dto.calcCostMode) return reply({ dto: { cost: '$ ' + cost.toFixed(2) } });
      if (cost > bal) return reply({ result: { code: '2', txt: '餘額不足' } });
      const whole = dto.clearScope === 'JOBS' ? slots.filter(x => x.j === take[0].j) : take, d = new Date(); bal -= cost; slots = slots.filter(x => !whole.includes(x)); jobs.splice(0, jobs.length, ...jobs.filter(j => slots.some(x => x.j === j)));
      log.push({ n: ++num, t: dto.jobName, p: take.length, c: cost, s: dto.options.sides === 'one-sided' ? '單面' : '雙面', d }); trx.push({ k: '印表機使用', b: bal, c: cost, p: take.length, t: dto.jobName, d }); return reply({});
    }
    return reply({});
  };
})();
