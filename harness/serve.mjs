// A harness for the command bar, with no dependencies.
//
// It runs two origins that stand in for two Patchwork apps:
//
//   http://localhost:4311   "Krater"   the app the person is looking at
//   http://localhost:4312   "Weave"    the app that owns the people
//   http://localhost:4313   "Selvage"  a third app, which Weave points rows at
//
// Two ports on localhost are different origins on the same site, which is the
// relationship krater.patchworklabs.org and weave.patchworklabs.org have. So
// this harness exercises the real thing: a cross-origin credentialed fetch,
// a SameSite=Lax session cookie that still rides along, a CORS allowlist, and
// a result that opens the other app in a new tab.
//
//   node harness/serve.mjs
//
// Then open http://localhost:4311 and press ⌘K.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const KRATER = "http://localhost:4311";
const WEAVE = "http://localhost:4312";
const SELVAGE = "http://localhost:4313";

// Who Weave knows. `searches` is the right Weave grants: a person without it
// may be signed in and still get no people back, which is the second half of
// the test.
const PEOPLE = [
  { name: "Ada Lovelace", email: "ada@patchworklabs.org", pid: "PWL8724F96B89", path: "/admin/users/PWL8724F96B89" },
  { name: "Grace Hopper", email: "grace@patchworklabs.org", pid: "PWL6E5F7A8B9C", path: "/admin/users/PWL6E5F7A8B9C" },
  { name: "Adeline Kent", email: "adeline@patchworklabs.org", pid: "PWL1C2D3E4F5A", path: "/admin/users/PWL1C2D3E4F5A" }
];

const SESSIONS = {
  admin: { who: "You (Weave admin)", searches: true },
  member: { who: "You (no admin rights)", searches: false }
};

const TYPES = { user: "Users", group: "Groups" };

const send = (response, status, type, body, headers = {}) => {
  // Never cache: the harness exists to see the file you just edited.
  response.writeHead(status, { "content-type": type, "cache-control": "no-store", ...headers });
  response.end(body);
};

const file = async (response, path, type) => {
  try {
    send(response, 200, type, await readFile(join(root, path)));
  } catch {
    send(response, 404, "text/plain", "not found");
  }
};

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const cookies = (request) =>
  Object.fromEntries(
    (request.headers.cookie || "")
      .split(";")
      .map((pair) => pair.trim().split("="))
      .filter(([key]) => key)
  );

// ── Weave: the app that owns the people ─────────────────────────────────

