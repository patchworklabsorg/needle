#!/usr/bin/env node
// Checks registry/apps.json against the rules in docs/PROTOCOL.md and in
// internal-docs/encoded-id-prefixes.md.
//
// The registry is a hand copy of a table in another repo, so the thing most
// likely to go wrong is drift: a prefix in two apps, a prefix that breaks the
// naming rule, a pattern that does not compile. Each of those is silent at
// runtime. The bar simply offers the wrong row, or no row.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const registry = JSON.parse(readFileSync(join(root, "registry/apps.json"), "utf8"));

const problems = [];
const fail = (where, message) => problems.push(`${where}: ${message}`);

// internal-docs says "Use 2 to 6 lowercase letters. Do not end a prefix with
// a digit." Weave ships two that are 7 long, `takeout` and `rvkcall`, so the
// registry takes 2 to 8 and the component matches the same. Letters only
// already satisfies the second half of the rule.
// Reconciling the rule with the code is tracked against Weave, not here.
const PREFIX = /^[a-z]{2,8}$/;
const HUE = /^[a-z][a-z-]*$/;
const KEY = /^[a-z][a-z0-9-]*$/;

// Across every environment, not only inside one. A single origin in two blocks would let a staging bar
// read production results, and staging would answer a production origin with the person's cookie.
const seenOrigin = new Map();

for (const [envName, env] of Object.entries(registry.environments ?? {})) {
  const apps = env.apps ?? [];
  if (apps.length === 0) fail(envName, "has no apps");

  const seenKey = new Map();
  // A prefix belongs to one model in one app. Across apps it must be unique.
  const seenPrefix = new Map();

  for (const app of apps) {
    const at = `${envName}/${app.key ?? "?"}`;

    for (const field of ["key", "name", "origin"]) {
      if (!app[field]) fail(at, `has no ${field}`);
    }
    if (app.key && !KEY.test(app.key)) fail(at, `key "${app.key}" is not a slug`);

    if (seenKey.has(app.key)) fail(at, `key "${app.key}" is used twice`);
    seenKey.set(app.key, true);

    if (app.origin) {
      let url;
      try {
        url = new URL(app.origin);
      } catch {
        fail(at, `origin "${app.origin}" is not a URL`);
      }
      if (url) {
        if (url.origin !== app.origin) {
          fail(at, `origin "${app.origin}" must be scheme, host and port only`);
        }
        if (url.protocol === "http:" && url.hostname !== "localhost") {
          fail(at, `origin "${app.origin}" is plain http and is not localhost`);
        }
        const other = seenOrigin.get(app.origin);
        if (other) fail(at, `origin "${app.origin}" is also ${other}`);
        seenOrigin.set(app.origin, at);
      }
    }

    if (app.search) {
      // A path on the app's own origin, and nothing else. `//host/x` and `/\host/x` both start with a
      // slash and both resolve to another host: needle fetches `new URL(app.search, origin)` with
      // credentials, so either one hands a person's keystrokes to that host and lets it answer with rows
      // wearing the trusted app's name.
      const resolved = (() => {
        try {
          return new URL(app.search, "https://registry.invalid");
        } catch {
          return null;
        }
      })();
      if (!app.search.startsWith("/") || !resolved || resolved.origin !== "https://registry.invalid") {
        fail(at, `search "${app.search}" must be a path on the app's own origin`);
      }
    }
    if (app.hue && !HUE.test(app.hue)) {
      fail(at, `hue "${app.hue}" is not a token name`);
    }

    for (const prefix of app.prefixes ?? []) {
      if (!PREFIX.test(prefix)) {
        fail(at, `prefix "${prefix}" must be 2 to 6 lowercase letters`);
      }
      const other = seenPrefix.get(prefix);
      if (other) {
        fail(at, `prefix "${prefix}" is also ${other}. A prefix belongs to one app`);
      }
      seenPrefix.set(prefix, app.key);
    }

    for (const source of app.idPatterns ?? []) {
      if (typeof source !== "string") {
        fail(at, "an idPatterns entry is not a string");
        continue;
      }
      // The component drops a pattern over 120 characters, so one that long
      // would do nothing and say nothing.
      if (source.length > 120) {
        fail(at, `idPattern "${source.slice(0, 30)}…" is over 120 characters`);
      }
      try {
        new RegExp(`^(?:${source})$`, "i");
      } catch (error) {
        fail(at, `idPattern "${source}" does not compile: ${error.message}`);
      }
      // An unanchored-looking pattern that starts with a lowercase prefix is
      // almost certainly an encoded-id prefix in the wrong field.
      if (PREFIX.test(source)) {
        fail(at, `idPattern "${source}" looks like an encoded-id prefix. Use prefixes`);
      }
    }
  }
}

if (problems.length > 0) {
  console.error(`registry/apps.json has ${problems.length} problem(s):\n`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}

const environments = Object.keys(registry.environments ?? {});
console.log(`registry/apps.json is consistent (${environments.join(", ")}).`);
