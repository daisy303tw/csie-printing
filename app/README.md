# Deployment

Only `index.html`, `style.css` and `app.js` go on the server.

## nginx

Add this to the server block of `printing.csie.ntu.edu.tw` and adjust the path. Not tested in production yet.

```nginx
location = /print { return 301 /print/; }
location /print/ {
    alias /srv/csie-printing/;
    index index.html;
    limit_except GET { deny all; }
    add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header Strict-Transport-Security "max-age=2419200" always;
    add_header Cache-Control "no-cache" always;
}
```

## Security

- These files share an origin with SavaPage, so **anyone who can edit them can steal passwords**. They should be owned by root and read-only for nginx.
- Have someone else review every change before it goes live. Do not add external scripts, fonts or analytics.
- Show user-supplied text (file names, error messages, history) with `textContent`, never `innerHTML`.
- This page has no password field. Users log in on SavaPage's own page. Do not turn on request body logging for `/api` in nginx or the back end, because SavaPage's login goes through it.

## Things only the server can guarantee

A source review (2026-12-27) raised these. None of them can be fixed in this page, and they apply to SavaPage's own `/user` page as well. Check them before going live.

- **CSRF**: SavaPage's requests carry no CSRF token and the `SP_JSESSIONID` cookie has no `SameSite` attribute. Whether SavaPage checks the request origin has not been tested with a logged-in session. Consider `proxy_cookie_flags SP_JSESSIONID samesite=lax;` (nginx 1.19.3+) or rejecting `POST` requests whose `Origin` is another site.
- **Access control**: requests include a `user` field. Test with two accounts that one cannot read or change the other's files, previews, PDFs, history or balance.
- **Logs**: the PDF download puts the username in the query string, as SavaPage's own page does. Make sure access logs are not widely readable.
- **Concurrent edits**: SavaPage addresses files by position, not by a stable id. This page looks the file up again right before each action, but a change from another tab in that instant could still hit the wrong file. SavaPage's own page has the same limit.
