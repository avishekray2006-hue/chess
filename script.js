const boardElement = document.getElementById("chessboard");
const rankLabels = document.getElementById("rankLabels");
const fileLabels = document.getElementById("fileLabels");
const statusElement = document.getElementById("gameStatus");
const whiteStatus = document.getElementById("whiteStatus");
const blackStatus = document.getElementById("blackStatus");
const promotionModal = document.getElementById("promotionModal");
const promotionOptions = document.getElementById("promotionOptions");
const homePanel = document.getElementById("homePanel");
const gamePanel = document.getElementById("gamePanel");
const gameResultModal = document.getElementById("gameResultModal");
const gameResultTitle = document.getElementById("gameResultTitle");
const gameResultMessage = document.getElementById("gameResultMessage");
const settingsModal = document.getElementById("settingsModal");
const menuModal = document.getElementById("menuModal");

const glyphs = {
  w: { king: "♔", queen: "♕", rook: "♖", bishop: "♗", knight: "♘", pawn: "♙" },
  b: { king: "♚", queen: "♛", rook: "♜", bishop: "♝", knight: "♞", pawn: "♟" }
};

const backRank = ["rook", "knight", "bishop", "queen", "king", "bishop", "knight", "rook"];
let board;
let turn = "w";
let selected = null;
let legalMoves = [];
let lastMove = null;
let captured = { w: [], b: [] };
let enPassant = null;
let castling = { w: { king: true, queen: true }, b: { king: true, queen: true } };
let pendingPromotion = null;
let gameOver = false;
let gameMode = "friend";
let computerMoveTimeout = null;
let settings = {
  theme: "classic",
  boardSize: 280,
  moveHints: true,
  moveSounds: true
};

try {
  settings = { ...settings, ...JSON.parse(localStorage.getItem("chessSettings") || "{}") };
} catch (_) {}

function makeInitialBoard() {
  const result = Array.from({ length: 8 }, () => Array(8).fill(null));
  for (let c = 0; c < 8; c++) {
    result[0][c] = { type: backRank[c], color: "b", moved: false };
    result[1][c] = { type: "pawn", color: "b", moved: false };
    result[6][c] = { type: "pawn", color: "w", moved: false };
    result[7][c] = { type: backRank[c], color: "w", moved: false };
  }
  return result;
}

function resetGame() {
  clearTimeout(computerMoveTimeout);
  computerMoveTimeout = null;
  board = makeInitialBoard();
  turn = "w";
  selected = null;
  legalMoves = [];
  lastMove = null;
  captured = { w: [], b: [] };
  enPassant = null;
  castling = { w: { king: true, queen: true }, b: { king: true, queen: true } };
  pendingPromotion = null;
  gameOver = false;
  document.getElementById("whiteName").textContent = gameMode === "computer" ? "You" : "Player 1";
  document.getElementById("blackName").textContent = gameMode === "computer" ? "Computer" : "Player 2";
  promotionModal.classList.remove("open");
  promotionModal.setAttribute("aria-hidden", "true");
  gameResultModal.classList.remove("open");
  gameResultModal.setAttribute("aria-hidden", "true");
  closeSettings();
  updateStatus();
  render();
}

function startGame(mode) {
  gameMode = mode;
  homePanel.classList.add("is-hidden");
  gamePanel.classList.remove("is-hidden");
  resetGame();
}

function returnHome() {
  clearTimeout(computerMoveTimeout);
  computerMoveTimeout = null;
  homePanel.classList.remove("is-hidden");
  gamePanel.classList.add("is-hidden");
  promotionModal.classList.remove("open");
  promotionModal.setAttribute("aria-hidden", "true");
  gameResultModal.classList.remove("open");
  gameResultModal.setAttribute("aria-hidden", "true");
  closeMenu();
  closeSettings();
}

function inside(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function cloneBoard(source) {
  return source.map(row => row.map(piece => piece ? { ...piece } : null));
}

function findKing(color, position = board) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (position[r][c]?.type === "king" && position[r][c].color === color) return { r, c };
    }
  }
  return null;
}

