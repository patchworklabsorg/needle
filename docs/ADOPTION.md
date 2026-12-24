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
| Stash | none | a Stimulus copy | an endpoint; swap the copy for the module; an `/id/` route for `aud`, `evt` and `rpt`, which today have index pages only |
| Krater | none | none | an endpoint and a bar, both new |
| Quilt | none | none | an endpoint; a bar needs a CSP change first |

Each app is its own change in its own repo, in its own `wut` worktree, behind
its own review. Weave runs on alastor, so its merge needs Jasper's yes.

## Vendoring

The five apps have three asset pipelines between them, so there is no package
manager they all share. Each app copies the files in and pins the version:

```bash
scripts/vendor.sh ../weave/vendor/needle
```

That writes `needle.js`, `needle.css`, `apps.json` and `NEEDLE-VERSION`, which
records the version and a hash of each file. Copy `scripts/check-vendored.sh`
into the app and run it in the app's CI, so a hand edit to the copy fails the
build instead of drifting quietly.

Already vendored before this? A `NEEDLE-VERSION` with only two hash lines is a
copy from before `apps.json` joined the check. Re-run `vendor.sh`, point the
app's reader at `vendor/needle/apps.json`, delete the app's own copy, and copy
`check-vendored.sh` again.

`apps.json` is vendored with the code and is read from that directory, not
copied into the app's own config. It is the CORS allowlist and the link
allowlist, so an edit on one side changes who may read a person's search
results in that app. Keeping it next to the code puts it under the same hash
check.

## Rails

1. Vendor the files as above and point the asset pipeline at them. The four
   Rails apps do not share one:

   | App | Pipeline | What step 1 is |
   |---|---|---|
   | Weave, Stash | propshaft + jsbundling (bun) | nothing: `import "../../vendor/needle/needle.js"` resolves by relative path |
   | Selvage | propshaft + importmap | `config.assets.paths << Rails.root.join("vendor/needle")`, then `pin "needle", to: "needle.js"`. `vendor/needle` is on no default asset path, so without that line the pin serves a 404 in production |
   | Quilt | propshaft, no JavaScript at all | Quilt needs a JavaScript setup before it can have a bar. It can serve the endpoint today |

2. Delete `app/javascript/controllers/command_bar_controller.js` and the
   `data-controller="command-bar"` attribute. The element replaces both.

