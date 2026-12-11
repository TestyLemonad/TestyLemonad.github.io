import { chooseMove, getEmptyCells, getWinner, otherMark } from "./engine.mjs";

const WIN_TARGET = 3;
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDIGhEhZkSAssATbM6l5vMfemwn2_zvRU8",
  authDomain: "testy-xo-online.firebaseapp.com",
  databaseURL: "https://testy-xo-online-default-rtdb.firebaseio.com",
  projectId: "testy-xo-online",
  storageBucket: "testy-xo-online.firebasestorage.app",
  messagingSenderId: "936157001796",
  appId: "1:936157001796:web:be2446bc94a4934507a411",
};

const SKILLS = [
  {
    id: "virus",
    icon: "🦠",
    name: "Вирус",
    description: "Выбери свой знак — случайный соседний знак соперника перейдёт к тебе.",
    prompt: "Выбери свой знак рядом со знаком соперника.",
  },
  {
    id: "shield",
    icon: "🛡️",
    name: "Щит",
    description: "Защищает твой знак от следующего изменения или очистки.",
    prompt: "Выбери свой знак, который нужно защитить.",
  },
  {
    id: "cannon",
    icon: "💣",
    name: "Пушка",
    description: "Очищает ряд, который ты выберешь на поле.",
    prompt: "Выбери любую клетку в ряду, который нужно очистить.",
  },
  {
    id: "expand",
    icon: "🏗️",
    name: "Поле+",
    description: "Расширяет поле с 3 × 3 до 4 × 4.",
    prompt: "Поле расширено до 4 × 4.",
  },
  {
    id: "swap",
    icon: "🔄",
    name: "Обмен",
    description: "Превращает выбранный знак соперника в твой.",
    prompt: "Выбери знак соперника, который нужно переманить.",
  },
  {
    id: "ghost",
    icon: "👻",
    name: "Призрак",
    description: "Ставит полупрозрачный знак в пустую клетку.",
    prompt: "Выбери пустую клетку для знака-призрака.",
  },
  {
    id: "stun",
    icon: "⚡",
    name: "Стан",
    description: "Соперник пропускает следующий ход, а ты ходишь ещё раз.",
    prompt: "Соперник пропустит следующий ход.",
  },
  {
    id: "saw",
    icon: "🪚",
    name: "Пила",
    description: "Очищает угловые клетки, кроме защищённых щитом.",
    prompt: "Углы поля очищены, защищённые знаки остались.",
  },
  {
    id: "hypno",
    icon: "🌀",
    name: "Гипноз",
    description: "Переманивает выбранный знак соперника, если он не защищён.",
    prompt: "Выбери знак соперника для гипноза.",
  },
  {
    id: "portal",
    icon: "🚪",
    name: "Портал",
    description: "Меняет местами все X и O, которые не защищены щитом.",
    prompt: "Знаки поменялись местами.",
  },
];
const SKILLS_BY_ID = new Map(SKILLS.map((skill) => [skill.id, skill]));

const elements = {
  hero: document.getElementById("hero"),
  menu: document.getElementById("menu-screen"),
  game: document.getElementById("game-screen"),
  difficultySection: document.getElementById("difficulty-section"),
  onlineRoom: document.getElementById("online-room"),
  roomInput: document.getElementById("room-input"),
  variantHelp: document.getElementById("variant-help"),
  abilityGuide: document.getElementById("ability-guide"),
  startButton: document.getElementById("start-button"),
  menuButton: document.getElementById("menu-button"),
  matchLabel: document.getElementById("match-label"),
  roomCodeWrap: document.getElementById("room-code-wrap"),
  roomCode: document.getElementById("room-code"),
  copyRoom: document.getElementById("copy-room"),
  scoreCardX: document.getElementById("score-card-x"),
  scoreCardO: document.getElementById("score-card-o"),
  scoreNameX: document.getElementById("score-name-x"),
  scoreNameO: document.getElementById("score-name-o"),
  scoreX: document.getElementById("score-x"),
  scoreO: document.getElementById("score-o"),
  turnSymbol: document.getElementById("turn-symbol"),
  turnText: document.getElementById("turn-text"),
  stage: document.getElementById("stage"),
  board: document.getElementById("board"),
  playerCardX: document.getElementById("player-card-x"),
  playerCardO: document.getElementById("player-card-o"),
  playerNameX: document.getElementById("player-name-x"),
  playerNameO: document.getElementById("player-name-o"),
  abilitiesX: document.getElementById("abilities-x"),
  abilitiesO: document.getElementById("abilities-o"),
  rerollX: document.getElementById("reroll-x"),
  rerollO: document.getElementById("reroll-o"),
  roundBanner: document.getElementById("round-banner"),
  roundKicker: document.getElementById("round-kicker"),
  roundTitle: document.getElementById("round-title"),
  roundAction: document.getElementById("round-action"),
  toast: document.getElementById("toast"),
};