const weave = createServer(async (request, response) => {
  const url = new URL(request.url, WEAVE);
  const origin = request.headers.origin;

  // The CORS allowlist is the registry, by exact origin. Never a wildcard:
  // Access-Control-Allow-Credentials forbids one, and a wildcard would let any
  // site on the internet read a signed-in person's search results.
  const allowed = origin === KRATER;
  const cors = allowed
    ? {
        "access-control-allow-origin": origin,
        "access-control-allow-credentials": "true",
        vary: "Origin"
      }
    : {};

  if (request.method === "OPTIONS") {
    return send(response, allowed ? 204 : 403, "text/plain", "", {
      ...cors,
      "access-control-allow-methods": "GET",
      "access-control-allow-headers": "accept",
      "access-control-max-age": "600"
    });
  }

  if (url.pathname === "/admin/search.json") {
    const session = SESSIONS[cookies(request)._weave_session];

    // Not signed in here. The bar turns this into "Sign in to Weave to search it"
    // rather than quietly showing nothing.
    if (!session) {
      return send(response, 401, "application/json", JSON.stringify({ error: "signed out" }), cors);
    }

    // Signed in, but without the right to search people. Weave answers for its
    // own records with its own policies; the bar is never told what the rule is.
    if (!session.searches) {
      return send(response, 200, "application/json", "[]", cors);
    }

    const query = (url.searchParams.get("q") || "").trim().toLowerCase();
    if (query.length < 2) return send(response, 200, "application/json", "[]", cors);

    const found = PEOPLE.filter(
      (person) =>
        person.name.toLowerCase().includes(query) ||
        person.email.toLowerCase().includes(query) ||
        person.pid.toLowerCase() === query
    );

    const rows = found.flatMap((person) => [
      { type: "user", label: person.name, hint: `${person.email} · ${person.pid}`, path: person.path },
      // Weave does this today with SelvageLink: a row it serves that opens a
      // THIRD app. The bar must keep it, name that app, and open a new tab.
      { type: "selvage", label: `Open ${person.name} in Selvage`, hint: person.pid,
        path: `${SELVAGE}/admin/members/${person.pid}` }
    ]);

    // A slow app must not hold up the bar: ?slow=1 answers after the peer
    // deadline (PEER_TIMEOUT_MS, 2500 ms), so the bar gives up on Weave.
    if (url.searchParams.get("slow")) {
      await new Promise((resolve) => setTimeout(resolve, 3500));
    }
    return send(response, 200, "application/json", JSON.stringify(rows), cors);
  }

  // Signing in and out, so both paths can be seen by hand.
  if (url.pathname === "/sign-in") {
    const as = url.searchParams.get("as") === "member" ? "member" : "admin";
    return send(response, 302, "text/plain", "", {
      location: "/",
      "set-cookie": `_weave_session=${as}; Path=/; SameSite=Lax; HttpOnly`
    });
  }
  if (url.pathname === "/sign-out") {
    return send(response, 302, "text/plain", "", {
      location: "/",
      "set-cookie": "_weave_session=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly"
    });
  }

  // Where a pasted public id lands. Each app answers for its own prefixes.
  if (url.pathname.startsWith("/id/")) {
    let id;
    try {
      id = decodeURIComponent(url.pathname.slice(4));
    } catch {
      return send(response, 400, "text/plain", "not a valid id");
    }
    const person = PEOPLE.find((candidate) => candidate.pid.toLowerCase() === id.toLowerCase());
    if (person) {
      return send(response, 302, "text/plain", "", { location: person.path });
    }
    return send(response, 404, "text/html", page("Weave", `
      <h1>No record with that id</h1>
      <p class="muted">${escapeHtml(id)}</p>
      <p class="landed">The command bar knew the prefix was Weave's, and Weave decided the rest.</p>
    `));
  }

  // Any admin user page, so a result that opens really lands somewhere.
  if (url.pathname.startsWith("/admin/users/")) {
    const person = PEOPLE.find((candidate) => candidate.path === url.pathname);
    return send(
      response,
      person ? 200 : 404,
      "text/html",
      page("Weave", `
        <h1>${person ? person.name : "No such person"}</h1>
        ${person ? `<p class="muted">${person.email} · ${person.pid}</p>` : ""}
        <p class="landed">The command bar opened this page, in a new tab, from Krater.</p>
      `)
    );
  }

  const session = SESSIONS[cookies(request)._weave_session];
  send(
    response,
    200,
    "text/html",
    page("Weave", `
      <h1>Weave</h1>
      <p class="muted">Identity. It owns the people, and it answers for them itself.</p>
      <p>Signed in here: <strong>${session ? session.who : "nobody"}</strong></p>
      <p>
        <a class="btn" href="/sign-in?as=admin">Sign in as an admin</a>
        <a class="btn" href="/sign-in?as=member">Sign in without admin rights</a>
        <a class="btn" href="/sign-out">Sign out</a>
      </p>
    `)
  );
});

// ── Krater: the app the person is looking at ────────────────────────────

const krater = createServer(async (request, response) => {
  const url = new URL(request.url, KRATER);

  if (url.pathname === "/needle.js") return file(response, "src/needle.js", "text/javascript");
  if (url.pathname === "/needle.css") return file(response, "src/needle.css", "text/css");

  // Krater's own rows, from its own origin.
  if (url.pathname === "/search.json") {
    const query = (url.searchParams.get("q") || "").trim().toLowerCase();
    const projects = [
      { label: "Adaptive optics pipeline", hint: "prj_01HQ · approved", path: "/projects/1" },
      { label: "Radio telescope scheduler", hint: "prj_02KM · in review", path: "/projects/2" }
    ].filter((project) => project.label.toLowerCase().includes(query));
    return send(
      response,
      200,
      "application/json",
      JSON.stringify(projects.map((project) => ({ type: "project", ...project })))
    );
  }

  if (url.pathname.startsWith("/projects/")) {
    return send(response, 200, "text/html", page("Krater", "<h1>A Krater project</h1><p class=\"muted\">Same app, same tab.</p>"));
  }

  // ?dead=1 adds a peer with nothing listening on it, to show that one app
  // being down costs only its own rows.
  send(response, 200, "text/html", kraterHome({
    dead: url.searchParams.has("dead"),
    slow: url.searchParams.has("slow"),
    // ?person=<anything> stands in for a second person at this browser, to show
    // that the recent picks of the first one are gone after a sign out.
    // Written into the page's markup, so only a plain word is taken: the harness
    // listens on every interface, and a link is all it takes to reach it.
    person: (url.searchParams.get("person") || "ada").match(/^[A-Za-z0-9_-]{1,64}$/)?.[0] || "ada",
    // ?signedout=1 is the page after a sign out: no bar at all, which is what
    // the real apps do. A bar there, still carrying the person's own value,
    // would take the recent-pick key straight back for the person who just left.
    signedOut: url.searchParams.has("signedout")
  }));
});

