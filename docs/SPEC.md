# Needle: the universal command bar

Working name. The name is not chosen yet; see [Naming](#naming).

## The one idea

⌘K in any Patchwork app searches every Patchwork app, and opens the answer
where it lives.

A person on Krater who looks for a member does not need to know that Weave owns
the people. They type the name, press Enter, and Weave opens in a new tab on
that person's page. If they may not see that person, the row is not there.

## What this project is, and is not

Needle is **one dependency-free ES module, one stylesheet and one registry**. It
is not a service. Nothing new is deployed, and no new host answers at runtime.

This matters because of one constraint, below.

## The constraint that decides the design

"The results the person may see" can only be answered by the app that owns the
records, acting as the real signed-in person.

Weave already does this. `Admin::SearchController` runs every query through
`policy_scope` and `authorize :page, :search?`, so the rows come back shaped by
`app/policies/admin` for that one person. The same is true of each other app for
its own records.

Two designs are ruled out by this:

1. **An app re-implementing another app's policy.** Krater would have to know
   Weave's rules for who may see a user, and keep up with them. It would be
   wrong within a week, and wrong in the direction of showing too much.

2. **A broker service that searches on the person's behalf.** Weave's service
   API (`Api::V1::BaseController`) authenticates an `X-Api-Key` and knows only
   which *service* is calling. It carries no user identity. A broker holding
   that key would get admin-wide results and would then have to filter them
   itself, which is design 1 with an extra hop and a very attractive credential.

So each app answers for itself, as the person, and the bar only asks and draws.

## How the browser reaches the other apps

Every Patchwork app lives on `*.patchworklabs.org`. The vhosts in `infra`
confirm it: `weave`, `krater`, `quilt`, `stash` and `selvage`, each with a
`-staging` twin. Two of them, for example `krater.patchworklabs.org` and
`weave.patchworklabs.org`, are **different origins on the same site**.

That distinction is the whole transport:

- Different origins, so the peer must send CORS headers to let the reply be
  read.
- The same site, so a `SameSite=Lax` session cookie is still sent. Every app
  uses `same_site: :lax` today (`config/initializers/session_store.rb`).

So the bar calls the peer's own search endpoint with `credentials: "include"`,
and the peer answers as whoever is signed in there. Nothing is told to the peer
about who the person is here, and no token is minted, exchanged or stored.

This is not free. Read [what it widens](#what-this-widens) before adopting it in
Weave.

```
  Krater tab                          Weave
  ──────────                          ─────
  ⌘K, "ada"
    ├─ GET krater/search.json         (same origin, own cookie)
    └─ GET weave/admin/search.json ──► checks _weave_session
       credentials: include           authorize :page, :search?
                                      policy_scope(User).search("ada")
    ◄─────────────────────────────────  [ { type: "user", … } ]
  Enter ─► window.open(weave url, "_blank", "noopener")
```

### What happens when the person is not signed in to a peer

The peer answers 401. The bar draws one row, "Sign in to Weave to search it",
which opens that app. Signing in there is the thing that makes its rows appear,
so the bar says so instead of showing nothing and looking broken.

A peer that *redirects* instead of answering 401 is a different case, and it is
the one Weave falls into today. Cross-origin a redirect is opaque, so the bar
cannot read why it happened and must not guess: it reports that the app did not
answer. Weave's search endpoint has to answer JSON status codes before it joins
the registry. See [PROTOCOL.md](PROTOCOL.md#weave-needs-a-controller-change-not-only-headers).

### What happens when a peer is slow or down

Each peer has its own 2.5 second deadline and its own error handling. Results
are drawn as each app answers, so a dead app costs only its own rows and one
line of text. This is verified in the harness with `?dead=1`.

## A pasted id needs nobody

Not every answer needs a search. `internal-docs/encoded-id-prefixes.md` says a
prefix belongs to one model in one app, which makes prefix to app a fact the
whole company already agrees on. So when a person pastes `usr_k5qx9z` the bar
can say "Open `usr_k5qx9z` in Weave" with no request to any app, above the
results that are still arriving.

It does not claim the record exists. The app that owns the id decides that, on
the page that opens.

Two id shapes, and the difference matters:

- **Encoded ids**, `prefix_body`. The bar matches the prefix **only before an
  underscore**, because the separator is the whole rule. Without it, `session`
  reads as the live prefix `ses`, `capture` as `cap` and `appears` as `app`, so
  ordinary words would be offered as ids.
- **The other schemes**, which are not encoded ids and have no prefix to take:
  Weave's `PWL…`, Krater's `PTN-1234`, Quilt's `QLT-<type>-<id>`. Each app
  names its own in the registry as an anchored pattern.

The registry's `prefixes` and `idPatterns` are a hand copy of
`encoded-id-prefixes.md`. That copy will drift, and that drift is the concrete
case for serving these facts from one place. See "The internal API" below.

A pattern may differ per environment, which is why the registry is per
environment. Weave's user id is `PWL` and ten characters in production, and
`SPWL` and ten on staging, so a staging id can never pass for a real one
(`Weave.p_id_prefix`).

## What this widens

Allowing an origin in the CORS list lets **any script running on that origin**
read Weave's admin search as the admin who is visiting. Not only the command
bar: anything on the page.

So the allowlist is a statement that each listed app is trusted with the
results of every other app's search, for whoever is signed in to both. Today
that is five apps the same people build, which is why this is acceptable. Two
things follow:

- An app that renders content other people wrote must not be on the list until
  that content is known not to run script on the app's own origin. **Stash is
  an archive of web pages.** Check which origin serves an archived page before
  Stash goes in the list. An archive served from the app's own origin is a
  reason to refuse.
- Adding a sixth app to the list is a security decision, not a configuration
  change.

This is the real cost of the design, and it is the one thing to argue about in
the Weave pull request.

## Trust and what can go wrong

| Risk | What stops it |
|---|---|
| Any site on the internet reading a person's search results | The peer's CORS allowlist is the registry, by exact origin. `Access-Control-Allow-Credentials` forbids a wildcard, so this cannot be relaxed by accident. |
| A peer, or a typo in the registry, sending people to another site | A row may only point at an origin the registry names (`#safeUrl`). `javascript:` and `data:` URLs are dropped. |
| A search endpoint being used to change something | The endpoint is GET and must stay free of side effects. CORS is enforced in the browser, not on the server, so a server that acts on a GET is reachable cross-site whatever its headers say. |
| One app's rows leaking who exists in another | Each app filters with its own policies. A person signed in without the right gets `[]`, not an error, so the bar cannot tell the difference between "nothing matches" and "not allowed", and neither can the person. |

### The silence is on purpose

An app that refuses says nothing, while an app that is down says "did not
answer". That asymmetry is deliberate, and it is the right way round:

- "You may not search Weave" is itself a fact about a person's standing. Saying
  it would leak the thing the refusal protects, and it would say it on every
  keystroke.
- "Weave did not answer" is a fact about a machine. It tells the person their
  results are incomplete, which they need in order to trust the list.

The cost is real: a person with no rights anywhere cannot tell the bar from a
broken one. A line in each app's own help page is the place to fix that, not
the bar.
| The new tab reaching back into the old one | `window.open(url, "_blank", "noopener")`. |

## What this replaces

Three apps carry a copy of the same Stimulus controller today: `weave`,
`selvage` and `stash`. They have already drifted. `krater` and `quilt` have no
bar at all.

One shared module ends the copying. It is framework-free because the apps are
not one stack: Weave, Selvage, Stash and Quilt are Rails with Stimulus, and
Krater is FastAPI with Jinja templates and plain JavaScript.

It also replaces `SelvageLink` in Weave, a hand-written cross-app link for one
app and one record type, with a registry that covers every app.

## Look

The bar is light DOM, not shadow DOM. The design guide says token names are the
same in every app and each app sets its own values, so the bar must inherit the
app it is in. A shadow root would cut it off from those tokens.

Each app sets two tokens next to its own, pointing at its own accent, the one its
buttons and links already use. This is not the `hue` the registry gives the app,
which is the label a peer puts on the app's section:

```css
:root { --cmdk-accent: var(--color-teal); --cmdk-accent-soft: var(--color-teal-soft); }
```

Without them the bar falls back to ink. That is deliberate: a new app gets a
usable bar before it has chosen an accent, and never borrows Weave's grape by
accident.

A row that leaves the app says so in words, "opens Weave", and carries a dashed
seam on its leading edge. Not by colour alone.

## Known blockers

These are real and are not solved by this project.

1. **Quilt sets `script_src :none`** in its content security policy. It runs no
   JavaScript at all today. A command bar there means loosening that policy,
   which is a decision about Quilt, not about the bar. Until then Quilt can
   still be a *peer* (it answers searches from other apps) without hosting a bar
   itself. That asymmetry is fine and costs nothing.

2. **Every app's CSP needs its peers in `connect-src`.** Weave's is loose
   (`:self, :https`) and already allows it. Quilt's is `:self` and does not.

3. **Weave's existing cross-app link opens in the same tab.** The Selvage row
   runs through `Turbo.visit`, which for a cross-origin URL does a full page
   load in the current tab. Adopting this component fixes that row as a side
   effect: the bar decides a new tab from the row's origin, so a Weave row
   pointing at Selvage opens beside the page, not over it.

4. **Weave's admin controllers refuse by redirecting.** `require_admin` and
   `user_not_authorized` both `redirect_to`. The search endpoint must answer
   401 and `[]` instead. This is the largest single piece of adoption work.

## What is proven, and what is not

Proven in a browser, against two real origins (`harness/serve.mjs`):

- A search on one app returns rows from itself and from a peer, grouped and
  labelled by app.
- Enter on a peer row opens that app in a new tab, and the first tab stays.
- A person signed in to the peer without the right to search gets no rows from
  it.
- A person not signed in to the peer gets one row that offers to sign them in.
- A peer that is down costs one line and nothing else.

Proven against a mock peer that I wrote, not against real Weave. The mock
answers the protocol correctly by construction, which is exactly what real
Weave does not do yet (it redirects). Treat the transport as proven and the
Weave behaviour as not.

Not done:

- No real app has adopted it. Each adoption is its own change in its own repo,
  behind its own review.
- Krater, Quilt and Stash have no search endpoint yet. Only Weave and Selvage
  do.
- No automated test suite. The harness is driven by hand.

## Naming

`needle` is a working name, not a decision. A needle carries thread between the
patches and "a needle in a haystack" is the search. It is free in
`internal-docs/names.md` and in the public id prefixes.

Other candidates in the textile theme: `seam` (where two pieces join), `notion`
(the sewing word for the small tools) and `tack` (the temporary stitch).
`shuttle` is already a host name.

The name is Jasper's call. Nothing is committed under it: no GitHub repo, and no
row in `names.md`.