function isAttacked(r, c, byColor, position = board) {
  for (let br = 0; br < 8; br++) {
    for (let bc = 0; bc < 8; bc++) {
      const piece = position[br][bc];
      if (!piece || piece.color !== byColor) continue;
      if (piece.type === "pawn") {
        if (br + (byColor === "w" ? -1 : 1) === r &&
            (bc - 1 === c || bc + 1 === c)) return true;
      } else if (piece.type === "knight") {
        if (Math.abs(br - r) * Math.abs(bc - c) === 2) return true;
      } else if (piece.type === "king") {
        if (Math.max(Math.abs(br - r), Math.abs(bc - c)) === 1) return true;
      } else {
        const dr = Math.sign(r - br);
        const dc = Math.sign(c - bc);
        if (piece.type === "bishop" && Math.abs(r - br) === Math.abs(c - bc) ||
            piece.type === "rook" && (dr === 0 || dc === 0) ||
            piece.type === "queen" && (Math.abs(r - br) === Math.abs(c - bc) || dr === 0 || dc === 0)) {
          let rr = br + dr;
          let cc = bc + dc;
          let clear = true;
          while (rr !== r || cc !== c) {
            if (!inside(rr, cc) || position[rr][cc]) { clear = false; break; }
            rr += dr;
            cc += dc;
          }
          if (clear) return true;
        }
      }
    }
  }
  return false;
}

function isInCheck(color, position = board) {
  const king = findKing(color, position);
  return king ? isAttacked(king.r, king.c, color === "w" ? "b" : "w", position) : false;
}

function pseudoMoves(r, c, position = board, includeCastling = true) {
  const piece = position[r][c];
  if (!piece) return [];
  const moves = [];
  const add = (rr, cc, extra = {}) => {
    if (!inside(rr, cc)) return false;
    const target = position[rr][cc];
    if (!target) { moves.push({ r: rr, c: cc, ...extra }); return true; }
    if (target.color !== piece.color) moves.push({ r: rr, c: cc, capture: true, ...extra });
    return false;
  };

  if (piece.type === "pawn") {
    const dir = piece.color === "w" ? -1 : 1;
    const start = piece.color === "w" ? 6 : 1;
    if (inside(r + dir, c) && !position[r + dir][c]) {
      add(r + dir, c);
      if (r === start && !position[r + 2 * dir][c]) add(r + 2 * dir, c);
    }
    for (const dc of [-1, 1]) {
      const rr = r + dir;
      const cc = c + dc;
      if (!inside(rr, cc)) continue;
      if (position[rr][cc]?.color && position[rr][cc].color !== piece.color) {
        moves.push({ r: rr, c: cc, capture: true });
      } else if (enPassant && enPassant.r === rr && enPassant.c === cc) {
        moves.push({ r: rr, c: cc, capture: true, enPassant: true });
      }
    }
  } else if (piece.type === "knight") {
    for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) add(r + dr, c + dc);
  } else if (["bishop", "rook", "queen"].includes(piece.type)) {
    const dirs = piece.type === "bishop" ? [[-1,-1],[-1,1],[1,-1],[1,1]]
      : piece.type === "rook" ? [[-1,0],[1,0],[0,-1],[0,1]]
      : [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]];
    for (const [dr, dc] of dirs) {
      let rr = r + dr;
      let cc = c + dc;
      while (inside(rr, cc)) {
        if (!add(rr, cc)) break;
        rr += dr;
        cc += dc;
      }
    }
  } else if (piece.type === "king") {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr || dc) add(r + dr, c + dc);
      }
    }
    if (includeCastling && !piece.moved && !isInCheck(piece.color, position)) {
      const kingSide = c === 4 && position[r][7]?.type === "rook" && position[r][7].color === piece.color && !position[r][7].moved && !position[r][5] && !position[r][6];
      const queenSide = c === 4 && position[r][0]?.type === "rook" && position[r][0].color === piece.color && !position[r][0].moved && !position[r][1] && !position[r][2] && !position[r][3];
      if (kingSide && !isAttacked(r, 5, piece.color === "w" ? "b" : "w", position) && !isAttacked(r, 6, piece.color === "w" ? "b" : "w", position)) moves.push({ r, c: 6, castle: "king" });
      if (queenSide && !isAttacked(r, 3, piece.color === "w" ? "b" : "w", position) && !isAttacked(r, 2, piece.color === "w" ? "b" : "w", position)) moves.push({ r, c: 2, castle: "queen" });
    }
  }
  return moves;
}

