# Deployment

Only `index.html`, `style.css` and `app.js` go on the server.

## nginx

Add this to the server block of `printing.csie.ntu.edu.tw` and adjust the path. Not tested in production yet.

```nginx
location = /print { return 301 /print/; }
location ^~ /print/ {                      # ^~ so regex locations elsewhere cannot capture these files
    alias /srv/csie-printing/;
    index index.html;
    charset utf-8;
    limit_except GET { deny all; }
    # add_header here replaces every add_header inherited from the server block.
    # Repeat the server's own HSTS line here, exactly as the server sends it.
    add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" always;
    add_header X-Frame-Options DENY always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header Cross-Origin-Opener-Policy same-origin always;
    add_header Cache-Control "no-cache" always;
    location ~ ^/print/(?!(index\.html|style\.css|app\.js)?$) { return 404; }   # serve only the three files
}
```

## Security

- These files share an origin with SavaPage, so **anyone who can edit them can act as any logged-in user**. Files and directory owned by `root:root`, directory `755`, files `644`, no group or other write access on any parent directory. Deploy as root from a reviewed commit, never from a shared account's checkout, and never with `git clone` into the served directory.
- Have someone else review every change before it goes live. Do not add external scripts, fonts or analytics.
- Show user-supplied text (file names, error messages, history) with `textContent`, never `innerHTML`.
- This page has no password field. Users log in on SavaPage's own page. Do not turn on request body logging for `/api` in nginx or the back end, because SavaPage's login goes through it.
- The headers above protect only this page. SavaPage's own locations need their own hardening; that checklist is kept with the admins.

## Checking the deployed files

Run on the server from a checkout of the reviewed commit. Every line should say `ok`, and the directory should hold exactly these three files.

```sh
for f in index.html style.css app.js; do
  [ "$(git hash-object /srv/csie-printing/$f)" = "$(git rev-parse HEAD:app/$f)" ] && echo "ok $f" || echo "MISMATCH $f"
done
ls -A /srv/csie-printing
```

After deployment, check with `curl -I` that the headers are present on the page, on a 404 under `/print/`, and on `app.js`.
