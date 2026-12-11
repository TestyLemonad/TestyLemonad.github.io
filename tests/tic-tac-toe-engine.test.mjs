import test from "node:test";
import assert from "node:assert/strict";
import {
  applyAbility,
  chooseMove,
  getAbilityTargets,
  getWinner,
  getWinLines,
  otherMark,
} from "../games/tic-tac-toe/engine.mjs";

test("builds row, column and diagonal winning lines for each board size", () => {
  assert.equal(getWinLines(3).length, 8);
  assert.equal(getWinLines(4).length, 10);
  assert.equal(getWinLines(4)[0].length, 4);
});

test("detects wins, draws and unfinished games", () => {
  assert.equal(getWinner(["X", "X", "X", "", "O", "", "O", "", ""], 3), "X");
  assert.equal(getWinner(["X", "O", "X", "X", "O", "O", "O", "X", "X"], 3), "draw");
  assert.equal(getWinner(["X", "O", "", "", "X", "", "O", "", ""], 3), null);
  assert.equal(getWinner(["O", "", "", "", "O", "", "", "", "O"], 3), "O");
});

test("easy bot selects from the available cells", () => {
  const board = ["X", "", "O", "", "X", "", "", "", "O"];
  const move = chooseMove(board, "O", "easy", 3);
  assert.ok([1, 3, 5, 6, 7].includes(move));
  assert.equal(chooseMove(Array(9).fill("X"), "O", "easy", 3), null);
});

test("normal bot takes a win before blocking", () => {
  const winningBoard = ["O", "O", "", "X", "X", "", "", "", ""];
  assert.equal(chooseMove(winningBoard, "O", "normal", 3), 2);
});

test("normal bot blocks an opponent's immediate win", () => {
  const board = ["X", "X", "", "O", "", "", "", "", "O"];
  assert.equal(chooseMove(board, "O", "normal", 3), 2);
});

test("hard bot never loses a classic 3 by 3 game, whether it starts or replies", () => {
  for (const humanMark of ["X", "O"]) {
    const botMark = otherMark(humanMark);
    let visited = 0;

    function explore(board, turn) {
      const outcome = getWinner(board, 3);
      if (outcome) {
        visited += 1;
        assert.notEqual(outcome, humanMark, `hard bot lost from position ${board.join("")}`);
        return;
      }

      if (turn === botMark) {
        const next = [...board];
        next[chooseMove(next, botMark, "hard", 3)] = botMark;
        explore(next, humanMark);
        return;
      }

      for (let index = 0; index < board.length; index += 1) {
        if (board[index]) continue;
        const next = [...board];
        next[index] = humanMark;
        explore(next, botMark);
      }
    }

    explore(Array(9).fill(""), "X");
    assert.ok(visited > 0);
  }
});

function makeBoard(size, marks = {}, shields = []) {
  return Array.from({ length: size * size }, (_value, index) => ({
    mark: marks[index] || "",
    shielded: shields.includes(index),
    ghost: false,
  }));
}

test("targeting abilities only highlight legal, unshielded targets", () => {
  const board = makeBoard(3, { 1: "O", 2: "O", 4: "X", 7: "O" }, [7]);
  assert.deepEqual(getAbilityTargets(board, 3, "X", "virus"), [1, 2]);
  assert.deepEqual(getAbilityTargets(board, 3, "X", "shield"), [4]);
  assert.deepEqual(getAbilityTargets(board, 3, "X", "swap"), [1, 2]);
  assert.deepEqual(getAbilityTargets(board, 3, "X", "hypno"), [1, 2]);
  assert.deepEqual(getAbilityTargets(board, 3, "X", "ghost"), [0, 3, 5, 6, 8]);
  assert.deepEqual(getAbilityTargets(board, 3, "X", "cannon"), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(getAbilityTargets(board, 3, "X", "saw"), [2]);
  assert.deepEqual(getAbilityTargets(board, 3, "X", "portal"), [1, 2, 4]);
});

test("virus and swap change exactly the selected enemy sign without mutating the old board", () => {
  const board = makeBoard(3, { 0: "X", 1: "O", 8: "O" });
  const infected = applyAbility(board, 3, "X", "virus", 1);
  assert.equal(infected.ok, true);
  assert.equal(infected.board[1].mark, "X");
  assert.equal(infected.board[8].mark, "O");
  assert.equal(board[1].mark, "O");

  const rejected = applyAbility(board, 3, "X", "virus", 8);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.reason, "invalid-target");

  const swapped = applyAbility(board, 3, "X", "swap", 8);
  assert.equal(swapped.ok, true);
  assert.equal(swapped.board[8].mark, "X");
});

