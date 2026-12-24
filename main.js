import { setupAccount } from "./account-client.js";
import { io } from "socket.io-client";
import { Capacitor } from "@capacitor/core";
import {
  createElement,
  Grid3x3,
  Moon,
  Sun,
  ChevronRight,
  ChevronLeft,
  Users,
  Flag,
  Trophy,
  Volume2,
  VolumeX,
  CalendarDays,
  Grid2x2,
  Undo2,
  Pencil,
  Eraser,
  Lightbulb,
  Copy,
  Clock3,
  History,
  Plus,
  Play,
  Settings2,
} from "lucide";
import "@fontsource-variable/atkinson-hyperlegible-next/index.css";

import "@fontsource-variable/bricolage-grotesque/index.css";

import "@fontsource-variable/atkinson-hyperlegible-mono/index.css";
import "./style.css";
import { create, enter, view, move, levels, modes, penalty } from "./engine";
const $ = (q) => document.querySelector(q),
  root = $("main"),
  ls = localStorage;
const icon = (i) => createElement(i).outerHTML;
const btn = (a, t, c = "") =>
  `<button data-a="${a}" class="${c}">${t}</button>`;
const options = (all, v) =>
  Object.entries(all)
    .map(
      ([k, t]) =>
        `<option value="${k}" ${v === k ? "selected" : ""}>${t}</option>`,
    )
    .join("");
const fmt = (n) => Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
const id = (ls.guest ??=
  "g" +
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join(""));
const native = Capacitor.isNativePlatform();
const url =
  native && import.meta.env.VITE_SERVER
    ? import.meta.env.VITE_SERVER
    : ls.server || (native ? "" : location.origin);
let socket = io(url || location.origin, {
  autoConnect: false,
  transports: ["websocket"],
  auth: { id },
});
const account = setupAccount(socket, native, url, notice);
let page = "home",
  level = ls.level || "medium",
  mode = "solo",
  g,
  local,
  selected = -1,
  pencil = false,
  notes = {},
  undo = [],
  stamp,
  wrong = -1,
  stats,
  toastTimer,
  ctx;
