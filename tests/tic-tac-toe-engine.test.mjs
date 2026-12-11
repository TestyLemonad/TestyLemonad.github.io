import test from "node:test";
import assert from "node:assert/strict";
import {
  chooseMove,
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