const state = {
  opponent: "bot",
  variant: "classic",
  difficulty: "easy",
  size: 3,
  board: createBoard(3),
  turn: "X",
  starter: "X",
  round: 1,
  scores: { X: 0, O: 0 },
  humanMark: "X",
  botMark: "O",
  myMark: null,
  players: [],
  skills: { X: [], O: [] },
  rerolls: { X: true, O: true },
  stunned: null,
  status: "menu",
  roundWinner: null,
  matchWinner: null,
  activeSkill: null,
  botThinking: false,
  roomCode: "",
  online: null,
};

let toastTimer = 0;
let firebaseServicesPromise = null;

function createBoard(size) {
  return Array.from({ length: size * size }, () => ({
    mark: "",
    shielded: false,
    ghost: false,
  }));
}

function cloneBoard(board) {
  return board.map((cell) => ({
    mark: cell.mark || "",
    shielded: Boolean(cell.shielded),
    ghost: Boolean(cell.ghost),
  }));
}

function marksFromBoard(board = state.board) {
  return board.map((cell) => cell.mark || "");
}

function drawSkills(size = state.size) {
  const pool = size >= 4 ? SKILLS.filter((skill) => skill.id !== "expand") : SKILLS;
  const shuffled = [...pool];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled.slice(0, Math.min(5, shuffled.length)).map((skill) => ({
    ...skill,
    used: false,
  }));
}

function startRound(starter) {
  state.size = 3;
  state.board = createBoard(3);
  state.turn = starter;
  state.starter = starter;
  state.roundWinner = null;
  state.matchWinner = null;
  state.activeSkill = null;
  state.botThinking = false;
  state.stunned = null;
  state.status = "playing";
  state.rerolls = { X: true, O: true };
  state.skills = state.variant === "abilities"
    ? { X: drawSkills(3), O: drawSkills(3) }
    : { X: [], O: [] };
}

function updateMenu() {
  document.querySelectorAll("[data-opponent]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.opponent === state.opponent));
  });
  document.querySelectorAll("[data-variant]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.variant === state.variant));
  });
  document.querySelectorAll("[data-difficulty]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.difficulty === state.difficulty));
  });

  elements.difficultySection.hidden = state.opponent !== "bot";
  elements.onlineRoom.hidden = state.opponent !== "online";
  elements.abilityGuide.hidden = state.variant !== "abilities";
  elements.startButton.querySelector("span:first-child").textContent = state.opponent === "online"
    ? "Войти / создать комнату"
    : "Начать игру";

  if (state.variant === "abilities") {
    elements.variantHelp.textContent = "У каждого — пять случайных сил на раунд. Собирай линию из трёх знаков или расширь поле и попробуй собрать четыре.";
  } else {
    elements.variantHelp.textContent = "Побеждает тот, кто первым соберёт линию из трёх знаков.";
  }
}

function setScreen(isMenu) {
  elements.hero.hidden = !isMenu;
  elements.menu.hidden = !isMenu;
  elements.game.hidden = isMenu;
}

function playerLabel(mark) {
  if (state.opponent === "bot") return mark === state.humanMark ? "Ты" : "Бот";
  if (state.opponent === "online") return mark === state.myMark ? "Ты" : "Соперник";
  return mark === "X" ? "Игрок 1" : "Игрок 2";
}

function canCurrentPlayerAct() {
  if (state.status !== "playing" || state.botThinking) return false;
  if (state.opponent === "bot") return state.turn === state.humanMark;
  if (state.opponent === "online") return state.turn === state.myMark;
  return true;
}

function updateTurnText() {
  elements.turnSymbol.textContent = state.turn || "…";
  elements.turnSymbol.classList.toggle("is-x", state.turn === "X");
  elements.turnSymbol.classList.toggle("is-o", state.turn === "O");

  if (state.status === "waiting") {
    elements.turnSymbol.textContent = "…";
    elements.turnSymbol.classList.remove("is-x", "is-o");
    elements.turnText.textContent = "Ожидаем второго игрока по коду комнаты";
  } else if (state.status === "round-over") {
    elements.turnText.textContent = state.roundWinner === "draw"
      ? "В этом раунде ничья"
      : `${playerLabel(state.roundWinner)} выиграл раунд`;
  } else if (state.status === "match-over") {
    elements.turnText.textContent = `${playerLabel(state.matchWinner)} выиграл матч`;
  } else if (state.botThinking) {
    elements.turnSymbol.textContent = state.turn;
    elements.turnText.textContent = "Бот просчитывает ход…";
  } else if (state.activeSkill) {
    const skill = SKILLS_BY_ID.get(state.activeSkill);
    elements.turnText.textContent = skill?.prompt || "Выбери клетку на поле";
  } else if (state.status === "playing") {
    elements.turnText.textContent = `Ход: ${playerLabel(state.turn)} (${state.turn})`;
  } else {
    elements.turnText.textContent = "";
  }
}

function renderScores() {
  elements.scoreNameX.textContent = `${playerLabel("X")} · X`;
  elements.scoreNameO.textContent = `${playerLabel("O")} · O`;
  elements.scoreX.textContent = String(state.scores.X);
  elements.scoreO.textContent = String(state.scores.O);
  elements.scoreCardX.classList.toggle("is-active", state.status === "playing" && state.turn === "X");
  elements.scoreCardO.classList.toggle("is-active", state.status === "playing" && state.turn === "O");
  elements.playerNameX.textContent = playerLabel("X");
  elements.playerNameO.textContent = playerLabel("O");
}