// ── The pages ───────────────────────────────────────────────────────────

const TOKENS = `
  :root {
    color-scheme: light dark;
    --color-paper: light-dark(#fffdfa, #141019);
    --color-panel: light-dark(#f6f2fb, #1c1724);
    --color-ink: light-dark(#211a33, #f2eefa);
    --color-ink-soft: light-dark(#4c4263, #c2b9d4);
    --color-ink-faint: light-dark(#7d7396, #8e85a5);
    --color-hairline: light-dark(#e8e1f2, #2a2336);
    --color-seam: light-dark(#cfc4e2, #3b3350);
    --radius-card: 14px;
    --radius-control: 10px;
    --shadow-overlay: 0 24px 60px -20px light-dark(rgb(42 32 80 / .45), rgb(0 0 0 / .7)), 0 2px 6px rgb(0 0 0 / .1);
    --color-grape: light-dark(#6c3ec1, #a988e9);
    --color-grape-soft: light-dark(#ebe3f9, #322557);
    --color-violet: light-dark(#9b7fd4, #b8a1e4);
    --color-orchid: light-dark(#a44fc8, #cd8ce6);
    --color-sky: light-dark(#2f7cd6, #74a9eb);
    --color-sky-soft: light-dark(#dfebfa, #1d2c49);
    --color-teal: light-dark(#2aa187, #4fc4a9);
    --color-teal-soft: light-dark(#daf1ea, #163a32);
    --duration-base: 180ms;
    --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
    font-family: system-ui, sans-serif;
  }
  body { margin: 0; padding: 3rem; background: var(--color-panel); color: var(--color-ink); }
  h1 { margin: 0 0 .25rem; }
  .muted { color: var(--color-ink-faint); }
  .landed { margin-top: 2rem; padding: 1rem; border: 1px dashed var(--color-seam); border-radius: var(--radius-card); background: var(--color-paper); }
  .btn { display: inline-block; margin-right: .5rem; padding: .5rem .75rem; border: 1px dashed var(--color-seam); border-radius: var(--radius-control); background: var(--color-paper); color: var(--color-ink); text-decoration: none; font-size: .875rem; }
  .kbd { display: inline-flex; align-items: center; padding: 0 .3rem; min-width: 1.25rem; height: 1.25rem; justify-content: center; border: 1px solid var(--color-hairline); border-radius: 5px; background: var(--color-panel); font-size: .6875rem; font-family: inherit; }
`;