3. Change `app/views/shared/_command_bar.html.erb` to the markup in
   [PROTOCOL.md](PROTOCOL.md). The static rows, the templates and the public id
   paste all stay as they are. The changes are:
   - wrap it in `<pw-command-bar>`
   - rename the Stimulus targets to the `data-command-bar-*` attributes
   - add the registry `<script type="application/json">`. The server drops
     `search` from **this app's own** entry as it writes the block, next to where
     it drops the `$` notes, and leaves `apps.json` alone (see PROTOCOL.md, "The
     element": with that key the bar asks itself as a peer at any origin that is
     not the registry's, and deleting it from `apps.json` would take this app out
     of every other app's bar)
   - set `person` to a value that is stable for the signed-in person, or the bar
     keeps no recent picks and says so once in the console. Weave's `p_id`
     digested is one. Recent picks are in "Keep these" below, so an app that
     leaves this out loses them.
   - move `theme` and `signout` onto the `command-bar:command` event. The bar
     drops the recent picks for its own sign out row. Call `forgetRecent()` on
     the element from any other way the app signs a person out, such as the top
     bar's button, so nothing of theirs is left for the next person here.

4. Add the CORS concern to the search controller, and make sure it runs
   **before** the authentication filters. A 401 that arrives without the CORS
   headers cannot be read by the bar and reads as "did not answer".

5. Make the endpoint answer JSON status codes. In Weave,
   `Admin::BaseController` refuses by redirecting (`require_admin` to
   `login_path`, `user_not_authorized` to `admin_root_path`). For a JSON
   request the search endpoint must answer 401 with no session and `[]` or 403
   for a signed-in person without the right. Without this, every ordinary
   member sees "Sign in to Weave" while already signed in to Weave.

6. Set `--cmdk-accent` and `--cmdk-accent-soft` to the app's own accent token,
   the one its buttons and links already use. This is not the `hue` the registry
   gives the app: that hue is the label peers put on the app's section, and the
   five are different so that five sections are told apart. Krater's hue is
   `sky` and its accent is grape, and both are right.

7. Add the peers to `connect-src` in the content security policy.

8. Answer `/id/<id>` for **every** shape in the app's own `idPatterns`, not only
   for its encoded ids. The bar reads those patterns and draws "Open … in <app>"
   as the first row, selected, so Enter goes straight to this route from any app
   in Patchwork. A shape the route cannot resolve is a dead row under Enter, and
   the bar cannot know that: it never asks the app whether the id exists.

   Weave had exactly this. Its pattern covers the `PWL…` Weave ID, which carries
   no prefix and no separator, so the lookup that splits an encoded id on `_`
   could not be asked about it and the route answered 404. The search endpoint
   resolved the same id by another path, so one row worked and the other did
   not. Resolve a merged or renamed id to the record it now names, and keep the
   404 for an id the person may not open: it must look the same as one that does
   not exist.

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

1. `scripts/vendor.sh ../krater/krater/web/static/vendor/needle`, next to
   `theme.js` and `local-time.js`. `needle.js` is an ES module, so load it with
   `<script type="module" src=...>`, not a plain `<script src>`.

2. Add a `/search.json` route that returns the projects the current user may
   see, through Krater's own `deps` authorization. Five rows, `[]` under two
   characters. Boxes come later, in krater#245: their pages gate on
   `teams.on_team` (accepted members only, not invited) and on `compute_on`, so
   they need their own clause, not the projects one.

3. Set the CORS headers in the route, on every answer it returns, the refusals
   included. Not `CORSMiddleware`: added to the app it would let a peer read
   every Krater route with the person's cookie, and this is the one route meant
   to answer a peer. Nothing can be promised for a failure raised before the
   route (a 400 from a validation handler, a 500): the bar reads those as "did
   not answer", which is the right reading.

4. Put the markup in `templates/base.html`, with the registry rendered from
   Krater's settings for the environment. Leave `search` out of Krater's own
   entry, and set `person` (see PROTOCOL.md, "The element").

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
- [ ] The selected row follows the app's own accent token.
- [ ] After a sign out, the next person to sign in sees no recent picks.
- [ ] Sign out with the top bar's button, with a second tab left open on this
      app, then press the key in that tab: no recent picks there either. That
      route is not the bar's row, so it is the app that must call
      `forgetRecent()`.
- [ ] The vendored copy is new enough to read `person`. An app that sets the
      attribute on an older copy keeps one list for the whole browser, the hash
      check passes, and nothing warns.
- [ ] A signed-in page is not cached: `Cache-Control: no-store`, and
      `<meta name="turbo-cache-control" content="no-cache">` in a Turbo app. A
      page rendered for one person that loads again takes the recent-pick key
      back for them (PROTOCOL.md, "The element").
- [ ] The bar never lists the app itself as a peer, at `127.0.0.1` as well.
- [ ] A screen reader reads the row count, the label, the hint and "opens X".
- [ ] The console shows no content security policy error.
- [ ] On staging, the bar asks the staging peers and nothing in production.

And in the app's own tests:

- [ ] The search endpoint refuses everyone the old route guard refused, one
      example per condition. Moving a route out of a guard is the easy mistake:
      a router-level guard runs before any controller, so a controller fix for
      it never executes.
- [ ] Staging picks the staging registry block. An app that runs staging with
      `RAILS_ENV=production` must not read the environment from `Rails.env`.
- [ ] `check-vendored.sh` passes.
