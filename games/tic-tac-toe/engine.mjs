export const MARKS = Object.freeze(["X", "O"]);

export function otherMark(mark) {
  return mark === "X" ? "O" : "X";
}

function markAt(cell) {
  if (typeof cell === "string") return cell;
  return cell?.mark ?? cell?.v ?? "";
}

export function getWinLines(size = 3) {
  if (!Number.isInteger(size) || size < 1) return [];

  const lines = [];
  for (let row = 0; row < size; row += 1) {
    const horizontal = [];
    const vertical = [];
    for (let column = 0; column < size; column += 1) {
      horizontal.push(row * size + column);
      vertical.push(column * size + row);
    }
    lines.push(horizontal, vertical);
  }

  const mainDiagonal = [];
  const antiDiagonal = [];
  for (let index = 0; index < size; index += 1) {
    mainDiagonal.push(index * size + index);
    antiDiagonal.push(index * size + (size - index - 1));
  }
  lines.push(mainDiagonal, antiDiagonal);
  return lines;
}

export function getWinner(board, size = 3) {
  if (!Array.isArray(board) || board.length !== size * size) return null;

  for (const line of getWinLines(size)) {
    const first = markAt(board[line[0]]);
    if (first && line.every((index) => markAt(board[index]) === first)) {
      return first;
    }
  }

  return board.every((cell) => markAt(cell)) ? "draw" : null;
}

export function getEmptyCells(board) {
  return board.reduce((empty, cell, index) => {
    if (!markAt(cell)) empty.push(index);
    return empty;
  }, []);
}

function orderedMoves(board, size) {
  const empty = getEmptyCells(board);
  const middleLow = Math.floor((size - 1) / 2);
  const middleHigh = Math.ceil((size - 1) / 2);
  const centers = [];
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      if (
        (row === middleLow || row === middleHigh) &&
        (column === middleLow || column === middleHigh)
      ) {
        centers.push(row * size + column);
      }
    }
  }

  const corners = [0, size - 1, size * (size - 1), size * size - 1];
  const preferred = [...new Set([...centers, ...corners])];
  return [
    ...preferred.filter((index) => empty.includes(index)),
    ...empty.filter((index) => !preferred.includes(index)),
  ];
}

function immediateMove(board, mark, size) {
  for (const index of orderedMoves(board, size)) {
    board[index] = mark;
    const wins = getWinner(board, size) === mark;
    board[index] = "";
    if (wins) return index;
  }
  return null;
}

export function chooseEasyMove(board, _mark, _size = 3, random = Math.random) {
  const empty = getEmptyCells(board);
  if (empty.length === 0) return null;
  return empty[Math.floor(random() * empty.length)];
}

export function chooseNormalMove(board, mark, size = 3) {
  const winning = immediateMove(board, mark, size);
  if (winning !== null) return winning;

  const blocking = immediateMove(board, otherMark(mark), size);
  if (blocking !== null) return blocking;

  const strategic = orderedMoves(board, size);
  return strategic[0] ?? null;
}

function evaluatePosition(board, size, aiMark, depthLeft, maxDepth) {
  const winner = getWinner(board, size);
  if (winner === aiMark) return 10000 + depthLeft;
  if (winner === otherMark(aiMark)) return -10000 - depthLeft;
  if (winner === "draw") return 0;

  const weights = [0, 2, 12, 90, 700, 5000];
  let score = 0;
  for (const line of getWinLines(size)) {
    let own = 0;
    let enemy = 0;
    for (const index of line) {
      if (board[index] === aiMark) own += 1;
      else if (board[index] === otherMark(aiMark)) enemy += 1;
    }
    if (own && enemy) continue;
    if (own) score += weights[Math.min(own, weights.length - 1)] ?? 0;
    if (enemy) score -= weights[Math.min(enemy, weights.length - 1)] ?? 0;
  }

  // Prefer keeping the center on larger boards when tactics are otherwise equal.
  const middle = (size - 1) / 2;
  for (let index = 0; index < board.length; index += 1) {
    if (board[index] !== aiMark) continue;
    const row = Math.floor(index / size);
    const column = index % size;
    score += Math.max(0, size - (Math.abs(row - middle) + Math.abs(column - middle)));
  }

  return score + (maxDepth - depthLeft) * 0.001;
}

function search(board, size, aiMark, turn, depthLeft, maxDepth, alpha, beta) {
  const winner = getWinner(board, size);
  if (winner || depthLeft === 0) {
    return evaluatePosition(board, size, aiMark, depthLeft, maxDepth);
  }

  const maximizing = turn === aiMark;
  let best = maximizing ? -Infinity : Infinity;
  for (const index of orderedMoves(board, size)) {
    board[index] = turn;
    const score = search(
      board,
      size,
      aiMark,
      otherMark(turn),
      depthLeft - 1,
      maxDepth,
      alpha,
      beta,
    );
    board[index] = "";

    if (maximizing) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (beta <= alpha) break;
  }
  return best;
}

export function chooseHardMove(board, mark, size = 3) {
  const moves = orderedMoves(board, size);
  if (moves.length === 0) return null;

  // A complete alpha-beta search makes the hard bot unbeatable in classic 3×3.
  // On the expanded 4×4 ability board, a deep heuristic search keeps it tactical
  // without making each turn noticeably slow on a phone.
  const maxDepth = size === 3 ? moves.length : Math.min(5, moves.length);
  let bestMove = moves[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const index of moves) {
    board[index] = mark;
    const score = search(
      board,
      size,
      mark,
      otherMark(mark),
      maxDepth - 1,
      maxDepth,
      alpha,
      beta,
    );
    board[index] = "";

    if (score > bestScore) {
      bestScore = score;
      bestMove = index;
    }
    alpha = Math.max(alpha, bestScore);
  }

  return bestMove;
}

export function chooseMove(board, mark, difficulty = "easy", size = 3) {
  const normalizedBoard = board.map(markAt);
  if (!MARKS.includes(mark) || getEmptyCells(normalizedBoard).length === 0) {
    return null;
  }

  if (difficulty === "hard") return chooseHardMove(normalizedBoard, mark, size);
  if (difficulty === "normal") return chooseNormalMove(normalizedBoard, mark, size);
  return chooseEasyMove(normalizedBoard, mark, size);
}