function renderBoard() {
  elements.board.style.setProperty("--board-dimension", String(state.size));
  elements.board.setAttribute("aria-label", `Игровое поле ${state.size} на ${state.size}`);
  elements.board.replaceChildren();

  const canAct = canCurrentPlayerAct();
  const fragment = document.createDocumentFragment();
  state.board.forEach((cell, index) => {
    const button = document.createElement("button");
    button.className = "cell";
    button.type = "button";
    button.setAttribute("role", "gridcell");
    button.dataset.index = String(index);
    button.disabled = !canAct || Boolean(cell.mark);
    if (cell.mark) button.classList.add(`is-${cell.mark.toLowerCase()}`);
    if (cell.ghost) button.classList.add("is-ghost");
    if (cell.shielded) button.classList.add("is-shielded");

    const name = cell.mark === "X" ? "крестик" : cell.mark === "O" ? "нолик" : "пустая";
    button.setAttribute(
      "aria-label",
      `Клетка ${index + 1}, ${name}${cell.shielded ? ", защищена щитом" : ""}${cell.ghost ? ", призрак" : ""}`,
    );

    const mark = document.createElement("span");
    mark.className = "cell-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = cell.mark;
    button.append(mark);

    if (cell.shielded) {
      const shield = document.createElement("span");
      shield.className = "cell-shield";
      shield.setAttribute("aria-hidden", "true");
      shield.textContent = "◆";
      button.append(shield);
    }

    button.addEventListener("click", () => handleCellClick(index));
    fragment.append(button);
  });
  elements.board.append(fragment);
}

function renderAbilitiesFor(mark, container, card, rerollButton) {
  const abilityMode = state.variant === "abilities";
  card.hidden = !abilityMode;
  card.classList.toggle("is-turn", state.status === "playing" && state.turn === mark);
  container.replaceChildren();
  if (!abilityMode) return;

  const canAct = canCurrentPlayerAct() && state.turn === mark;
  const fragment = document.createDocumentFragment();
  state.skills[mark].forEach((skill, index) => {
    const button = document.createElement("button");
    const unavailableExpand = skill.id === "expand" && state.size >= 4;
    button.className = `ability-button${skill.used ? " is-used" : ""}${state.activeSkill === skill.id && state.turn === mark ? " is-selected" : ""}`;
    button.type = "button";
    button.disabled = !canAct || skill.used || unavailableExpand;
    button.title = `${skill.name}: ${skill.description}`;
    button.setAttribute("aria-label", `${skill.name}. ${skill.description}${skill.used ? " Уже использована." : ""}`);

    const icon = document.createElement("span");
    icon.className = "ability-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = skill.icon;
    const name = document.createElement("span");
    name.className = "ability-name";
    name.textContent = unavailableExpand ? "Поле готово" : skill.name;
    button.append(icon, name);
    button.addEventListener("click", () => chooseAbility(mark, skill.id));
    fragment.append(button);

    if (index >= 4) button.dataset.extra = "true";
  });
  container.append(fragment);

  rerollButton.disabled = !canAct || !state.rerolls[mark];
  rerollButton.setAttribute(
    "aria-label",
    state.rerolls[mark]
      ? `Сменить способности игрока ${mark} и пропустить ход`
      : "Набор способностей уже менялся в этом раунде",
  );
}

function renderRoundBanner() {
  const show = state.status === "round-over" || state.status === "match-over";
  elements.roundBanner.hidden = !show;
  if (!show) return;

  if (state.status === "match-over") {
    elements.roundKicker.textContent = "Матч окончен · до 3 побед";
    elements.roundTitle.textContent = `${playerLabel(state.matchWinner)} выиграл матч!`;
    elements.roundAction.textContent = "Новая серия →";
  } else {
    elements.roundKicker.textContent = `Раунд ${state.round} · счёт ${state.scores.X} : ${state.scores.O}`;
    elements.roundTitle.textContent = state.roundWinner === "draw"
      ? "Ничья — сыграем ещё?"
      : `${playerLabel(state.roundWinner)} выиграл раунд`;
    elements.roundAction.textContent = "Следующий раунд →";
  }
}

function render() {
  const isMenu = state.status === "menu";
  setScreen(isMenu);
  if (isMenu) return;

  elements.stage.classList.toggle("is-classic", state.variant !== "abilities");
  elements.matchLabel.textContent = `${state.variant === "classic" ? "Классика" : "Со способностями"} · до ${WIN_TARGET} побед`;
  elements.roomCodeWrap.hidden = state.opponent !== "online";
  elements.roomCode.textContent = state.roomCode;
  renderScores();
  updateTurnText();
  renderBoard();
  renderAbilitiesFor("X", elements.abilitiesX, elements.playerCardX, elements.rerollX);
  renderAbilitiesFor("O", elements.abilitiesO, elements.playerCardO, elements.rerollO);
  renderRoundBanner();
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => {
    elements.toast.classList.remove("is-visible");
  }, 2400);
}

