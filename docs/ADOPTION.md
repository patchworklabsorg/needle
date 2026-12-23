# Adding the bar to an app

Two halves, and they are independent. An app can do either one first.

- **Be findable**: serve a search endpoint with CORS, so the other apps can
  show your records. See [PROTOCOL.md](PROTOCOL.md).
- **Have a bar**: ship the module and the markup, so your people can search
  every app from here.

Quilt can do the first half only, until its content security policy allows
JavaScript. That is a decision about Quilt.

## Order

Weave first. It owns the people, it already serves the endpoint, and it is what
the other apps most need to reach. Then Krater, which has no bar at all and is
the case that proves the module works outside Rails.

| App | Endpoint today | Bar today | What it needs |
|---|---|---|---|
| Weave | `/admin/search.json` | a Stimulus copy | answer JSON, not redirects (see below); CORS headers; swap the copy for the module |
| Selvage | `/admin/search.json` | a Stimulus copy | check how it refuses, as for Weave; CORS headers; swap the copy for the module |
| Stash | none | a Stimulus copy | an endpoint; swap the copy for the module |
| Krater | none | none | an endpoint and a bar, both new |
| Quilt | none | none | an endpoint; a bar needs a CSP change first |

Each app is its own change in its own repo, in its own `wut` worktree, behind
its own review. Weave runs on alastor, so its merge needs Jasper's yes.

## Rails

1. Put `needle.js` and `needle.css` in the app's asset pipeline. Weave and
   Stash build JavaScript with bun; Selvage and Quilt use importmap.

2. Delete `app/javascript/controllers/command_bar_controller.js` and the
   `data-controller="command-bar"` attribute. The element replaces both.

3. Change `app/views/shared/_command_bar.html.erb` to the markup in
   [PROTOCOL.md](PROTOCOL.md). The static rows, the templates and the public id
   paste all stay as they are. The changes are:
   - wrap it in `<pw-command-bar>`
   - rename the Stimulus targets to the `data-command-bar-*` attributes
   - add the registry `<script type="application/json">`
   - move `theme` and `signout` onto the `command-bar:command` event

4. Add the CORS concern to the search controller, and make sure it runs
   **before** the authentication filters. A 401 that arrives without the CORS
   headers cannot be read by the bar and reads as "did not answer".

5. Make the endpoint answer JSON status codes. In Weave,
   `Admin::BaseController` refuses by redirecting (`require_admin` to
   `login_path`, `user_not_authorized` to `admin_root_path`). For a JSON
   request the search endpoint must answer 401 with no session and `[]` or 403
   for a signed-in person without the right. Without this, every ordinary
   member sees "Sign in to Weave" while already signed in to Weave.

6. Set `--cmdk-accent` and `--cmdk-accent-soft` to the app's lead patch in its
   `@theme` block.

7. Add the peers to `connect-src` in the content security policy.

### Keep these

They are in Weave today and must survive:

- Pasting a public id opens the record it names (`AdminPublicIdLookup`).
- The "Open in Selvage" rows (`SelvageLink`). They keep working and now open
  in a new tab, because the bar decides that from the row's origin. Once every
  app is in the registry, `SelvageLink` can go.
- Recent picks, the theme row and the sign out row.
- `data-command-bar-trigger` on the top bar button.
- The `j`/`k`/`Enter` list keys and `keyboard_hint`, which are separate.

## Krater (FastAPI and Jinja)

1. Copy `needle.js` and `needle.css` into `krater/web/static/`, next to
   `theme.js` and `local-time.js`.

2. Add a `/search.json` route that returns projects, proposals and machines the
   current user may see, through Krater's own `deps` authorization. Five rows
   per type, `[]` under two characters.

3. Add `CORSMiddleware` with the registry origins and
   `allow_credentials=True`.

4. Put the markup in `templates/base.html`, with the registry rendered from
   Krater's settings for the environment.

Krater is the case that proves the module needs no framework. If it works here
it works anywhere in Patchwork.

## Checks

For each app, in a browser, signed in:

- [ ] ⌘K opens the bar, Escape closes it, a click outside closes it.
- [ ] Typing filters the app's own static rows.
- [ ] A peer's rows appear, grouped under that app's name, marked "opens X".
- [ ] Enter on a peer row opens a new tab, and this tab does not move.
- [ ] Enter on a local row stays in this tab.
- [ ] Signed out of a peer: one row offers to sign in there.
- [ ] Signed in to a peer without the right: no rows from it, and no error.
- [ ] A peer that is stopped: one line, and the rest of the bar still works.
- [ ] The selected row follows the app's lead patch, not Weave's grape.
- [ ] A screen reader reads the row count, the label, the hint and "opens X".