test("shield protects a mark from cannon and invalid targets do not consume an ability", () => {
  const board = makeBoard(3, { 3: "O", 4: "X", 5: "O" });
  const shielded = applyAbility(board, 3, "X", "shield", 4);
  assert.equal(shielded.ok, true);
  assert.equal(shielded.board[4].shielded, true);

  const cannon = applyAbility(shielded.board, 3, "O", "cannon", 3);
  assert.equal(cannon.ok, true);
  assert.equal(cannon.board[3].mark, "");
  assert.equal(cannon.board[4].mark, "X");
  assert.equal(cannon.board[4].shielded, true);
  assert.equal(cannon.board[5].mark, "");

  const invalidShield = applyAbility(board, 3, "X", "shield", 3);
  assert.equal(invalidShield.ok, false);
  assert.equal(invalidShield.reason, "invalid-target");
});

test("pointless cannon, saw and portal actions are rejected instead of consuming a turn", () => {
  const cannonBoard = makeBoard(3, { 0: "O" }, [0]);
  assert.equal(getAbilityTargets(cannonBoard, 3, "X", "cannon").length, 0);
  assert.equal(applyAbility(cannonBoard, 3, "X", "cannon", 0).reason, "no-target");

  const cornersProtected = makeBoard(3, { 0: "X", 2: "O", 6: "X", 8: "O" }, [0, 2, 6, 8]);
  assert.equal(applyAbility(cornersProtected, 3, "X", "saw").reason, "no-target");
  assert.equal(applyAbility(cornersProtected, 3, "X", "portal").reason, "no-target");
});

test("expand preserves cell positions, ghost marks and shields on a 4 by 4 board", () => {
  const board = makeBoard(3, { 0: "O", 4: "X" }, [4]);
  board[0].ghost = true;
  const expanded = applyAbility(board, 3, "X", "expand");
  assert.equal(expanded.ok, true);
  assert.equal(expanded.size, 4);
  assert.equal(expanded.board.length, 16);
  assert.equal(expanded.board[0].mark, "O");
  assert.equal(expanded.board[0].ghost, true);
  assert.equal(expanded.board[5].mark, "X");
  assert.equal(expanded.board[5].shielded, true);
  assert.equal(applyAbility(expanded.board, 4, "O", "expand").reason, "board-full");
});

test("ghost, hypno and stun have distinct, predictable effects", () => {
  const board = makeBoard(3, { 0: "X", 1: "O", 4: "O" }, [4]);
  const ghost = applyAbility(board, 3, "X", "ghost", 8);
  assert.equal(ghost.board[8].mark, "X");
  assert.equal(ghost.board[8].ghost, true);

  const hypno = applyAbility(board, 3, "X", "hypno", undefined, { random: () => 0 });
  assert.equal(hypno.affected[0], 1);
  assert.equal(hypno.board[1].mark, "X");
  assert.equal(hypno.board[4].mark, "O");
  assert.equal(applyAbility(makeBoard(3, { 0: "X" }), 3, "X", "hypno").reason, "no-target");

  const stun = applyAbility(board, 3, "X", "stun");
  assert.equal(stun.stunned, "O");
  assert.equal(stun.board[1].mark, "O");
});

test("saw clears only unshielded corners and portal swaps only unshielded marks", () => {
  const board = makeBoard(3, { 0: "X", 1: "O", 2: "O", 4: "X", 6: "O", 8: "X" }, [0, 4]);
  const saw = applyAbility(board, 3, "O", "saw");
  assert.equal(saw.board[0].mark, "X");
  assert.equal(saw.board[2].mark, "");
  assert.equal(saw.board[6].mark, "");
  assert.equal(saw.board[8].mark, "");

  const portal = applyAbility(board, 3, "O", "portal");
  assert.equal(portal.board[0].mark, "X");
  assert.equal(portal.board[1].mark, "X");
  assert.equal(portal.board[4].mark, "X");
  assert.equal(portal.board[8].mark, "O");
});