function getAdjacentIndices(index, size) {
  const row = Math.floor(index / size);
  const column = index % size;
  const adjacent = [];
  for (let rowOffset = -1; rowOffset <= 1; rowOffset += 1) {
    for (let columnOffset = -1; columnOffset <= 1; columnOffset += 1) {
      if (rowOffset === 0 && columnOffset === 0) continue;
      const nextRow = row + rowOffset;
      const nextColumn = column + columnOffset;
      if (nextRow >= 0 && nextRow < size && nextColumn >= 0 && nextColumn < size) {
        adjacent.push(nextRow * size + nextColumn);
      }
    }
  }
  return adjacent;
}

function clearCell(index) {
  if (state.board[index]?.shielded) return false;
  state.board[index] = { mark: "", shielded: false, ghost: false };
  return true;
}

function expandBoard(board, oldSize) {
  if (oldSize >= 4) return { board, size: oldSize };
  const newSize = oldSize + 1;
  const expanded = createBoard(newSize);
  board.forEach((cell, index) => {
    const row = Math.floor(index / oldSize);
    const column = index % oldSize;
    expanded[row * newSize + column] = { ...cell };
  });
  return { board: expanded, size: newSize };
}

function getAbilityActions(mark) {
  const actions = [];
  const enemy = otherMark(mark);
  const skills = state.skills[mark].filter((skill) => !skill.used);

  for (const skill of skills) {
    if (skill.id === "expand" && state.size >= 4) continue;
    if (skill.id === "virus") {
      state.board.forEach((cell, ownIndex) => {
        if (cell.mark !== mark) return;
        getAdjacentIndices(ownIndex, state.size).forEach((enemyIndex) => {
          const neighbor = state.board[enemyIndex];
          if (neighbor.mark === enemy && !neighbor.shielded) {
            actions.push({ id: skill.id, targetIndex: ownIndex, enemyIndex });
          }
        });
      });
    } else if (skill.id === "shield") {
      state.board.forEach((cell, targetIndex) => {
        if (cell.mark === mark && !cell.shielded) actions.push({ id: skill.id, targetIndex });
      });
    } else if (skill.id === "cannon") {
      for (let row = 0; row < state.size; row += 1) {
        actions.push({ id: skill.id, targetIndex: row * state.size });
      }
    } else if (skill.id === "swap" || skill.id === "hypno") {
      state.board.forEach((cell, targetIndex) => {
        if (cell.mark === enemy && !cell.shielded) actions.push({ id: skill.id, targetIndex });
      });
    } else if (skill.id === "ghost") {
      getEmptyCells(marksFromBoard()).forEach((targetIndex) => actions.push({ id: skill.id, targetIndex }));
    } else {
      actions.push({ id: skill.id });
    }
  }
  return actions;
}

function simulateAbility(action, mark) {
  const board = cloneBoard(state.board);
  let size = state.size;
  const enemy = otherMark(mark);

  if (action.id === "virus") {
    const target = board[action.enemyIndex];
    if (target && target.mark === enemy && !target.shielded) target.mark = mark;
  } else if (action.id === "shield") {
    const target = board[action.targetIndex];
    if (target?.mark === mark) target.shielded = true;
  } else if (action.id === "cannon") {
    const row = Math.floor(action.targetIndex / size);
    for (let column = 0; column < size; column += 1) {
      const index = row * size + column;
      if (!board[index].shielded) board[index] = { mark: "", shielded: false, ghost: false };
    }
  } else if (action.id === "expand") {
    const expanded = expandBoard(board, size);
    return { board: expanded.board, size: expanded.size };
  } else if (action.id === "swap" || action.id === "hypno") {
    const target = board[action.targetIndex];
    if (target?.mark === enemy && !target.shielded) target.mark = mark;
  } else if (action.id === "ghost") {
    const target = board[action.targetIndex];
    if (target && !target.mark) board[action.targetIndex] = { mark, shielded: false, ghost: true };
  } else if (action.id === "saw") {
    const corners = new Set([0, size - 1, size * (size - 1), size * size - 1]);
    for (const index of corners) {
      if (!board[index].shielded) board[index] = { mark: "", shielded: false, ghost: false };
    }
  } else if (action.id === "portal") {
    board.forEach((cell) => {
      if (cell.shielded) return;
      if (cell.mark === "X") cell.mark = "O";
      else if (cell.mark === "O") cell.mark = "X";
    });
  }
  return { board, size };
}

function winningMoves(board, size, mark) {
  const moves = [];
  for (const index of getEmptyCells(marksFromBoard(board))) {
    const test = marksFromBoard(board);
    test[index] = mark;
    if (getWinner(test, size) === mark) moves.push(index);
  }
  return moves;
}

function findWinningAbility(mark, actions) {
  for (const action of actions) {
    if (action.id === "stun" || action.id === "shield" || action.id === "expand") continue;
    const simulated = simulateAbility(action, mark);
    if (getWinner(marksFromBoard(simulated.board), simulated.size) === mark) return action;
  }
  return null;
}