function getLegalMoves(r, c) {
  const piece = board[r][c];
  if (!piece) return [];
  return pseudoMoves(r, c).filter(move => {
    const test = cloneBoard(board);
    test[move.r][move.c] = test[r][c];
    test[r][c] = null;
    if (move.enPassant) test[r][move.c] = null;
    if (move.castle) {
      if (move.castle === "king") {
        test[move.r][5] = test[move.r][7];
        test[move.r][7] = null;
      } else {
        test[move.r][3] = test[move.r][0];
        test[move.r][0] = null;
      }
    }
    return !isInCheck(piece.color, test);
  });
}

function hasAnyLegalMove(color) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c]?.color === color && getLegalMoves(r, c).length) return true;
    }
  }
  return false;
}

function render() {
  boardElement.innerHTML = "";
  const checkedKing = ["w", "b"].map(color => isInCheck(color) ? findKing(color) : null).find(Boolean);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const square = document.createElement("button");
      square.className = `square ${(r + c) % 2 ? "dark" : "light"}`;
      square.dataset.row = r;
      square.dataset.col = c;
      square.setAttribute("role", "gridcell");
      square.setAttribute("aria-label", `${String.fromCharCode(97 + c)}${8 - r}`);

      if (selected?.r === r && selected?.c === c) square.classList.add("selected");
      if (lastMove && ((lastMove.from.r === r && lastMove.from.c === c) || (lastMove.to.r === r && lastMove.to.c === c))) square.classList.add("last-move");
      if (checkedKing?.r === r && checkedKing?.c === c) square.classList.add("king-in-check");

      const move = legalMoves.find(m => m.r === r && m.c === c);
      if (move && settings.moveHints) square.classList.add(board[r][c] ? "capture" : "legal");

      const piece = board[r][c];
      if (piece) {
        const span = document.createElement("span");
        span.className = `piece ${piece.color === "w" ? "white" : "black"}`;
        span.textContent = glyphs[piece.color][piece.type];
        square.appendChild(span);
      }
      square.addEventListener("click", () => handleSquareClick(r, c));
      boardElement.appendChild(square);
    }
  }
  renderCaptured();
  rankLabels.innerHTML = Array.from({ length: 8 }, (_, i) => `<span>${8 - i}</span>`).join("");
  fileLabels.innerHTML = "abcdefgh".split("").map(letter => `<span>${letter}</span>`).join("");
}

function handleSquareClick(r, c) {
  if (gameOver || pendingPromotion || (gameMode === "computer" && turn === "b")) return;
  const piece = board[r][c];

  if (selected) {
    const move = legalMoves.find(m => m.r === r && m.c === c);
    if (move) {
      makeMove(selected.r, selected.c, move);
      return;
    }
  }

  if (piece?.color === turn) {
    selected = { r, c };
    legalMoves = getLegalMoves(r, c);
  } else {
    selected = null;
    legalMoves = [];
  }
  render();
}

function makeMove(fromR, fromC, move) {
  const piece = board[fromR][fromC];
  const capturedPiece = move.enPassant ? board[fromR][move.c] : board[move.r][move.c];

  if (capturedPiece) captured[turn].push(capturedPiece);

  board[move.r][move.c] = piece;
  board[fromR][fromC] = null;
  if (move.enPassant) board[fromR][move.c] = null;

  if (move.castle) {
    if (move.castle === "king") {
      board[move.r][5] = board[move.r][7];
      board[move.r][7] = null;
      board[move.r][5].moved = true;
    } else {
      board[move.r][3] = board[move.r][0];
      board[move.r][0] = null;
      board[move.r][3].moved = true;
    }
  }

  piece.moved = true;
  if (piece.type === "king") {
    castling[piece.color].king = false;
    castling[piece.color].queen = false;
  }
  if (piece.type === "rook") {
    if (fromC === 0) castling[piece.color].queen = false;
    if (fromC === 7) castling[piece.color].king = false;
  }

  enPassant = piece.type === "pawn" && Math.abs(move.r - fromR) === 2
    ? { r: (move.r + fromR) / 2, c: fromC }
    : null;

  lastMove = { from: { r: fromR, c: fromC }, to: { r: move.r, c: move.c } };
  selected = null;
  legalMoves = [];

  if (piece.type === "pawn" && (move.r === 0 || move.r === 7)) {
    if (gameMode === "computer" && piece.color === "b") {
      board[move.r][move.c] = { type: "queen", color: "b", moved: true };
      finishMove();
    } else {
      pendingPromotion = { r: move.r, c: move.c, color: piece.color };
      showPromotion(piece.color);
    }
  } else {
    finishMove();
  }
}

