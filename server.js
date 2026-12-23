import { accounts, cookie } from "./auth.js";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { Server } from "socket.io";
import { levels, create, enter, view, own, move, score } from "./engine.js";
const db = new DatabaseSync(process.env.DB_FILE || "liget.sqlite");
db.exec(
  "CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY,data TEXT); CREATE TABLE IF NOT EXISTS results(code TEXT,id TEXT,name TEXT,mode TEXT,level TEXT,day TEXT,time INTEGER,PRIMARY KEY(code,id))",
);
db.exec(
  "CREATE INDEX IF NOT EXISTS top_scores ON results(mode,level,time); CREATE INDEX IF NOT EXISTS recent ON results(id); PRAGMA max_page_count=65536;",
);
const publicOrigin = process.env.PUBLIC_ORIGIN || "";
const config = process.env.AUTH_FILE
  ? JSON.parse(await readFile(process.env.AUTH_FILE, "utf8"))
  : {};
const auth = accounts(db, publicOrigin, config);
const day = () => new Date().toISOString().slice(0, 10);
const load = (code) =>
  JSON.parse(
    db.prepare("SELECT data FROM rooms WHERE code=?").get(code)?.data || "null",
  );
const save = (code, r) =>
  db
    .prepare("INSERT OR REPLACE INTO rooms VALUES(?,?)")
    .run(code, JSON.stringify(r));
const server = http.createServer(async (req, res) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (req.url.startsWith("/auth/")) return auth.route(req, res);
  if (!["GET", "HEAD"].includes(req.method)) return res.writeHead(405).end();
  try {
    const path =
      req.url.split("?")[0] === "/" ? "/index.html" : req.url.split("?")[0];
    if (
      !/^\/(assets\/)?[\w.-]+\.(js|css|html|png|woff2|webmanifest)$/.test(path)
    )
      throw Error();
    const data = await readFile("dist" + path);
    res.setHeader(
      "Content-Type",
      {
        css: "text/css",
        html: "text/html",
        js: "text/javascript",
        woff2: "font/woff2",
        png: "image/png",
        webmanifest: "application/manifest+json",
      }[path.split(".").pop()],
    );
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});
server.maxConnections = 256;
let connections = 0,
  newGames = 0;