function findAbilityBlock(mark, actions, normalMove) {
  if (normalMove === null) return null;
  const enemy = otherMark(mark);
  const afterNormal = marksFromBoard();
  afterNormal[normalMove] = mark;
  const normalBoard = cloneBoard(state.board);
  normalBoard[normalMove] = { mark, shielded: false, ghost: false };
  const normalOutcome = getWinner(afterNormal, state.size);
  if (normalOutcome === mark) return null;
  const baselineThreats = winningMoves(normalBoard, state.size, enemy).length;
  if (baselineThreats === 0) return null;

  let bestAction = null;
  let bestRemainingThreats = baselineThreats;
  for (const action of actions) {
    if (["stun", "shield", "expand", "ghost"].includes(action.id)) continue;
    const simulated = simulateAbility(action, mark);
    const outcome = getWinner(marksFromBoard(simulated.board), simulated.size);
    if (outcome === enemy) continue;
    const remaining = winningMoves(simulated.board, simulated.size, enemy).length;
    if (remaining < bestRemainingThreats) {
      bestRemainingThreats = remaining;
      bestAction = action;
    }
  }
  return bestRemainingThreats < baselineThreats ? bestAction : null;
}

function findSkill(mark, id) {
  return state.skills[mark].find((skill) => skill.id === id && !skill.used);
}

function applyAbilityAction(action, mark) {
  const skill = findSkill(mark, action.id);
  if (!skill) return false;

  const enemy = otherMark(mark);
  const target = action.targetIndex === undefined ? null : state.board[action.targetIndex];
  if (action.id === "virus") {
    const enemies = action.enemyIndex === undefined
      ? getAdjacentIndices(action.targetIndex, state.size).filter((index) => {
          const cell = state.board[index];
          return cell.mark === enemy && !cell.shielded;
        })
      : [action.enemyIndex];
    const validEnemies = enemies.filter((index) => state.board[index]?.mark === enemy && !state.board[index].shielded);
    if (!target || target.mark !== mark || validEnemies.length === 0) return false;
    const chosen = validEnemies[Math.floor(Math.random() * validEnemies.length)];
    state.board[chosen].mark = mark;
  } else if (action.id === "shield") {
    if (!target || target.mark !== mark || target.shielded) return false;
    target.shielded = true;
  } else if (action.id === "cannon") {
    if (action.targetIndex === undefined) return false;
    const row = Math.floor(action.targetIndex / state.size);
    for (let column = 0; column < state.size; column += 1) clearCell(row * state.size + column);
  } else if (action.id === "expand") {
    if (state.size >= 4) return false;
    const expanded = expandBoard(state.board, state.size);
    state.board = expanded.board;
    state.size = expanded.size;
  } else if (action.id === "swap" || action.id === "hypno") {
    if (!target || target.mark !== enemy || target.shielded) return false;
    target.mark = mark;
  } else if (action.id === "ghost") {
    if (!target || target.mark) return false;
    state.board[action.targetIndex] = { mark, shielded: false, ghost: true };
  } else if (action.id === "stun") {
    state.stunned = enemy;
  } else if (action.id === "saw") {
    const corners = new Set([0, state.size - 1, state.size * (state.size - 1), state.size * state.size - 1]);
    for (const index of corners) clearCell(index);
  } else if (action.id === "portal") {
    state.board.forEach((cell) => {
      if (cell.shielded) return;
      if (cell.mark === "X") cell.mark = "O";
      else if (cell.mark === "O") cell.mark = "X";
    });
  } else {
    return false;
  }

  skill.used = true;
  state.activeSkill = null;
  return true;
}

function chooseAbility(mark, skillId) {
  if (!canCurrentPlayerAct() || mark !== state.turn) return;
  const skill = findSkill(mark, skillId);
  if (!skill) return;
  if (skill.id === "expand" && state.size >= 4) {
    showToast("Поле уже расширено.");
    return;
  }

  const immediateSkills = new Set(["expand", "stun", "saw", "portal"]);
  if (immediateSkills.has(skill.id)) {
    if (applyAbilityAction({ id: skill.id }, mark)) {
      showToast(skill.prompt);
      finishAction();
    }
    return;
  }

  state.activeSkill = state.activeSkill === skill.id ? null : skill.id;
  if (state.activeSkill) showToast(skill.prompt);
  render();
}

function handleCellClick(index) {
  if (!canCurrentPlayerAct()) return;

  const cell = state.board[index];
  if (state.activeSkill) {
    const skill = findSkill(state.turn, state.activeSkill);
    if (!skill) {
      state.activeSkill = null;
      render();
      return;
    }
    const success = applyAbilityAction({ id: skill.id, targetIndex: index }, state.turn);
    if (!success) {
      const messages = {
        virus: "Выбери свой знак рядом со знаком соперника.",
        shield: "Щит можно поставить только на свой знак.",
        swap: "Выбери незащищённый знак соперника.",
        hypno: "Выбери незащищённый знак соперника.",
        ghost: "Призрак появляется только в пустой клетке.",
      };
      showToast(messages[skill.id] || "Нельзя применить способность к этой клетке.");
      return;
    }
    finishAction();
    return;
  }

  if (cell.mark) return;
  state.board[index] = { mark: state.turn, shielded: false, ghost: false };
  finishAction();
}

function chooseRandomSkillAction(mark) {
  const actions = getAbilityActions(mark);
  if (actions.length === 0) return null;
  return actions[Math.floor(Math.random() * actions.length)];
}

