import { getSudoku } from "sudoku-gen";
export const levels = {
  easy: "Könnyű",
  medium: "Közepes",
  hard: "Nehéz",
  expert: "Mester",
};
export const modes = {
  solo: "Egyedül",
  coop: "Közösen",
  race: "Verseny",
  daily: "Napi kihívás",
};
export function board(puzzle) {
  return { cells: puzzle, errors: 0, hints: 0, end: 0 };
}
export function create(mode, level, game = getSudoku(level)) {
  return {
    ...game,
    mode,
    level,
    start: mode === "race" ? 0 : Date.now(),
    players: {},
    shared: board(game.puzzle),
  };
}
export function enter(r, id, name) {
  r.players[id] ??= { name, selection: -1, board: board(r.puzzle) };
}
export const own = (r, id) =>
  r.mode === "race" ? r.players[id].board : r.shared;
export const elapsed = (r, b) =>
  r.start
    ? Math.max(0, Math.floor(((b.end || Date.now()) - r.start) / 1000))
    : 0;
export const penalty = (b) => b.errors * 10 + b.hints * 30;
export const score = (r, b) => elapsed(r, b) + penalty(b);
export function move(r, id, { i, n }) {
  const b = own(r, id);
  if (!r.start || b.end || !Number.isInteger(i) || i < 0 || i > 80) return;
  r.players[id].selection = i;
  if (n === undefined || b.cells[i] !== "-") return;
  if (n === 0) b.hints++;
  else if (!Number.isInteger(n) || n < 1 || n > 9) return;
  else if (String(n) !== r.solution[i]) {
    b.errors++;
    return "wrong";
  }
  b.cells = b.cells.slice(0, i) + r.solution[i] + b.cells.slice(i + 1);
  if (!b.cells.includes("-")) b.end = Date.now();
  return "ok";
}
export function view(r, id) {
  const b = own(r, id);
  return {
    mode: r.mode,
    level: r.level,
    puzzle: r.start ? r.puzzle : "",
    b: r.start ? b : board(""),
    seconds: elapsed(r, b),
    started: !!r.start,
    host: Object.keys(r.players)[0] === id,
    players: Object.entries(r.players).map(([key, p]) => {
      const a = own(r, key);
      return {
        name: p.name,
        me: key === id,
        selection: r.mode === "coop" ? p.selection : -1,
        left: a.cells.split("-").length - 1,
        result: a.end ? score(r, a) : null,
      };
    }),
  };
}
