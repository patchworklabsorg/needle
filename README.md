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
| The apps and their origins | [registry/apps.json](registry/apps.json) |

## Try it

```bash
node harness/serve.mjs
```

Then open <http://localhost:4311>, which stands in for Krater, and press ⌘K.
Search `ada`. Two ports on localhost are different origins on the same site,
which is the relationship the real hosts have, so the harness exercises the
real cross-origin credentialed request.

- The people come from <http://localhost:4312>, which stands in for Weave.
- Sign in and out there to see the signed-out row and the no-rights case.
  `?as=member` signs in a person who may not search.
- `http://localhost:4311/?dead=1` adds a peer that is not running.

## Status

Proven in a browser against two origins: federated results, the new tab, the
permission filter, the signed-out offer, and one app being down.

No real app has adopted it yet. Krater, Quilt and Stash still need a search
endpoint. There is no automated test suite.