function botAction() {
  const mark = state.botMark;
  const difficulty = state.difficulty;
  const marks = marksFromBoard();
  const normalMove = chooseMove(marks, mark, difficulty, state.size);
  if (normalMove === null) return;

  const immediateBoard = [...marks];
  immediateBoard[normalMove] = mark;
  if (getWinner(immediateBoard, state.size) === mark) {
    state.board[normalMove] = { mark, shielded: false, ghost: false };
    finishAction();
    return;
  }

  if (state.variant === "abilities") {
    const actions = getAbilityActions(mark);
    if (difficulty === "easy") {
      const randomAction = Math.random() < 0.18 ? chooseRandomSkillAction(mark) : null;
      if (randomAction && applyAbilityAction(randomAction, mark)) {
        finishAction();
        return;
      }
    } else {
      const winningAbility = findWinningAbility(mark, actions);
      if (winningAbility && applyAbilityAction(winningAbility, mark)) {
        finishAction();
        return;
      }

      if (difficulty === "hard" && findSkill(mark, "stun")) {
        applyAbilityAction({ id: "stun" }, mark);
        finishAction();
        return;
      }

      const blockingAbility = findAbilityBlock(mark, actions, normalMove);
      if (blockingAbility && applyAbilityAction(blockingAbility, mark)) {
        finishAction();
        return;
      }
    }
  }

  state.board[normalMove] = { mark, shielded: false, ghost: false };
  finishAction();
}

function scheduleBotTurn() {
  if (state.opponent !== "bot" || state.status !== "playing" || state.turn !== state.botMark || state.botThinking) return;
  state.botThinking = true;
  state.activeSkill = null;
  render();
  const delay = state.difficulty === "hard" ? 430 : 320;
  window.setTimeout(() => {
    if (state.status !== "playing" || state.turn !== state.botMark || state.opponent !== "bot") {
      state.botThinking = false;
      render();
      return;
    }
    state.botThinking = false;
    botAction();
  }, delay);
}

function finishAction() {
  const actingMark = state.turn;
  state.activeSkill = null;

  // A shield survives the owner's action and expires after the opponent's next action.
  state.board.forEach((cell) => {
    if (cell.shielded && cell.mark !== actingMark) cell.shielded = false;
  });

  const result = getWinner(marksFromBoard(), state.size);
  if (result) {
    finishRound(result);
    return;
  }

  const nextMark = otherMark(actingMark);
  if (state.stunned === nextMark) {
    state.stunned = null;
    state.turn = actingMark;
    showToast(`${playerLabel(nextMark)} пропускает ход.`);
  } else {
    state.turn = nextMark;
  }

  render();
  void saveOnlineState();
  scheduleBotTurn();
}

function finishRound(result) {
  state.roundWinner = result;
  state.activeSkill = null;
  state.botThinking = false;
  if (result !== "draw") state.scores[result] += 1;

  const winner = result === "draw" ? null : result;
  state.matchWinner = winner && state.scores[winner] >= WIN_TARGET ? winner : null;
  state.status = state.matchWinner ? "match-over" : "round-over";
  render();
  void saveOnlineState();
}

function handleRoundAction() {
  if (state.status === "round-over") {
    state.round += 1;
    startRound(otherMark(state.starter));
    render();
    void saveOnlineState();
    scheduleBotTurn();
    return;
  }

  if (state.status === "match-over") {
    state.scores = { X: 0, O: 0 };
    state.round = 1;
    state.starter = "X";
    state.matchWinner = null;
    if (state.opponent === "bot") {
      state.humanMark = Math.random() < 0.5 ? "X" : "O";
      state.botMark = otherMark(state.humanMark);
    }
    startRound("X");
    render();
    void saveOnlineState();
    scheduleBotTurn();
  }
}

function rerollSkills(mark) {
  if (!canCurrentPlayerAct() || mark !== state.turn || !state.rerolls[mark]) return;
  state.skills[mark] = drawSkills(state.size);
  state.rerolls[mark] = false;
  showToast(`${playerLabel(mark)} сменил набор и пропускает ход.`);
  finishAction();
}

function beginLocalMatch() {
  state.online = null;
  state.roomCode = "";
  state.players = [];
  state.scores = { X: 0, O: 0 };
  state.round = 1;
  state.starter = "X";
  if (state.opponent === "bot") {
    state.humanMark = Math.random() < 0.5 ? "X" : "O";
    state.botMark = otherMark(state.humanMark);
  }
  state.myMark = null;
  startRound("X");
  render();
  scheduleBotTurn();
}

async function loadFirebaseServices() {
  if (firebaseServicesPromise) return firebaseServicesPromise;
  firebaseServicesPromise = Promise.all([
    import("https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js"),
    import("https://www.gstatic.com/firebasejs/11.6.1/firebase-database.js"),
  ]).then(async ([appModule, authModule, databaseModule]) => {
    const appName = "TestyLemonadTicTacToe";
    const existingApp = appModule.getApps().find((app) => app.name === appName);
    const app = existingApp || appModule.initializeApp(FIREBASE_CONFIG, appName);
    const auth = authModule.getAuth(app);
    const credential = await authModule.signInAnonymously(auth);
    const database = databaseModule.getDatabase(app);
    return {
      uid: credential.user.uid,
      database,
      ref: databaseModule.ref,
      get: databaseModule.get,
      set: databaseModule.set,
      update: databaseModule.update,
      onValue: databaseModule.onValue,
    };
  }).catch((error) => {
    firebaseServicesPromise = null;
    throw error;
  });
  return firebaseServicesPromise;
}

