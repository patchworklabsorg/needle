# The search protocol

What an app must serve to be found by the command bar in another app. This
extends the shape already in `internal-docs/design/components.md`. It does not
replace it: an app that serves the current shape is already correct, and only
needs the CORS headers.

## The endpoint

```
GET /search.json?q=<query>
Accept: application/json
```

Weave and Selvage already serve this at `/admin/search.json`. The path is in the
registry, so it does not have to be the same everywhere.

Rules:

- **GET only, and no side effects.** CORS is enforced by the browser, not by the
  server. A server that changes something on a GET is reachable from any site,
  whatever headers it sends.
- **Answer `[]` for a query under two characters.**
- **At most five rows per type.**
- **Answer as the signed-in person**, through the app's own policies. A person
  who may not see a record must not get it.
- **Answer `[]` when the person is signed in but has no right to search.** 403
  also works and reads the same way in the bar. An error message would tell the
  bar something the person may not be allowed to know.
- **Answer 401 when nobody is signed in.** The bar turns that into an offer to
  sign in.
- **Never redirect.** This is the rule most likely to be broken, because the
  usual Rails way to refuse is `redirect_to login_path`. Cross-origin, a
  redirect is opaque: the bar cannot read where it went or why, so it cannot
  tell "sign in here" from "you may not". It reports that the app did not
  answer. See the Weave note below.

### Status codes, and what the person sees

| The app answers | The bar shows |
|---|---|
| `200` with rows | the rows, under that app's name |
| `200 []` | nothing from that app, the same as no matches |
| `401` | one row: "Sign in to \<app\> to search it" |
| `403` | nothing from that app |
| a redirect | "\<app\> did not answer." |
| `500`, a timeout, or down | "\<app\> did not answer." |

### Weave needs a controller change, not only headers

`Admin::BaseController#require_admin` redirects a non-admin to `login_path`,
and `user_not_authorized` redirects a refused admin to `admin_root_path`. Both
are 302s. Left as they are, every ordinary member would be told to sign in to
an app they are already signed in to.

So `Admin::SearchController` must answer JSON for a JSON request: 401 with no
session, and `[]` or 403 for a signed-in person without the right. The CORS
filter must also run before the authentication filters, or the 401 itself
arrives without the headers and reads as "did not answer".

## The reply

A flat array. Each row:

```json
{
  "type": "user",
  "label": "Ada Lovelace",
  "hint": "ada@patchworklabs.org · PWL5A1B2C3D4",
  "path": "/admin/users/PWL5A1B2C3D4"
}
```

| Field | Required | What it is |
|---|---|---|
| `type` | yes | Groups the rows, and picks a `<template data-result-type>` if the host page has one. An unknown type still draws, as a plain row. |
| `label` | yes | What the person reads. |
| `hint` | no | The quiet text at the end of the row. |
| `path` | yes | A path on the answering app, or an absolute URL at any origin the registry names. Anything else is dropped. |

An app may point a row at another app. Weave does this today: a search that
finds a person also offers "Open this person in Selvage" for a moderator. The
bar names the app the row opens, not the app that answered it, and opens any
row that leaves the current app in a new tab.

`url` is accepted as a synonym of `path`. An object with a `results` array is
accepted in place of a bare array, so an app that wants to add metadata later
is not blocked.

## CORS

The answering app must allow exactly the origins in the registry:

```
Access-Control-Allow-Origin: https://krater.patchworklabs.org
Access-Control-Allow-Credentials: true
Vary: Origin
```

Never `*`. A wildcard is refused by the browser together with credentials, and
it would make a signed-in person's results readable by any site they visit.

Echo the request's `Origin` only after checking it against the registry, by
exact string. Not by suffix: `patchworklabs.org.attacker.com` ends with the
right letters. Weave's `config/environments/production.rb` already makes this
point about its host allowlist.

A preflight is not sent for this request as written (a GET with only `Accept`),
but answering `OPTIONS` the same way costs nothing and survives a later header.

### Rails

```ruby
# app/controllers/concerns/command_bar_cors.rb
module CommandBarCors
  extend ActiveSupport::Concern

  included do
    before_action :allow_command_bar_origin
  end

  private

  def allow_command_bar_origin
    origin = request.headers["Origin"]
    response.headers["Vary"] = [response.headers["Vary"], "Origin"].compact.join(", ")
    return unless CommandBar::REGISTRY.origins.include?(origin)

    response.headers["Access-Control-Allow-Origin"] = origin
    response.headers["Access-Control-Allow-Credentials"] = "true"
  end
end
```

### FastAPI

`CORSMiddleware` with `allow_origins` set to the registry list and
`allow_credentials=True`. Do not use `allow_origin_regex` for this, and never
`["*"]`.

## The id route

An app that owns public ids serves one more route:

```
GET /id/<public-id>
```

This is a **top-level navigation**, not a fetch, so it does not need CORS and
it may redirect freely.

