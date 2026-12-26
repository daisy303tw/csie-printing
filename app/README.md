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
- The password is sent only to `/api` on the same origin. It is never stored or logged. Do not turn on request body logging in nginx or the back end.