function sanitizeRoomId(value) {
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
}

function normalizePlayers(players) {
  if (Array.isArray(players)) return players.filter((player) => typeof player === "string");
  if (players && typeof players === "object") {
    return Object.values(players).filter((player) => typeof player === "string");
  }
  return [];
}

function normalizeSkillList(list) {
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    const base = SKILLS_BY_ID.get(entry?.id);
    return base ? [{ ...base, used: Boolean(entry.used) }] : [];
  });
}

function normalizeBoard(board, size) {
  const source = Array.isArray(board) ? board : Object.values(board || {});
  if (source.length !== size * size) return createBoard(size);
  return source.map((cell) => ({
    mark: cell?.mark === "X" || cell?.mark === "O" ? cell.mark : "",
    shielded: Boolean(cell?.shielded),
    ghost: Boolean(cell?.ghost),
  }));
}

function serializeRoomState() {
  return {
    version: 2,
    players: state.players,
    variant: state.variant,
    size: state.size,
    board: state.board,
    turn: state.turn,
    scores: state.scores,
    round: state.round,
    starter: state.starter,
    skills: {
      X: state.skills.X.map(({ id, used }) => ({ id, used: Boolean(used) })),
      O: state.skills.O.map(({ id, used }) => ({ id, used: Boolean(used) })),
    },
    rerolls: state.rerolls,
    stunned: state.stunned || "",
    status: state.status,
    roundWinner: state.roundWinner || "",
    matchWinner: state.matchWinner || "",
    updatedAt: Date.now(),
  };
}

function syncOnlineState(data) {
  if (!data || data.version !== 2) return;
  state.players = normalizePlayers(data.players);
  state.variant = data.variant === "abilities" ? "abilities" : "classic";
  state.size = Number(data.size) === 4 ? 4 : 3;
  state.board = normalizeBoard(data.board, state.size);
  state.turn = data.turn === "O" ? "O" : "X";
  state.scores = {
    X: Number(data.scores?.X) || 0,
    O: Number(data.scores?.O) || 0,
  };
  state.round = Math.max(1, Number(data.round) || 1);
  state.starter = data.starter === "O" ? "O" : "X";
  state.skills = {
    X: normalizeSkillList(data.skills?.X),
    O: normalizeSkillList(data.skills?.O),
  };
  state.rerolls = {
    X: data.rerolls?.X !== false,
    O: data.rerolls?.O !== false,
  };
  state.stunned = data.stunned === "X" || data.stunned === "O" ? data.stunned : null;
  state.roundWinner = ["X", "O", "draw"].includes(data.roundWinner) ? data.roundWinner : null;
  state.matchWinner = data.matchWinner === "X" || data.matchWinner === "O" ? data.matchWinner : null;
  const allowedStatuses = new Set(["waiting", "playing", "round-over", "match-over"]);
  state.status = allowedStatuses.has(data.status) ? data.status : "waiting";
  if (state.players.length < 2 && state.status === "playing") state.status = "waiting";
  state.activeSkill = null;
  state.botThinking = false;
  render();
}

async function saveOnlineState() {
  if (!state.online || state.status === "menu") return;
  try {
    await state.online.services.update(state.online.roomRef, serializeRoomState());
  } catch (error) {
    console.error("Не удалось синхронизировать игру:", error);
    showToast("Не удалось отправить ход. Проверь подключение к интернету.");
  }
}

function createNewRoomState(variant, players) {
  state.variant = variant;
  state.players = players;
  state.scores = { X: 0, O: 0 };
  state.round = 1;
  state.starter = "X";
  state.myMark = "X";
  startRound("X");
  state.status = "waiting";
  return serializeRoomState();
}