const nick = () => ls.nick || "Játékos " + id.slice(-3);
const safe = (s) => String(s).replace(/[<>&"']/g, "");
function notice(t) {
  clearTimeout(toastTimer);
  let el =
    $("aside") || document.body.appendChild(document.createElement("aside"));
  el.textContent = t;
  toastTimer = setTimeout(() => el.remove(), 2300);
}
function feedback({ result, i }) {
  if (result === "wrong") {
    wrong = i;
    notice("Ez most nem jó. +10 mp");
    setTimeout(() => {
      wrong = -1;
      if (page === "game") paint();
    }, 600);
  }
  if (ls.mute !== "1" && ctx) {
    let o = ctx.createOscillator(),
      v = ctx.createGain();
    o.connect(v).connect(ctx.destination);
    o.frequency.value = result === "wrong" ? 174 : 660;
    v.gain.value = 0.08;
    v.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    o.start();
    o.stop(ctx.currentTime + 0.2);
  }
}
function send(type, data = {}) {
  if (!socket.connected) {
    notice("Nincs szerverkapcsolat. Az egyéni játék offline is működik.");
    return;
  }
  socket.emit("action", { type, ...data });
}
socket.on("connect", () => {
  if (page === "game" && !local && g)
    send("join", { code: g.code, name: nick() });
  if (page === "stats") fetchStats();
  status();
});
document.documentElement.dataset.theme = ls.theme || "light";
function status() {
  if ($("#status"))
    $("#status").textContent = socket.connected ? "Online" : "Offline";
}
socket.on("disconnect", () => {
  status();
  if (page === "game" && !local)
    notice("Kapcsolat megszakadt. Újracsatlakozás…");
});
socket.on("notice", notice);
socket.on("state", (state) => {
  if (local) return;
  accept(state);
});
socket.on("feedback", feedback);
socket.on("stats", (v) => {
  stats = v;
  if (page === "stats") render();
});
function fetchStats() {
  if (socket.connected)
    send("stats", { mode, level: mode === "daily" ? "medium" : level });
}
function head(title) {
  return `<header>${btn("home", icon(ChevronLeft), "round")}<h2>${title}</h2>${btn("sound", icon(ls.mute === "1" ? VolumeX : Volume2), "round")}</header>`;
}
function row(a, i, t, d, c = "") {
  return btn(
    a,
    `<em class="${c}">${icon(i)}</em><span>${t}<small>${d}</small></span>${icon(ChevronRight)}`,
    "row",
  );
}
function render() {
  if (page === "game") return paint();
  if (page === "home") {
    root.innerHTML = `<header><div class="brand">${icon(Grid3x3)}Sudoku Liget</div>${btn("theme", icon(ls.theme === "dark" ? Sun : Moon), "round theme")}${btn("settings", icon(Settings2) + '<span id="status"></span>', "status")}</header>
<section class="hero daily"><div class="tag">${icon(CalendarDays)} NAPI KIHÍVÁS</div><h1>${new Date().toLocaleDateString("hu-HU", { month: "long", day: "numeric", timeZone: "UTC" })}</h1>${btn("daily", "Játék " + icon(Play), "sun")}</section>
<div class="line"><h2>Új játék</h2><select id="level">${options(levels, level)}</select></div>
${ls.last ? row("resume", History, "Folytatás", modes[JSON.parse(ls.last).mode]) : ""}
${row("solo", Grid2x2, "Egyedül", "Játssz a saját tempódban")}
${row("coop", Users, "Közösen", "Egy tábla, közös megoldás", "lime")}
${row("race", Flag, "Verseny", "Azonos feladvány, külön táblák", "peach")}
<div class="foot">${btn("join", icon(Plus) + "Szobakód")}${btn("stats", icon(Trophy) + "Ranglista")}</div>`;
    root.insertAdjacentHTML("beforeend", '<section id="account"></section>');
    account.refresh();
    status();
    return;
  }
  if (page === "settings" || page === "join") {
    const joining = page === "join";
    root.innerHTML =
      head(joining ? "Csatlakozás" : "Beállítások") +
      `<label>Játékosnév<input id="name" maxlength="16" value="${safe(nick())}"></label>${joining ? '<label>Szobakód<input id="code" maxlength="8" placeholder="8 karakter" autocapitalize="characters"></label>' : native && import.meta.env.VITE_SERVER ? "" : `<label>Játékszerver<input id="url" type="url" value="${safe(url)}"></label>`}${btn(joining ? "enter" : "save", joining ? "Belépés" : "Mentés", "primary")}`;
    return;
  }
  if (page === "stats") {
    const rows = (items, h) =>
      items?.length
        ? items
            .map(
              (x, j) =>
                `<div class="entry"><b>${h ? x.day : j + 1 + "."}</b>${h ? modes[x.mode] + " · " + levels[x.level] : safe(x.name)}<strong>${fmt(x.time)}</strong></div>`,
            )
            .join("")
        : "<p>Még nincs eredmény.</p>";
    root.innerHTML =
      head("Ranglista") +
      `<div class="line"><select id="mode">${options(modes, mode)}</select>${mode !== "daily" ? `<select id="level">${options(levels, level)}</select>` : ""}</div><p>Idő + hibánként 10 mp + segítségenként 30 mp</p>${socket.connected ? rows(stats?.best) : "<p>A ranglistához szerverkapcsolat kell.</p>"}<h2>Legutóbbi játékok</h2>${rows(stats?.history, true)}`;
  }
}
function accept(state) {
  if (page !== "game" || (!g?.started && state.started)) {
    selected = state.b.cells.indexOf("-");
    pencil = false;
    undo = [];
    notes = JSON.parse(ls["notes" + state.code] || "{}");
  }
  g = state;
  stamp = Date.now();
  page = "game";
  if (!g.b.end) ls.last = JSON.stringify({ code: g.code, mode: g.mode });
  else {
    delete ls.last;
    delete ls["notes" + g.code];
  }
  paint();
}
function solo(saved) {
  local = saved || create("solo", level);
  enter(local, id, nick());
  syncLocal();
}
function syncLocal() {
  ls.offline = JSON.stringify(local);
  accept({ ...view(local, id), code: "offline" });
}
const related = (i, j) =>
  i % 9 === j % 9 ||
  Math.floor(i / 9) === Math.floor(j / 9) ||
  (Math.floor(i / 27) === Math.floor(j / 27) &&
    Math.floor((i % 9) / 3) === Math.floor((j % 9) / 3));
function clock() {
  if ($("#time"))
    $("#time").textContent = fmt(
      g.seconds + (g.b.end ? 0 : Math.floor((Date.now() - stamp) / 1000)),
    );
}
setInterval(clock, 500);
function paint() {
  const { mode: m, b, players } = g;
  const multi = ["coop", "race"].includes(m);
  let people = multi
    ? `<div class="room">${btn("copy", g.code + icon(Copy))}<div>${players.map((p, j) => `<small class="p${j}">${p.me ? "Te" : safe(p.name)}${m === "race" && g.started ? " · " + (p.result !== null ? fmt(p.result) : p.left + " üres") : ""}</small>`).join("")}</div></div>`
    : "";
  root.innerHTML = head(modes[m]) + people;
  if (!g.started) {
    root.innerHTML += `<section class="hero"><h2>Versenyszoba</h2><h1>${g.code}</h1></section><p>Küldd el a kódot a többieknek. A főmenüben a Szobakód gombbal tudnak belépni.</p>${g.host && players.length > 1 ? btn("start", "Verseny indítása", "primary") : "Várakozás a rajtra…"}`;
    return;
  }
  if (b.end) {
    root.innerHTML += `<section class="hero"><h2>Megoldottad!</h2><h1>${fmt(g.seconds + penalty(b))}</h1></section><p>Játékidő ${fmt(g.seconds)} · ${b.errors} hiba · ${b.hints} segítség</p>${btn("home", "Vissza a ligetbe", "primary")}`;
    return;
  }
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  root.innerHTML += `<div class="meta">${levels[g.level]}<span>${icon(Clock3)}<b id="time"></b></span><span>Hiba ${b.errors} · +${penalty(b)} mp</span></div>
<div class="board">${[...b.cells]
    .map((v, i) => {
      let mark =
        v === "-"
          ? `<sub>${digits.map((n) => "<i>" + ((notes[i] || "").includes(String(n)) ? n : "") + "</i>").join("")}</sub>`
          : v;
      return btn(
        "cell" + i,
        mark,
        [
          g.puzzle[i] === "-" ? "filled" : "",
          related(i, selected) ? "peer" : "",
          v !== "-" && v === b.cells[selected] ? "same" : "",
          selected === i ? "sel" : "",
          ...players.flatMap((p, j) =>
            !p.me && p.selection === i ? ["other", "p" + j] : [],
          ),
          wrong === i ? "wrong" : "",
        ].join(" "),
      );
    })
    .join("")}</div>
<div class="tools">${[
    ["undo", Undo2, "Vissza"],
    ["erase", Eraser, "Törlés"],
    ["pen", Pencil, "Jegyzet"],
    ["hint", Lightbulb, "Tipp +30"],
  ]
    .map(([a, i, t]) =>
      btn(a, icon(i) + t, a === "pen" && pencil ? "active" : ""),
    )
    .join("")}</div>
<div class="keys">${digits.map((n) => btn("num" + n, n, b.cells.split(n).length === 10 ? "done" : "")).join("")}</div>`;
  clock();
}
function play(n) {
  if (!g?.started || g.b.end || selected < 0) return;
  if (n !== undefined && g.b.cells[selected] !== "-")
    return notice("Válassz üres mezőt.");
  if (pencil && n) {
    let s = notes[selected] || "";
    edit(s.includes(n) ? s.replace(n, "") : s + n);
    return;
  }
  const a = { i: selected, n };
  if (local) {
    const result = move(local, id, a);
    if (result) feedback({ result, i: selected });
    syncLocal();
  } else send("move", a);
}
function edit(s) {
  undo.push({ ...notes });
  notes[selected] = s;
  saveNotes();
}
function saveNotes() {
  ls["notes" + g.code] = JSON.stringify(notes);
  paint();
}
function act(a) {
  if (a === "logout" || a.startsWith("login-")) return account.act(a);
  if (a === "home") {
    if (!local && page === "game" && socket.connected) send("leave");
    local = g = null;
    page = "home";
    return render();
  }
  if (a === "theme") {
    document.documentElement.dataset.theme = ls.theme =
      ls.theme === "dark" ? "light" : "dark";
    return render();
  }
  if (a === "sound") {
    ls.mute = ls.mute === "1" ? "0" : "1";
    return render();
  }
  if (a === "stats") {
    page = a;
    fetchStats();
    return render();
  }
  if (["settings", "join"].includes(a)) {
    page = a;
    return render();
  }
  if (a === "save" || a === "enter") {
    ls.nick = $("#name").value.trim();
    if (a === "enter")
      return send("join", { code: $("#code").value.trim(), name: nick() });
    if (!$("#url")) return act("home");
    let u = $("#url").value.trim();
    if (u) {
      try {
        let x = new URL(u);
        if (
          !["http:", "https:"].includes(x.protocol) ||
          x.username ||
          x.password
        )
          throw Error();
        u = x.origin;
      } catch {
        return notice("Érvénytelen szervercím.");
      }
    }
    ls.server = u;
    return location.reload();
  }
  if (a === "resume") {
    const last = JSON.parse(ls.last);
    return last.code === "offline"
      ? solo(JSON.parse(ls.offline))
      : send("join", { code: last.code, name: nick() });
  }
  if (a === "solo" && !socket.connected) return solo();
  if (Object.hasOwn(modes, a))
    return send("new", { name: nick(), mode: a, level });
  if (a === "start") return send("start");
  if (a === "copy")
    return (
      navigator.clipboard
        ?.writeText(g.code)
        .then(() => notice("Kód másolva"))
        .catch(() => notice(g.code)) || notice(g.code)
    );
  if (a.startsWith("cell")) {
    selected = +a.slice(4);
    paint();
    if (g.mode === "coop") play();
    return;
  }
  if (a.startsWith("num")) return play(+a.slice(3));
  if (a === "hint") return play(0);
  if (a === "pen") {
    pencil = !pencil;
    paint();
  }
  if (a === "erase") edit("");
  if (a === "undo" && undo.length) {
    notes = undo.pop();
    saveNotes();
  }
}
root.onclick = (e) => {
  const b = e.target.closest("button");
  if (b) {
    ctx ??= new AudioContext();
    act(b.dataset.a);
  }
};
root.onchange = (e) => {
  if (e.target.id === "level") ls.level = level = e.target.value;
  else if (e.target.id === "mode") mode = e.target.value;
  else return;
  if (page === "stats") {
    stats = null;
    fetchStats();
    render();
  }
};
window.onkeydown = (e) => {
  if (page !== "game") return;
  if (/^[1-9]$/.test(e.key)) play(+e.key);
  if ((e.ctrlKey || e.metaKey) && e.key === "z") act("undo");
};
render();
account.start();
if (!native && "serviceWorker" in navigator && location.port !== "5173")
  navigator.serviceWorker.register("/sw.js").catch(() => {});
