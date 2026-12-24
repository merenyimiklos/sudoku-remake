import * as oauth from "oauth4webapi";
import { createHash, randomBytes } from "node:crypto";
const random = () => randomBytes(32).toString("base64url");
const digest = (s) => createHash("sha256").update(s).digest("base64url");
const valid = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
const lifetime = 30 * 86400;
const providers = {
  google: {
    issuer: "https://accounts.google.com",
    authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    token_endpoint: "https://oauth2.googleapis.com/token",
  },
  github: {
    issuer: "https://github.com/login/oauth",
    authorization_endpoint: "https://github.com/login/oauth/authorize",
    token_endpoint: "https://github.com/login/oauth/access_token",
  },
};
export function validateProviderResponse(provider, client, params, state) {
  return oauth.validateAuthResponse(providers[provider], client, params, state);
}
async function identify(flow, params, config) {
  const { provider, state, verifier, redirect, nonce } = flow;
  const as = providers[provider],
    client = { client_id: config.id };
  const cb = validateProviderResponse(provider, client, params, state);
  const response = await oauth.authorizationCodeGrantRequest(
    as,
    client,
    oauth.ClientSecretPost(config.secret),
    cb,
    redirect,
    verifier,
    { signal: AbortSignal.timeout(10000) },
  );
  const result = await oauth.processAuthorizationCodeResponse(
    as,
    client,
    response,
    provider === "google" ? { expectedNonce: nonce, requireIdToken: true } : {},
  );
  if (provider === "google") return oauth.getValidatedIdTokenClaims(result).sub;
  const profile = await fetch("https://api.github.com/user", {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      "User-Agent": "Sudoku-Liget",
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + result.access_token,
    },
  });
  if (!profile.ok) throw Error();
  const { id } = await profile.json();
  if (!Number.isSafeInteger(id) || id < 1) throw Error();
  return String(id);
}
export function accounts(db, origin, config, resolve = identify) {
  db.exec(`CREATE TABLE IF NOT EXISTS identities(provider TEXT,subject TEXT,player TEXT NOT NULL, PRIMARY KEY(provider,subject),UNIQUE(player,provider));
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,player TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS sessions_exp ON sessions(expires);
 CREATE TABLE IF NOT EXISTS imported(guest TEXT PRIMARY KEY, player TEXT NOT NULL);`);
  const enabled = Object.keys(providers).filter(
    (p) => origin && config[p]?.id && config[p]?.secret,
  );
  const transient = new Map();
  function issue(data, seconds) {
    if (transient.size >= 1000) throw Error();
    const key = random();
    transient.set(key, { ...data, expires: Date.now() + seconds * 1000 });
    return key;
  }
  function take(key, kind) {
    const entry = transient.get(key);
    if (!entry || entry.kind !== kind || entry.expires <= Date.now())
      throw Error();
    transient.delete(key);
    return entry;
  }
  setInterval(() => {
    for (const [k, v] of transient)
      if (v.expires <= Date.now()) transient.delete(k);
    db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  }, 60000).unref();
  function session(key) {
    if (!valid(key)) return null;
    return (
      db
        .prepare("SELECT player FROM sessions WHERE hash=? AND expires>?")
        .get(digest(key), Date.now())?.player || null
    );
  }
  function login(provider, subject, existing) {
    const found = db
      .prepare("SELECT player FROM identities WHERE provider=? AND subject=?")
      .get(provider, subject)?.player;
    if (existing && found && existing !== found) throw Error();
    const player = existing || found || "u" + randomBytes(16).toString("hex");
    if (!found)
      db.prepare("INSERT INTO identities VALUES(?,?,?)").run(
        provider,
        subject,
        player,
      );
    const key = random();
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      digest(key),
      player,
      Date.now() + lifetime * 1000,
    );
    return key;
  }
  function claim(guest, player) {
    if (!/^g[0-9a-f]{32}$/.test(guest) || !/^u[0-9a-f]{32}$/.test(player))
      throw Error();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT OR IGNORE INTO imported VALUES(?,?)").run(
        guest,
        player,
      );
      if (
        db.prepare("SELECT player FROM imported WHERE guest=?").get(guest)
          .player === player
      )
        db.prepare("UPDATE OR IGNORE results SET id=? WHERE id=?").run(
          player,
          guest,
        );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function begin(provider, challenge, native, existing) {
    if (
      !enabled.includes(provider) ||
      !valid(challenge) ||
      typeof native !== "boolean"
    )
      throw Error();
    const redirect = origin + "/auth/" + provider + "/callback";
    const state = issue(
      {
        kind: "oauth",
        provider,
        challenge,
        native,
        existing,
        redirect,
        verifier: oauth.generateRandomCodeVerifier(),
        nonce: oauth.generateRandomNonce(),
      },
      600,
    );
    return origin + "/auth/start/" + state;
  }
  function finish(grant, proof, existing, native) {
    const flow = take(grant, "grant");
    if (
      !valid(proof) ||
      digest(proof) !== flow.challenge ||
      existing !== flow.existing ||
      native !== flow.native
    )
      throw Error();
    const key = login(flow.provider, flow.subject, existing);
    return native ? key : issue({ kind: "cookie", key }, 30);
  }
  async function route(req, res) {
    res.setHeader("Cache-Control", "no-store");
    let step = "start";
    const redirect = (url) => res.writeHead(303, { Location: url }).end();
    try {
      if (!origin || req.headers.host !== new URL(origin).host) throw Error();
      const url = new URL(req.url, origin);
      if (url.origin !== origin) throw Error();
      if (
        url.pathname === "/auth/session" &&
        req.method === "POST" &&
        req.headers.origin === origin
      ) {
        const { key } = take(req.headers["x-liget-receipt"], "cookie");
        res.setHeader(
          "Set-Cookie",
          "__Host-liget=" +
            key +
            "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" +
            lifetime,
        );
        return res.writeHead(204).end();
      }
      if (req.method !== "GET") throw Error();
      if (url.pathname.startsWith("/auth/start/")) {
        const state = url.pathname.slice(12);
        const flow = transient.get(state);
        if (
          !flow ||
          flow.kind !== "oauth" ||
          flow.expires <= Date.now() ||
          flow.browser
        )
          throw Error();
        flow.browser = random();
        res.setHeader(
          "Set-Cookie",
          "__Host-liget-flow=" +
            flow.browser +
            "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600",
        );
        const target = new URL(providers[flow.provider].authorization_endpoint);
        target.search = new URLSearchParams({
          response_type: "code",
          client_id: config[flow.provider].id,
          redirect_uri: flow.redirect,
          state,
          code_challenge: await oauth.calculatePKCECodeChallenge(flow.verifier),
          code_challenge_method: "S256",
          ...(flow.provider === "google"
            ? { scope: "openid", nonce: flow.nonce, prompt: "select_account" }
            : {}),
        });
        return redirect(target.href);
      }
      step = "state";
      const state = url.searchParams.get("state");
      const flow = take(state, "oauth");
      step = "cookie";
      if (
        !flow.browser ||
        cookie(req, "__Host-liget-flow") !== flow.browser ||
        origin + url.pathname !== flow.redirect
      )
        throw Error();
      step = "provider";
      const subject = await resolve(
        { ...flow, state },
        url.searchParams,
        config[flow.provider],
      );
      if (typeof subject !== "string" || !subject || subject.length > 255)
        throw Error();
      const grant = issue(
        {
          kind: "grant",
          subject,
          provider: flow.provider,
          native: flow.native,
          challenge: flow.challenge,
          existing: flow.existing,
        },
        120,
      );
      return redirect(
        (flow.native ? "hu.merenyimiklos.sudokuliget://login" : "/") +
          "#liget=" +
          grant,
      );
    } catch (e) {
      console.warn("liget-auth", step);
      return redirect("/#login-failed");
    }
  }
  return {
    enabled,
    route,
    session,
    claim,
    begin,
    finish,
    linked: (player) =>
      db
        .prepare("SELECT provider FROM identities WHERE player=?")
        .all(player)
        .map((x) => x.provider),
    revoke: (key) => {
      if (valid(key))
        db.prepare("DELETE FROM sessions WHERE hash=?").run(digest(key));
    },
  };
}
export function cookie(req, name) {
  return req.headers.cookie
    ?.split("; ")
    .find((x) => x.startsWith(name + "="))
    ?.slice(name.length + 1);
}
