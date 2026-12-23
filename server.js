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
const io = new Server(server, { maxHttpBufferSize: 2048 });
io.on("connection", (s) => {
  const id = s.handshake.auth.id;
  if (typeof id !== "string" || !/^g[0-9a-f]{32}$/.test(id))
    return s.disconnect();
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
      if (t) t.emit("state", { ...view(r, t.handshake.auth.id), code });
    }
  };
  s.on("action", (a) => {
    if (++count > 30 || !a || typeof a !== "object") return;
    const error = (m) => s.emit("notice", m);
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
      let key = String(a.code || "").toUpperCase(),
        r;
      if (a.type === "new") {
        if (
          ++creates > 100 ||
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
  });
});
server.listen(
  Number(process.env.PORT || 4173),
  process.env.HOST || "127.0.0.1",
  () => console.log("Sudoku Liget ready"),
);
