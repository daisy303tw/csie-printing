"""Bundle app/ and fake data into demo/demo.html. No SavaPage connection, no login. Run again after changing app/."""
import re, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
r = lambda p: (R / p).read_text(encoding='utf8')
body = re.search(r'<body>\s*(.*?)\s*<script', r('app/index.html'), re.S)[1]
body = re.sub(r'<section id="v-login".*?</section>', '<section id="v-login" class="narrow" hidden><p>示範版不需要登入</p><button class="key" id="recheck">重新開始示範</button></section>', body, flags=re.S)  # no username or password fields in the demo
body = body.replace('<a href="/user">SavaPage 原本的介面</a>', 'SavaPage 原本的介面')
js = r('app/app.js').replace("if (top !== self) throw Error('framed');", "").replace("signedIn(true);", "location.reload();").replace("localStorage['sp.auth.user.name'] || ''", "'demo'")
assert "'demo'" in js and "location.reload();" in js and 'type="password"' not in body and 'href="/user"' not in body and "throw Error('framed')" not in js
fake = r('demo/fake.js')
out = f'''<!DOCTYPE html>
<html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'"><meta name="viewport" content="width=device-width, initial-scale=1"><title>CSIE Printing（示範）</title>
<script>if (localStorage['csie.theme'] === 'dark') document.documentElement.dataset.theme = 'dark'</script>
<style>{r('app/style.css')}
.demo{{margin:0;padding:.5rem 1rem;background:var(--off1);text-align:center;font-size:.95rem}}</style></head><body>
<p class="demo">示範版：檔案、餘額和費用都是假資料，不會真的上傳或列印，重新整理就會重來</p>
{body}
<script>{fake}</script>
<script>{js}</script></body></html>'''
(R / 'demo/demo.html').write_text(out, encoding='utf8', newline='\n')