async function startOnlineMatch() {
  const roomId = sanitizeRoomId(elements.roomInput.value);
  if (!roomId) {
    showToast("Введи код комнаты: латинские буквы, цифры, дефис или подчёркивание.");
    elements.roomInput.focus();
    return;
  }

  elements.startButton.disabled = true;
  elements.startButton.querySelector("span:first-child").textContent = "Подключаемся…";
  showToast("Подключаемся к игре по сети…");

  try {
    const services = await loadFirebaseServices();
    const roomRef = services.ref(services.database, `rooms/tic-tac-toe-v2/${roomId}`);
    const snapshot = await services.get(roomRef);
    let data;
    let myMark;

    if (!snapshot.exists()) {
      myMark = "X";
      state.opponent = "online";
      state.myMark = myMark;
      state.roomCode = roomId;
      state.online = { services, roomRef, uid: services.uid, unsubscribe: null };
      state.status = "waiting";
      state.players = [services.uid];
      data = createNewRoomState(state.variant, state.players);
      await services.set(roomRef, data);
    } else {
      data = snapshot.val();
      if (data?.version !== 2) {
        throw new Error("В этой комнате используется другая версия игры. Выбери другой код.");
      }
      const players = normalizePlayers(data.players);
      const existingIndex = players.indexOf(services.uid);
      if (existingIndex >= 0) {
        myMark = existingIndex === 0 ? "X" : "O";
      } else if (players.length < 2) {
        if (players.length === 0) {
          myMark = "X";
          data = createNewRoomState(state.variant, [services.uid]);
          state.online = { services, roomRef, uid: services.uid, unsubscribe: null };
          await services.set(roomRef, data);
        } else {
          myMark = players[0] ? "O" : "X";
          players.push(services.uid);
          data.players = players;
          data.status = "playing";
          data.updatedAt = Date.now();
          await services.update(roomRef, { players, status: "playing", updatedAt: Date.now() });
        }
      } else {
        throw new Error("В этой комнате уже играют два человека.");
      }
      state.opponent = "online";
      state.myMark = myMark;
      state.roomCode = roomId;
      state.online = { services, roomRef, uid: services.uid, unsubscribe: null };
    }

    state.myMark = myMark;
    state.opponent = "online";
    state.roomCode = roomId;
    setScreen(false);
    syncOnlineState(data);
    state.online.unsubscribe = services.onValue(
      roomRef,
      (roomSnapshot) => {
        const roomData = roomSnapshot.val();
        if (!roomData) {
          state.status = "waiting";
          state.players = [];
          render();
          showToast("Комната закрыта или больше недоступна.");
          return;
        }
        syncOnlineState(roomData);
      },
      (error) => {
        console.error("Ошибка подключения к комнате:", error);
        showToast("Потеряно соединение с комнатой.");
      },
    );
  } catch (error) {
    console.error("Не удалось открыть онлайн-комнату:", error);
    showToast(error instanceof Error ? error.message : "Не удалось подключиться к онлайн-игре.");
    state.online = null;
    state.status = "menu";
    setScreen(true);
  } finally {
    elements.startButton.disabled = false;
    updateMenu();
  }
}

async function startMatch() {
  if (state.opponent === "online") {
    await startOnlineMatch();
    return;
  }
  beginLocalMatch();
}

async function exitToMenu() {
  const online = state.online;
  if (online) {
    online.unsubscribe?.();
    try {
      const remainingPlayers = state.players.filter((player) => player !== online.uid);
      await online.services.update(online.roomRef, {
        players: remainingPlayers,
        status: "waiting",
        size: 3,
        board: createBoard(3),
        turn: "X",
        scores: { X: 0, O: 0 },
        round: 1,
        starter: "X",
        skills: { X: [], O: [] },
        rerolls: { X: true, O: true },
        stunned: "",
        roundWinner: "",
        matchWinner: "",
        updatedAt: Date.now(),
      });
    } catch (error) {
      console.warn("Не удалось корректно покинуть комнату:", error);
    }
  }
  state.online = null;
  state.status = "menu";
  state.roomCode = "";
  state.players = [];
  state.activeSkill = null;
  state.botThinking = false;
  elements.roomInput.value = "";
  updateMenu();
  render();
}

async function copyRoomCode() {
  if (!state.roomCode) return;
  try {
    await navigator.clipboard.writeText(state.roomCode);
    showToast("Код комнаты скопирован.");
  } catch {
    showToast(`Код комнаты: ${state.roomCode}`);
  }
}

function handleKeydown(event) {
  if (event.defaultPrevented || event.repeat) return;
  if (event.target instanceof HTMLElement && event.target.matches("input, textarea, select")) return;
  if (event.key === "Escape" && state.activeSkill) {
    state.activeSkill = null;
    render();
    return;
  }
  if (!canCurrentPlayerAct()) return;

  const number = Number(event.key);
  if (!Number.isInteger(number)) return;
  if (event.ctrlKey && number >= 1 && number <= 5) {
    const skill = state.skills[state.turn][number - 1];
    if (skill) {
      event.preventDefault();
      chooseAbility(state.turn, skill.id);
    }
    return;
  }
  if (number >= 1 && number <= 9) {
    event.preventDefault();
    handleCellClick(number - 1);
  }
}

document.querySelectorAll("[data-opponent]").forEach((button) => {
  button.addEventListener("click", () => {
    state.opponent = button.dataset.opponent;
    updateMenu();
  });
});

document.querySelectorAll("[data-variant]").forEach((button) => {
  button.addEventListener("click", () => {
    state.variant = button.dataset.variant;
    updateMenu();
  });
});

document.querySelectorAll("[data-difficulty]").forEach((button) => {
  button.addEventListener("click", () => {
    state.difficulty = button.dataset.difficulty;
    updateMenu();
  });
});

elements.startButton.addEventListener("click", () => void startMatch());
elements.menuButton.addEventListener("click", () => void exitToMenu());
elements.copyRoom.addEventListener("click", () => void copyRoomCode());
elements.roundAction.addEventListener("click", handleRoundAction);
elements.rerollX.addEventListener("click", () => rerollSkills("X"));
elements.rerollO.addEventListener("click", () => rerollSkills("O"));
elements.roomInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    void startMatch();
  }
});
window.addEventListener("keydown", handleKeydown);

updateMenu();
render();
