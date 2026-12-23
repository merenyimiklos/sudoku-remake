import test from "node:test";
import assert from "node:assert/strict";
import { create, enter, own, move, view, penalty, levels } from "./engine.js";
for (const level of Object.keys(levels))
  test(level, () => {
    const r = create("coop", level);
    enter(r, "one", "A");
    enter(r, "two", "B");
    const i = r.puzzle.indexOf("-");
    assert.equal(
      move(r, "one", { i, n: (Number(r.solution[i]) % 9) + 1 }),
      "wrong",
    );
    move(r, "two", { i, n: 0 });
    assert.equal(own(r, "one").cells[i], r.solution[i]);
    assert.equal(penalty(r.shared), 40);
    for (let i = 0; i < 81; i++) move(r, "one", { i, n: +r.solution[i] });
    assert.ok(r.shared.end);
    assert.equal(r.shared.cells, r.solution);
  });
test("race privacy", () => {
  const r = create("race", "easy");
  enter(r, "one", "A");
  enter(r, "two", "B");
  const i = r.puzzle.indexOf("-");
  move(r, "one", { i, n: 0 });
  assert.equal(own(r, "one").cells, r.puzzle);
  r.start = Date.now();
  move(r, "one", { i, n: 0 });
  assert.equal(view(r, "two").b.cells, r.puzzle);
  assert.equal(view(r, "two").players[0].selection, -1);
  assert.ok(!JSON.stringify(view(r, "two")).includes(r.solution));
});
