import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { accounts } from "./auth.js";
import {
  generateRandomCodeVerifier,
  calculatePKCECodeChallenge,
} from "oauth4webapi";
const origin = "https://liget.example:8443";
const db = new DatabaseSync(":memory:");
db.exec("CREATE TABLE results(code TEXT,id TEXT,PRIMARY KEY(code,id))");
const stub = { id: "fixture", secret: "fixture" };
const service = accounts(
  db,
  origin,
  { google: stub, github: stub },
  async (flow, query) => query.get("code"),
);
async function route(path, cookie, receipt) {
  const headers = {
    host: new URL(origin).host,
    cookie,
    origin,
    "x-liget-receipt": receipt,
  };
  const res = {
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    writeHead(status, more) {
      this.status = status;
      Object.assign(this.headers, more);
      return this;
    },
    end() {},
  };
  await service.route(
    { url: path, headers, method: receipt ? "POST" : "GET" },
    res,
  );
  return res;
}
async function flow(
  provider,
  subject,
  existing = null,
  native = false,
  wrongBrowser = false,
) {
  const proof = generateRandomCodeVerifier();
  const start = service.begin(
    provider,
    await calculatePKCECodeChallenge(proof),
    native,
    existing,
  );
  const first = await route(new URL(start).pathname);
  const params = new URL(first.headers.Location).searchParams;
  assert.equal(
    params.get("redirect_uri"),
    origin + "/auth/" + provider + "/callback",
  );
  assert.equal(params.get("code_challenge_method"), "S256");
  const callback =
    "/auth/" +
    provider +
    "/callback?state=" +
    params.get("state") +
    "&code=" +
    subject;
  const end = await route(
    callback,
    wrongBrowser ? "" : first.headers["Set-Cookie"].split(";")[0],
  );
  if (wrongBrowser) {
    assert.equal(end.headers.Location, "/#login-failed");
    return;
  }
  const grant = end.headers.Location.split("#liget=")[1];
  const result = service.finish(grant, proof, existing, native);
  assert.throws(() => service.finish(grant, proof, existing, native));
  if (native) return result;
  const response = await route("/auth/session", "", result);
  assert.equal(response.status, 204);
  assert.match(response.headers["Set-Cookie"], /HttpOnly; Secure/);
  return response.headers["Set-Cookie"].split(";")[0].split("=")[1];
}
test("guest scores follow identity across devices, linking is explicit", async () => {
  const guest = "g" + "a".repeat(32);
  db.prepare("INSERT INTO results VALUES(?,?)").run("room", guest);
  const browser = await flow("google", "one");
  const player = service.session(browser);
  assert.ok(player);
  service.claim(guest, player);
  const phone = await flow("google", "one", null, true);
  assert.equal(service.session(phone), player);
  assert.equal(
    db
      .prepare("SELECT count(*) n FROM results WHERE id=?")
      .get(service.session(phone)).n,
    1,
  );
  await flow("github", "two", player);
  const otherBrowser = await flow("github", "two");
  assert.equal(service.session(otherBrowser), player);
  assert.equal(service.linked(player).length, 2);
  const other = service.session(await flow("google", "other"));
  assert.notEqual(other, player);
  service.claim(guest, other);
  assert.equal(
    db.prepare("SELECT count(*) n FROM results WHERE id=?").get(other).n,
    0,
  );
  await assert.rejects(flow("github", "two", other));
  service.revoke(phone);
  assert.equal(service.session(phone), null);
  assert.equal(service.session(browser), player);
});
test("unrelated browser rejected", () =>
  flow("github", "three", null, false, true));
test("disabled provider cannot start", () =>
  assert.throws(() =>
    accounts(db, origin, {}).begin(
      "google",
      generateRandomCodeVerifier(),
      false,
      null,
    ),
  ));

test("GitHub issuer from authorization server metadata is accepted, other issuers rejected", async () => {
  const { validateProviderResponse } = await import("./auth.js");
  const params = new URLSearchParams({
    code: "sample",
    state: "test-state",
    iss: "https://github.com/login/oauth",
  });
  const check = () =>
    validateProviderResponse(
      "github",
      { client_id: "fixture" },
      params,
      "test-state",
    );
  assert.equal(check().get("code"), "sample");
  params.set("iss", "https://unrelated.example");
  assert.throws(check);
});