| The case | What the app does |
|---|---|
| the id exists and the person may see it | redirect to the record |
| the id exists and the person may not | the app's usual refusal page, 403 or 404, whichever it already uses |
| the id is unknown or malformed | 404, with a page that says the id was not found |
| nobody is signed in | redirect to sign-in, and return here afterwards |

The last row is the difference from `search.json`, where a redirect is a bug.
Here a redirect to sign-in is correct, because the browser follows it in a tab
the person is looking at.

The bar never checks whether an id exists before it offers the row. It knows
only which app owns the shape, and it says so in the hint: "`usr_` is Weave".

## The registry

`registry/apps.json` holds one list per environment. The app's **server** picks
the environment and writes the matching list into the page:

```erb
<script type="application/json" data-command-bar-registry>
  <%= CommandBar.to_json_for_page.html_safe %>
</script>
```

The environment is the **app's own**. For Quilt, Stash and Selvage that is
`Rails.env`, because each has a real `staging` environment. Weave and Krater do
not: they run staging with the production setting, to get the production
checks, and tell it apart with their own switch. There `Rails.env` is the wrong
answer:

```ruby
def self.environment
  return "staging" if Weave.staging?        # WEAVE_ENV, not Rails.env
  return "production" if Rails.env.production?

  "development"
end
```