function showPromotion(color) {
  promotionOptions.innerHTML = "";
  for (const type of ["queen", "rook", "bishop", "knight"]) {
    const button = document.createElement("button");
    button.textContent = glyphs[color][type];
    button.setAttribute("aria-label", `Promote to ${type}`);
    button.addEventListener("click", () => {
      board[pendingPromotion.r][pendingPromotion.c] = { type, color, moved: true };
      pendingPromotion = null;
      promotionModal.classList.remove("open");
      finishMove();
    });
    promotionOptions.appendChild(button);
  }
  promotionModal.classList.add("open");
  promotionModal.setAttribute("aria-hidden", "false");
}

function finishMove() {
  turn = turn === "w" ? "b" : "w";
  playMoveSound();
  updateStatus();
  render();
  if (gameMode === "computer" && turn === "b" && !gameOver) {
    statusElement.textContent = "Computer is thinking…";
    blackStatus.textContent = "Thinking...";
    computerMoveTimeout = setTimeout(makeComputerMove, 450);
  }
}

function makeComputerMove() {
  computerMoveTimeout = null;
  if (gameMode !== "computer" || turn !== "b" || gameOver) return;

  const pieceValues = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
  const choices = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c]?.color !== "b") continue;
      for (const move of getLegalMoves(r, c)) {
        const target = move.enPassant ? board[r][move.c] : board[move.r][move.c];
        const promotion = board[r][c].type === "pawn" && move.r === 7;
        const score = (target ? pieceValues[target.type] * 2 : 0) +
          (promotion ? 8 : 0) + Math.random();
        choices.push({ fromR: r, fromC: c, move, score });
      }
    }
  }

  if (!choices.length) return;
  choices.sort((a, b) => b.score - a.score);
  const bestScore = choices[0].score - 1.5;
  const candidates = choices.filter(choice => choice.score >= bestScore);
  const choice = candidates[Math.floor(Math.random() * candidates.length)];
  makeMove(choice.fromR, choice.fromC, choice.move);
}

function updateStatus() {
  const inCheck = isInCheck(turn);
  const hasMoves = hasAnyLegalMove(turn);
  const player = turn === "w" ? "White" : "Black";

  if (!hasMoves) {
    gameOver = true;
    statusElement.textContent = inCheck ? `${player} is checkmate` : "Draw by stalemate";
    showGameResult(inCheck ? "Checkmate" : "Stalemate",
      inCheck ? `${player} has no legal move left.` : "No legal moves remain and the king is not in check.");
  } else {
    statusElement.textContent = inCheck ? `${player} is in check` : `${player} to move`;
    gameResultModal.classList.remove("open");
    gameResultModal.setAttribute("aria-hidden", "true");
  }

  whiteStatus.textContent = turn === "w" && !gameOver ? (inCheck ? "In check" : "Your turn") : "Waiting";
  blackStatus.textContent = turn === "b" && !gameOver ? (inCheck ? "In check" : "Your turn") : "Waiting";
  if (gameOver) {
    whiteStatus.textContent = "Game over";
    blackStatus.textContent = "Game over";
  }
}

function showGameResult(title, message) {
  gameResultTitle.textContent = title;
  gameResultMessage.textContent = message;
  gameResultModal.classList.add("open");
  gameResultModal.setAttribute("aria-hidden", "false");
}

function openSettings() {
  document.getElementById("boardSizeInput").value = settings.boardSize;
  document.getElementById("boardSizeValue").textContent = `${settings.boardSize} px`;
  document.getElementById("moveHintsInput").checked = settings.moveHints;
  document.getElementById("moveSoundsInput").checked = settings.moveSounds;
  document.querySelectorAll("[data-theme]").forEach(button => {
    button.classList.toggle("active", button.dataset.theme === settings.theme);
  });
  settingsModal.classList.add("open");
  settingsModal.setAttribute("aria-hidden", "false");
}

function closeSettings() {
  settingsModal.classList.remove("open");
  settingsModal.setAttribute("aria-hidden", "true");
}