const page = (app, body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${app}</title><style>${TOKENS}</style></head>
<body>${body}</body></html>`;

// --cmdk-accent is the app's own accent, the one its buttons and links use. It
// is not the hue the registry gives the app: that hue is the label a peer puts
// on this app's section. Krater's accent is grape and its hue is sky, and the
// real app is the same way round.
const kraterHome = ({ dead = false, slow = false, person = "ada", signedOut = false } = {}) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Krater</title>
  <style>${TOKENS}
    :root { --cmdk-accent: var(--color-grape); --cmdk-accent-soft: var(--color-grape-soft); }
  </style>
  <link rel="stylesheet" href="/needle.css">
  <script type="module" src="/needle.js"></script>
  <script type="module">
    // What an app does with its own command rows. Sign out here is a reload as
    // nobody, which is the harness's version of "the signed-out page has no bar".
    document.addEventListener("command-bar:command", (event) => {
      if (event.detail.command === "signout") location.href = "/?signedout=1";
    });
  </script>
</head>
<body>
  <h1>Krater</h1>
  <p class="muted">The Ganymede portal. It knows its projects. It does not know the people.</p>
  <p>
    <button type="button" class="cmdk-trigger" data-command-bar-trigger aria-label="Search or jump to a page">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <span class="cmdk-trigger-label">Search or jump to…</span><span class="kbd">⌘K</span>
    </button>
  </p>
  <p class="muted">Try <strong>ada</strong>: the people come from Weave, and Enter opens Weave in a new tab.<br>
     Try <strong>PWL8724F96B89</strong>: a pasted id names its own app, with nothing to ask.</p>

  <!-- Selvage's idPatterns entry is deliberately malformed. It is the check
       that one bad pattern in the registry costs that app its id shapes and
       leaves the rest of the bar working. Do not "fix" it. -->
${signedOut ? '<p class="muted">Signed out. No bar on this page, the same as the real apps.</p>' : `  <pw-command-bar local-search="/search.json" app-name="Krater" person="${person}">
    <script type="application/json" data-command-bar-registry>
      { "apps": [ { "key": "krater", "name": "Krater", "origin": "${KRATER}", "hue": "sky", "prefixes": ["cnslk"], "idPatterns": ["PTN-[0-9]{4}"] }, { "key": "weave", "name": "Weave", "origin": "${WEAVE}", "search": "/admin/search.json${slow ? "?slow=1" : ""}", "hue": "grape", "prefixes": ["usr","grp"], "idPatterns": ["PWL\\\\d[A-F0-9]{9}"] }, { "key": "selvage", "name": "Selvage", "origin": "${SELVAGE}", "hue": "violet", "prefixes": ["cnsls"], "idPatterns": ["(][bad"] }${dead ? ', { "key": "quilt", "name": "Quilt", "origin": "http://localhost:4399", "search": "/search.json", "hue": "teal", "prefixes": ["tup"] }' : ""} ] }
    </script>

    <dialog class="cmdk" data-command-bar-dialog closedby="any" aria-label="Search and commands">
      <div class="cmdk-input-row">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="text" class="cmdk-input" placeholder="Search Krater and Patchwork…" autocomplete="off" spellcheck="false"
               id="command_bar_input" aria-label="Search or jump to"
               role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="command_bar_list"
               data-command-bar-input>
        <span class="kbd">esc</span>
      </div>
      <div class="cmdk-list" id="command_bar_list" data-command-bar-list role="listbox" aria-label="Results">
        <div data-command-bar-static>
          <div class="cmdk-section" data-command-bar-recent hidden></div>
          <div class="cmdk-section">
            <div class="cmdk-section-title">Pages</div>
            <button type="button" class="cmdk-item" role="option" data-href="/" data-keywords="start dashboard">
              <span class="cmdk-item-label">Home</span>
            </button>
          </div>
          <div class="cmdk-section">
            <div class="cmdk-section-title">Account</div>
            <!-- A command row is the app's business: the bar fires an event and
                 does nothing else, except that sign out also drops the recent
                 picks, so nothing of this person is left for the next one. -->
            <button type="button" class="cmdk-item" role="option" data-command="signout" data-keywords="log out leave">
              <span class="cmdk-item-label">Sign out</span>
            </button>
          </div>
        </div>
        <div data-command-bar-results></div>
        <p class="cmdk-empty" data-command-bar-empty hidden>Nothing matches.</p>
      </div>
      <div class="cmdk-foot">
        <span><span class="kbd">↑</span><span class="kbd">↓</span> move</span>
        <span><span class="kbd">↵</span> open</span>
        <span><span class="kbd">esc</span> close</span>
      </div>
    </dialog>

    <template data-result-type="project" data-result-title="Projects"></template>
    <template data-result-type="user" data-result-title="People"></template>
  </pw-command-bar>`}
</body>
</html>`;

// Selvage: it serves no search of its own here. It exists so that a row Weave
// returns, pointing at a third app, can be opened and seen to land.
const selvage = createServer((request, response) => {
  const url = new URL(request.url, SELVAGE);
  send(
    response,
    200,
    "text/html",
    page("Selvage", `
      <h1>Selvage</h1>
      <p class="muted">Slack moderation. A third app.</p>
      <p class="landed">Weave served this row, Selvage owns it, and Krater opened it in a new tab.</p>
      <p class="muted">${url.pathname}</p>
    `)
  );
});

selvage.listen(4313, () => console.log(`Selvage ${SELVAGE}`));
weave.listen(4312, () => console.log(`Weave   ${WEAVE}`));
krater.listen(4311, () => console.log(`Krater  ${KRATER}  ← open this one`));
