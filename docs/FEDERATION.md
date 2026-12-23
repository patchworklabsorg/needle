# Reaching the apps

How the bar interfaces with Krater, Weave, Quilt, Stash and Selvage, why it
never touches their APIs, and how the same contract serves an agent.

## The bar does not call an app's API

This is the part worth being exact about, because the obvious reading is wrong.

The bar calls **one thin endpoint that each app hosts**, from the browser, with
the person's own session cookie. It does not hold a key, it does not know what
an app's API looks like, and it cannot be given more rights than the person
sitting in front of it.

Behind that endpoint, each app is free to do whatever it likes:

| The app's data is in | The adapter does |
|---|---|
| the app's own database | query it through the app's own policies |
| the app's private API | call it, server side |
| another Patchwork app's service API | call it with a key held server side |
| an outside service (Slack, Linear, Mercury) | call it with a key held server side |

So the answer to "it needs to read private and public APIs for all these
surfaces" is yes, and **every one of those calls happens inside the app that
owns the surface**, not in the browser and not in a broker.

### The rule that keeps this safe

> The credential behind the endpoint may be broader than the person. The rows
> that come back must be narrowed to the person before they leave the app.

A service key is the case to watch. Weave's `X-Api-Key` API carries no user
identity: it says which service is calling, not who. An adapter that forwards
that result unfiltered turns a service key into an admin search for whoever is
typing. That is the confused deputy, and it is the reason there is no broker
service in this design.

If an adapter cannot work out what this person may see, it must answer `[]`.

### Why not a broker

A single service that searches every app and serves the bar would be simpler to
write and worse in every other way:

- It needs a credential for each app. Those credentials are service keys, which
  carry no user identity, so the broker has to re-implement five apps' access
  rules. It will get one wrong.
- It becomes one host whose compromise reads every record in the company.
- It is a single point of failure for search in five apps.

Each app answering for its own records, as the real signed-in person, has none
of these properties. The cost is one small endpoint per app.

## Where each app stands

| App | Stack | Search today | What is needed |
|---|---|---|---|
| Weave | Rails | `/admin/search.json` | JSON refusals in place of redirects, CORS filter before auth |
| Selvage | Rails | `/admin/search.json` | CORS, same status-code work |
| Stash | Rails | none | the endpoint, plus the archived-page origin question in SPEC.md |
| Quilt | Rails | none | the endpoint. Open-only in the registry until then |
| Krater | FastAPI | none | the endpoint, `CORSMiddleware` with the registry list |

An app with no `search` entry still gets a bar and still receives rows that
point at it. Nothing is blocked on going last.

## Outside services

The bar must not fetch an outside service from the browser. There is no
credential story for it, and each new origin widens the CORS surface described
in SPEC.md.

If "search our Slack from ⌘K" is ever wanted, it is an adapter inside one app:
server side, key held server side, filtered to the person. The same rule.

## The internal API

`api.patchworklabs.org` is a good idea with one condition: it serves **facts at
build time**, never **data at runtime**.

If every app's bar called it on page load it would become a single point of
failure for search in five apps, and a host worth attacking, because it would
be telling browsers which origins to trust.

What it serves:

- the app registry: keys, names, origins, search paths, hues
- the id prefixes and id patterns, read from `internal-docs/encoded-id-prefixes.md`
- app names, from `internal-docs/names.md`
- the design token names, from `internal-docs/design/tokens.md`

What it never serves: anybody's records.

How an app consumes it: fetch at build or deploy, write the result to a file in
the repo, and ship that file. The last known good copy is checked in, so a
build works when the API is down. The endpoint is the generator, the checked-in
file is what runs.

This is worth building for one concrete reason. `registry/apps.json` holds a
hand copy of the prefix table. It is already a copy of a copy, and it will
drift the first time somebody adds a prefix in a pull request and forgets this
repo. A generated file cannot drift.

Shape:

```
GET /v1/registry           the whole app registry, per environment
GET /v1/id-prefixes        prefix -> app, and the id patterns
GET /v1/apps               names and what each app is for
```

Authenticated, because `internal-docs` is private. A CI token is enough, which
is another reason build time is the right time.

## A scoped MCP

The same adapter serves an agent, and this is the strongest argument for
building the adapter properly rather than quickly.

A Patchwork MCP server would offer roughly:

```
search(query)          every app the caller may search, one answer
resolve(public_id)     which app owns an id, and the record if the caller may see it
open(public_id)        the URL to send a person to
```

`search` and `resolve` are the bar's two jobs. They call the same per-app
endpoints the bar calls. The registry it needs is the same registry.

So:

```
internal-docs  (source of truth, in Git)
      │  build time
      ▼
api.patchworklabs.org ──▶ a vendored registry file in each app
      │                              │
      │                              ▼
      │                     <pw-command-bar>   browser, session cookie
      ▼
Patchwork MCP server  ──▶  per-app /search.json   bearer token
```

One contract, two clients, one source of facts.

### The MCP acts as the person, through Weave

Decided 2026-12-23.

Weave already runs Doorkeeper: the prefix table lists `app` for
`Doorkeeper::Application`, so Weave is already an OAuth provider. The MCP
server registers as a Doorkeeper application and gets a per-user token with
scopes. Each app accepts a Weave-issued bearer token and resolves it to a
person, the same person a cookie would have given it.

The MCP then has exactly the property the bar has: **it can never see more than
the person who connected it.** No new trust boundary, and no second set of
access rules to keep correct.

The alternative, a fixed read-only service account, was rejected for the same
reason the broker was. One credential that reads everything makes every agent
conversation a search with somebody else's rights.

What this asks of each adapter, from the first one:

> Accept **either** a session cookie **or** a Weave bearer token, and resolve
> both to "the current person".

Build this in at the start. Retrofitting it means touching five apps twice.

Facts need no identity at all. The registry, the prefixes and the app names can
be served with a CI token at build time, so that half does not wait for OAuth.