function openMenu() {
  closeSettings();
  document.getElementById("menuModeName").textContent =
    gameMode === "computer" ? "Computer match" : "Friend match";
  document.getElementById("menuTurnName").textContent =
    gameOver ? "Game over" : (turn === "w" ? "White to move" : "Black to move");
  document.getElementById("rulesPanel").hidden = true;
  document.getElementById("rulesButton").setAttribute("aria-expanded", "false");
  menuModal.classList.add("open");
  menuModal.setAttribute("aria-hidden", "false");
}

function closeMenu() {
  menuModal.classList.remove("open");
  menuModal.setAttribute("aria-hidden", "true");
}

function applyTheme(theme) {
  settings.theme = theme;
  document.body.dataset.theme = theme;
  document.querySelectorAll("[data-theme]").forEach(button => {
    button.classList.toggle("active", button.dataset.theme === theme);
  });
}

function applyBoardSize() {
  const mobileLimit = window.innerWidth - 45;
  const size = window.innerWidth <= 620 ? Math.min(settings.boardSize, mobileLimit) : settings.boardSize;
  document.documentElement.style.setProperty("--board-size", `${Math.max(240, size)}px`);
}

function saveSettings() {
  localStorage.setItem("chessSettings", JSON.stringify(settings));
}

function playMoveSound() {
  if (!settings.moveSounds) return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 520;
    oscillator.type = "sine";
    gain.gain.setValueAtTime(0.035, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.07);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.07);
  } catch (_) {}
}

function renderCaptured() {
  const order = { queen: 0, rook: 1, bishop: 2, knight: 3, pawn: 4 };
  for (const color of ["w", "b"]) {
    const target = color === "w" ? document.getElementById("whiteCaptured") : document.getElementById("blackCaptured");
    target.textContent = captured[color]
      .sort((a, b) => order[a.type] - order[b.type])
      .map(piece => glyphs[piece.color][piece.type])
      .join(" ");
  }
}

document.getElementById("resetButton").addEventListener("click", resetGame);
document.getElementById("menuButton").addEventListener("click", openMenu);
document.getElementById("homeButton").addEventListener("click", returnHome);
document.getElementById("resultResetButton").addEventListener("click", resetGame);
document.getElementById("resultHomeButton").addEventListener("click", returnHome);
document.getElementById("settingsButton").addEventListener("click", openSettings);
document.getElementById("settingsCloseButton").addEventListener("click", closeSettings);
document.getElementById("settingsDoneButton").addEventListener("click", closeSettings);
document.getElementById("menuCloseButton").addEventListener("click", closeMenu);
document.getElementById("menuBackdrop").addEventListener("click", closeMenu);
document.getElementById("continueButton").addEventListener("click", closeMenu);
document.getElementById("drawerResetButton").addEventListener("click", () => {
  closeMenu();
  resetGame();
});
document.getElementById("drawerHomeButton").addEventListener("click", () => {
  closeMenu();
  returnHome();
});
document.getElementById("rulesButton").addEventListener("click", event => {
  const panel = document.getElementById("rulesPanel");
  panel.hidden = !panel.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!panel.hidden));
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeMenu();
    closeSettings();
  }
});
settingsModal.addEventListener("click", event => {
  if (event.target === settingsModal) closeSettings();
});
document.getElementById("themeOptions").addEventListener("click", event => {
  const choice = event.target.closest("[data-theme]");
  if (!choice) return;
  applyTheme(choice.dataset.theme);
  saveSettings();
});
document.getElementById("boardSizeInput").addEventListener("input", event => {
  settings.boardSize = Number(event.target.value);
  document.getElementById("boardSizeValue").textContent = `${settings.boardSize} px`;
  applyBoardSize();
  saveSettings();
});
document.getElementById("moveHintsInput").addEventListener("change", event => {
  settings.moveHints = event.target.checked;
  saveSettings();
  render();
});
document.getElementById("moveSoundsInput").addEventListener("change", event => {
  settings.moveSounds = event.target.checked;
  saveSettings();
});
document.querySelectorAll("[data-mode]").forEach(button => {
  button.addEventListener("click", () => startGame(button.dataset.mode));
});

applyTheme(settings.theme);
applyBoardSize();
window.addEventListener("resize", applyBoardSize);
resetGame();