setInterval(() => {
  connections = 0;
  newGames = 0;
}, 60000).unref();
const io = new Server(server, {
  maxHttpBufferSize: 2048,
  transports: ["websocket"],
  connectTimeout: 10000,
  allowRequest(req, cb) {
    const origin = req.headers.origin;
    const permitted =
      !origin ||
      origin === "https://localhost" ||
      origin === "capacitor://localhost" ||
      origin === "https://" + req.headers.host ||
      origin === "http://" + req.headers.host;
    cb(null, permitted && ++connections <= 240 && io.engine.clientsCount < 100);
  },
});
io.on("connection", (s) => {
  const guest = s.handshake.auth?.id;
  if (typeof guest !== "string" || !/^g[0-9a-f]{32}$/.test(guest))
    return s.disconnect();
  const secure =
    !!publicOrigin && s.request.headers.host === new URL(publicOrigin).host;
  const native = ["https://localhost", "capacitor://localhost"].includes(
    s.request.headers.origin,
  );
  const key = secure
    ? native
      ? s.handshake.auth?.session
      : cookie(s.request, "__Host-liget")
    : null;
  const player = auth.session(key);
  const id = (s.data.player = player || guest);
  if (player) {
    try {
      auth.claim(guest, player);
    } catch {
      return s.disconnect();
    }
  }
  s.emit("profile", {
    enabled: secure ? auth.enabled : [],
    linked: player ? auth.linked(player) : [],
  });
  let attempts = 0;
  s.on("account", (a, reply) => {
    if (typeof reply !== "function") return;
    try {
      if (!secure || ++attempts > 12 || auth.session(key) !== player)
        throw Error();
      if (a.type === "logout") {
        auth.revoke(key);
        return reply({ ok: true });
      }
      if (a.type === "begin")
        return reply({
          url: auth.begin(a.provider, a.challenge, native, player),
        });
      if (a.type === "finish")
        return reply({
          receipt: auth.finish(a.grant, a.proof, player, native),
        });
    } catch {}
    reply({ error: true });
  });
  let minute = Date.now(),
    joins = 0;
  let code = "",
    count = 0,
    creates = 0;
  const timer = setInterval(() => {
    count = 0;
  }, 1000);
  s.on("disconnect", () => clearInterval(timer));
  const broadcast = (r) => {
    save(code, r);
    for (const sid of io.sockets.adapter.rooms.get(code) || []) {
      const t = io.sockets.sockets.get(sid);
      if (t) t.emit("state", { ...view(r, t.data.player), code });
    }
  };
  function handle(a) {
    if (++count > 30 || !a || typeof a !== "object") return;
    if (player && auth.session(key) !== player) return s.disconnect();
    const error = (m) => s.emit("notice", m);
    if (Date.now() - minute >= 60000) {
      minute = Date.now();
      joins = creates = 0;
    }
    if (!["stats", "join", "new", "leave", "start", "move"].includes(a.type))
      return;
    if (
      [a.mode, a.level, a.name, a.code].some(
        (x) => x !== undefined && (typeof x !== "string" || x.length > 64),
      )
    )
      return;
    if (a.type === "stats") {
      const best = db
        .prepare(
          "SELECT name,time FROM results WHERE mode=? AND level=? AND (?<>'daily' OR day=?) ORDER BY time LIMIT 20",
        )
        .all(String(a.mode), String(a.level), String(a.mode), day());
      const history = db
        .prepare(
          "SELECT mode,level,time,day FROM results WHERE id=? ORDER BY rowid DESC LIMIT 20",
        )
        .all(id);
      return s.emit("stats", { best, history });
    }
    if (a.type === "leave") {
      if (code) s.leave(code);
      code = "";
      return;
    }
    if (a.type === "join" || a.type === "new") {
      if (++joins > 40) return error("Túl sok próbálkozás. Várj egy percet.");
      let key = String(a.code || "").toUpperCase(),
        r;
      if (a.type === "new") {
        if (
          ++creates > 12 ||
          ++newGames > 120 ||
          !Object.hasOwn(levels, a.level) ||
          !["solo", "race", "coop", "daily"].includes(a.mode)
        )
          return error("Nem indítható játék.");
        if (a.mode === "daily") {
          const d = day();
          let template = load(d);
          if (!template) {
            template = create("daily", "medium");
            save(d, template);
          }
          key = "DAILY-" + d + "-" + id.toUpperCase();
          r = load(key) || create("daily", "medium", template);
          r.day = d;
        } else {
          do {
            key = randomBytes(4).toString("hex").toUpperCase();
          } while (load(key));
          r = create(a.mode, a.level);
        }
      } else {
        r = load(key);
        if (
          !r ||
          (!/^[A-F0-9]{8}$/.test(key) &&
            !(r.mode === "daily" && r.players[id])) ||
          (!r.players[id] &&
            (r.mode === "solo" ||
              r.shared.end ||
              (r.mode === "race" && r.start) ||
              Object.keys(r.players).length >= 8))
        )
          return error("A szoba nem található vagy már lezárult.");
      }
      if (code !== key && (io.sockets.adapter.rooms.get(key)?.size || 0) >= 16)
        return error("A szoba megtelt.");
      if (code) s.leave(code);
      code = key;
      enter(
        r,
        id,
        String(a.name || "Vendég")
          .replace(/[^\p{L}\p{M}0-9 _-]/gu, "")
          .trim()
          .slice(0, 16) || "Vendég",
      );
      s.join(code);
      return broadcast(r);
    }
    if (!code) return;
    const r = load(code);
    if (!r?.players[id]) return;
    if (
      a.type === "start" &&
      r.mode === "race" &&
      !r.start &&
      Object.keys(r.players)[0] === id &&
      Object.keys(r.players).length >= 2
    )
      r.start = Date.now();
    if (a.type === "move") {
      const result = move(r, id, a);
      if (result) s.emit("feedback", { result, i: a.i });
      if (result === "ok" && own(r, id).end) {
        for (const [k, p] of Object.entries(r.players)) {
          const b = own(r, k);
          if (b.end)
            db.prepare(
              "INSERT OR IGNORE INTO results VALUES(?,?,?,?,?,?,?)",
            ).run(
              code,
              k,
              p.name,
              r.mode,
              r.level,
              r.day || day(),
              score(r, b),
            );
        }
      }
    }
    broadcast(r);
  }
  s.on("action", (a) => {
    try {
      handle(a);
    } catch {
      s.emit("notice", "A művelet nem sikerült. Próbáld újra később.");
    }
  });
});
server.listen(
  Number(process.env.PORT || 4173),
  process.env.HOST || "127.0.0.1",
  () => console.log("Sudoku Liget ready"),
);