Reading `Rails.env` in those two gives staging the production list: its bar asks
the production apps, and production origins end up in staging's CORS allowlist.
Whichever an app uses, a test must pin it: see
[ADOPTION.md](ADOPTION.md#checks).

The browser never chooses its own peers. The registry is both the list of apps
to ask and the allowlist of origins a result may point at.

A key that starts with `$` is a note to whoever reads the file, not a field.
The server drops those keys before it writes the list into the page: the
browser has no use for them, and they are the only part of the file in prose.

### The fields

| Field | Required | What it is |
|---|---|---|
| `key` | yes | The app's name in `internal-docs/names.md`. |
| `name` | yes | What a person reads in a section heading. |
| `origin` | yes | Scheme, host and port. Both the CORS allowlist and the link allowlist. |
| `search` | no | The path of the search endpoint. An app without one is never asked, but may still be opened. |
| `hue` | no | A colour **token name** from `internal-docs/design/tokens.md`, such as `grape`. Not a colour value: each app resolves the token to its own value, so the bar stays inside the app's palette. |
| `prefixes` | no | The encoded-id prefixes this app owns. Matched only before an underscore. |
| `idPatterns` | no | The app's id shapes that are not encoded ids, as anchored patterns, matched without case. |

An `idPatterns` entry is a regular expression, so it is code in a data file.
The bar anchors it, caps it at 120 characters, and compiles each one on its own
inside a `try`, so a typo costs that app its id shapes and nothing else. This is
safe only because the registry is written by the app's own server from a file in
this repo, the same trusted path as the origin allowlist. **Never build a
registry from anything a person submits.**

`prefixes` and `idPatterns` are a hand copy of
`internal-docs/encoded-id-prefixes.md`. Add a prefix there first, in the pull
request that takes it, then here.

### Private additions

**This repo is public.** `registry/apps.json` carries only what is already
public: the apps whose own repos are public, and their prefixes.

Selvage and Quilt are private repos, so their prefixes are not in the file.
Their entries are there, with an empty `prefixes`, because the other apps still
need to know those origins exist in order to link to them.

An app in a private repo adds its own prefixes when it embeds the list:

```ruby
# config/initializers/command_bar.rb, in the private app
CommandBar::REGISTRY.extend_app("quilt", prefixes: %w[tup cnslq])
```

The merge happens on the app's own server, never in the browser. The rule is
one line:

> Whatever an app adds applies to its own entry only. An app may not add
> prefixes, origins or patterns for another app.

An app may only widen what the bar will *offer*, never what the bar will
*trust*: the origin allowlist stays the checked-in file, so a private app
cannot add an origin that results may point at.

The cost is that a person on Krater who pastes `tup_4kJ…` gets no id row,
because Krater's copy of the registry does not know Quilt owns `tup`. Quilt's
own bar routes it. If that becomes annoying, the fix is the internal API in
FEDERATION.md, which can serve the full table to an authenticated build.

## The element

```html
<pw-command-bar local-search="/search.json" app-name="Krater" person="4b7f…">
  <script type="application/json" data-command-bar-registry>…</script>

  <dialog class="cmdk" data-command-bar-dialog closedby="any" aria-label="Search and commands">
    <div class="cmdk-input-row">
      <input type="text" class="cmdk-input" id="command_bar_input"
             role="combobox" aria-expanded="true" aria-autocomplete="list"
             aria-controls="command_bar_list" aria-label="Search or jump to"
             autocomplete="off" spellcheck="false" data-command-bar-input>
      <span class="kbd">esc</span>
    </div>
    <div class="cmdk-list" id="command_bar_list" data-command-bar-list role="listbox" aria-label="Results">
      <div data-command-bar-static>
        <div class="cmdk-section" data-command-bar-recent hidden></div>
        <!-- the app's own pages and actions, one .cmdk-item each -->
      </div>
      <div data-command-bar-results></div>
      <p class="cmdk-empty" data-command-bar-empty hidden>Nothing matches.</p>
    </div>
    <div class="cmdk-foot">…</div>
  </dialog>
</pw-command-bar>
```

`local-search` is optional. An app with no search endpoint of its own still gets
a bar, with its static commands and every peer.

`person` names the signed-in person. It must be **unique to one account and never
change for it**: the account's id, or a digest of that id. A digest is the better
choice, because the bar only ever compares the value with itself, and it writes
the value to `localStorage` as soon as the key there does not already name this
person, so a raw id leaves a plain record of who last signed in on that device
even when nobody opens the bar. Never a display name or an
email: two people share a name, and both change. The bar keeps the
recent picks of that person only, so the next person to sign in at this browser
reads none of the labels and hints the last one collected (a project's status, a
member's email and public id).

How it holds to that:

- The stored copy carries the owner as `who`. As the page loads, the bar takes
  the key for this person with no picks in it, unless `who` already names them.
  That one write removes what the last person left, and the owner it leaves is
  what a tab opened earlier reads to find out that it is behind.
- The bar asks the browser again before it draws these rows, every time, not
  only when it opens: the box stays open while a person types, and each
  keystroke that empties it draws them again. It also asks when another tab
  writes the key (a `storage` event) and when the page comes back from the
  back/forward cache.
- A pick is written while the key belongs to this person, and also when nothing
  is stored at all, which is a browser that refuses to store. The tab that is
  behind writes nothing. A key that this page wrote and that has gone since,
  because the site's data was cleared, empties the list.
- Sign out leaves `{"who": "", "items": []}`: no picks and no person, and still
  an owner, because a second tab of the same person must be able to tell a sign
  out from a browser that stores nothing.
- A browser that refuses to store keeps the picks in the page and nowhere else.

The bar does the sign out part itself for a row with `data-command="signout"`,
before it fires the event. An app that signs a person out by any other route,
such as a button in its top bar, calls `forgetRecent()` on the element there.

Leave the attribute out and the bar keeps no picks, in either direction, and says
so in the console once for each time the element connects, which in a Turbo app
is once a visit. It still writes the empty copy that belongs to nobody, so
a page of an app that names nobody clears what another page of it stored.

Set it on the signed-in page only, and put no bar on the signed-out page. A bar
there with the person's own value still in it would take the key straight back
for the person who just left. (With no value it writes the empty copy, which is
harmless, but the page has nothing to search and nobody to search as.)

**Do not let a signed-in page be cached.** A page rendered for one person that
loads again later, out of the back/forward cache or a framework's snapshot, is
still that person's page: its `person` is theirs, so the bar takes the key for
them and the picks of whoever is signed in now are gone. Worse, a pick made on
that page is stored under the person the page was rendered for. The app stops
this where every other part of the problem is stopped: `Cache-Control: no-store`
on the signed-in pages, and `<meta name="turbo-cache-control" content="no-cache">`
in a Turbo app.

What the bar cannot see is a session that ends on the server: an expiry, or a
sign-out from another device. The page is still open, its own session is gone,
and nothing in the browser says so, so the picks in that page stay until another
person signs in and their page takes the key. An app that can tell (a 401 from
its own endpoint, a backchannel logout) calls `forgetRecent()` then.

The other thing the bar cannot reach is a sign-out from a page that carries no
bar: a gate the app shows before the person is let in, on a layout of its own.
`forgetRecent()` is a method on the element, and there is no element there. The
picks of the person who just left then stay in `localStorage` until a page
loads for somebody. Nothing is shown to that somebody, because their first page
claims the key before the bar draws anything, so what is left is the rows of a
browser nobody is signed in to, not a leak to the next person. An app that signs
people out from such a page either puts the bar on it, hidden, or accepts that.

An app leaves `search` out of **its own** entry when it writes the page's registry
block: the server drops that one key from the entry whose `key` is the app's own,
the same place it drops the `$` notes. **`apps.json` itself is not edited.** The
`search` of every app, this one included, is what the other apps' bars read to
reach it, and `check-registry.mjs` does not require the key, so deleting it there
would pass every check in needle and in each app, and quietly take this app out
of all the other bars. The
bar asks its own app through `local-search`, and decides a peer by comparing the
entry's origin with `window.location.origin`. Those two strings differ whenever
the app is served somewhere other than its registry origin: `127.0.0.1` in place
of `localhost`, a tunnel, a preview host. The entry would then become a peer of
itself, the page would ask itself through an origin its own `connect-src` does
not hold, and the bar would show the app twice, once saying it did not answer.
Keep the rest of the entry: its `prefixes` and `idPatterns` are how a pasted id
of the app's own finds its record.

### Commands the app owns

A static row with `data-command="theme"` fires a `command-bar:command` event on
the element instead of navigating. The app listens and does the work, so theme
and sign out stay the app's business:

```js
document.querySelector("pw-command-bar").addEventListener("command-bar:command", (event) => {
  if (event.detail.command === "theme") document.querySelector("[data-theme-toggle]").click()
})
```
