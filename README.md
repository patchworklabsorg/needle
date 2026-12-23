# Needle

Working name. See [naming](docs/SPEC.md#naming).

The Patchwork command bar. ⌘K in any app searches every app, and opens the
answer where it lives.

A person on Krater looks for a member, presses Enter, and Weave opens in a new
tab on that person's page. If they may not see that person, the row is not
there.

![The bar on Krater, showing a Krater project and a Weave person](docs/bar-on-krater.png)

## What it is

One dependency-free ES module, one stylesheet and one registry. No service, no
new host, no credential.

Each app answers for its own records, as the signed-in person, through its own
policies. The bar asks every app at once and draws what comes back. It holds no
policy of its own.

| | |
|---|---|
| Why it is built this way | [docs/SPEC.md](docs/SPEC.md) |
| What an app must serve | [docs/PROTOCOL.md](docs/PROTOCOL.md) |
| How to add it to an app | [docs/ADOPTION.md](docs/ADOPTION.md) |
| How it reaches each app's data, and what an agent would use | [docs/FEDERATION.md](docs/FEDERATION.md) |
| The apps and their origins | [registry/apps.json](registry/apps.json) |

## Try it

```bash
node harness/serve.mjs
```

Then open <http://localhost:4311>, which stands in for Krater, and press ⌘K.
Search `ada`. Two ports on localhost are different origins on the same site,
which is the relationship the real hosts have, so the harness exercises the
real cross-origin credentialed request.

Three origins run: Krater on 4311, Weave on 4312 and Selvage on 4313. Weave
returns a row that Selvage owns, the way it does today with `SelvageLink`.

| To see | Do this |
|---|---|
| results from another app | sign in at <http://localhost:4312/sign-in?as=admin>, then search `ada` |
| a person with no right to search | `/sign-in?as=member` on 4312 |
| the signed-out offer | `/sign-out` on 4312 |
| an app that is down | `http://localhost:4311/?dead=1` |
| an app that is slow | `http://localhost:4311/?slow=1` |
| two people at one browser | pick a row at `?person=ada`, then open `?person=bob`: no recent picks, and ada's are gone |
| a sign out | pick a row, then the "Sign out" row: it lands on `?signedout=1`, a page with no bar, and the picks are gone |
| a tab that stayed open | open `?person=ada` twice, pick a row, sign out in one tab, then press the key in the other |

## Status

Proven in a browser against three origins: results from several apps at once,
the new tab, a row one app serves and another owns, the permission filter, the
signed-out offer, a slow app, and an app that is down. Checked at 380px and in
dark mode.

Proven against a mock Weave, not the real one. The mock answers the protocol
correctly by construction, which real Weave does not: its admin controllers
refuse by redirecting, so the search endpoint needs a change before it can
join. See [ADOPTION.md](docs/ADOPTION.md).

No real app has adopted it yet. Krater, Quilt and Stash still need a search
endpoint. There is no automated test suite; the harness is driven by hand.
