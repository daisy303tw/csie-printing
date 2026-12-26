# CSIE Printing

A new web page for the CSIE department's printing system. SavaPage still handles login, files, billing and printing. This page is only the front end and calls SavaPage's `/api`. The interface is in Traditional Chinese.

- `app/`: the page itself. Three static files, no dependencies. See [app/README.md](app/README.md) for deployment and security notes.
- `demo/demo.html`: a demo with fake data. Download it and open it in a browser. It makes no network requests.
- `demo/build.py`: rebuilds the demo. Run `python demo/build.py` after changing `app/`.

## Status

- Tried on the real system with test files: upload, preview, cost estimate, page ranges, reordering, deleting pages, merging files, PDF download, print history
- Login happens on SavaPage's own page (`/user`), so this page never handles passwords. It picks up the session afterwards.
- Not tried yet: **actually printing**, the login hand-off and logout on the real system, the CSP on the real domain
- Not done yet: English interface
- SavaPage's `/api` is not documented, so test again after every SavaPage upgrade

## What to look at when reviewing

- Session hand-off after login: `signedIn()` in `app/app.js`
- Sending jobs and avoiding duplicates: `print()`, `dto()`, `target()`
- Whether all user-supplied text is shown with `textContent`
