const socket = io();

const elements = {
  lobby: document.querySelector("#lobby"),
  lobbyEyebrow: document.querySelector("#lobbyEyebrow"),
  lobbyTitle: document.querySelector("#lobbyTitle"),
  lobbyDescription: document.querySelector("#lobbyDescription"),
  createActions: document.querySelector("#createActions"),
  joinActions: document.querySelector("#joinActions"),
  playerName: document.querySelector("#playerName"),
  roomCode: document.querySelector("#roomCode"),
  lobbyFeedback: document.querySelector("#lobbyFeedback"),
  game: document.querySelector("#game"),
  gameMode: document.querySelector("#gameMode"),
  gameTitle: document.querySelector("#gameTitle"),
  gameStatus: document.querySelector("#gameStatus"),
  turnMessage: document.querySelector("#turnMessage"),
  opponentBar: document.querySelector("#opponentBar"),
  youBar: document.querySelector("#youBar"),
  chessboard: document.querySelector("#chessboard"),
  lastMove: document.querySelector("#lastMove"),
  sharePanel: document.querySelector("#sharePanel"),
  inviteUrl: document.querySelector("#inviteUrl"),
  copyInvite: document.querySelector("#copyInvite"),
  shareHint: document.querySelector("#shareHint"),
  promotionDialog: document.querySelector("#promotionDialog"),
};

const files = "abcdefgh";
const pieceSymbols = {
  K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙",
  k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟",
};

let roomCode = "";
let myColor = "white";
let mode = "remote";
let state = null;
let selectedSquare = null;
let pendingPromotion = null;

const queryRoom = new URLSearchParams(window.location.search).get("room");
if (queryRoom) {
  elements.roomCode.value = queryRoom;
  elements.lobbyEyebrow.textContent = "YOU'VE BEEN INVITED";
  elements.lobbyTitle.textContent = "Your next move awaits.";
  elements.lobbyDescription.textContent = "Enter your name and join your friend for a game.";
}

function playerName() {
  return elements.playerName.value.trim() || "Player";
}

function showLobbyError(message) {
  elements.lobbyFeedback.textContent = message;
}

function startGame(event) {
  roomCode = event.room;
  myColor = event.color;
  mode = event.mode;
  selectedSquare = null;
  elements.lobby.classList.add("hidden");
  elements.game.classList.remove("hidden");
  elements.gameMode.textContent = mode === "local" ? "LOCAL GAME" : "INVITE GAME";
  elements.sharePanel.classList.toggle("hidden", mode !== "remote");
  if (mode === "remote") {
    const url = new URL(window.location.href);
    url.searchParams.set("room", roomCode);
    window.history.replaceState({}, "", url);
    elements.inviteUrl.value = url.toString();
    elements.gameTitle.textContent = "A game with a friend.";
  } else {
    window.history.replaceState({}, "", window.location.pathname);
    elements.gameTitle.textContent = "Pass the board.";
  }
}

function fenPieces(fen) {
  const placement = fen.split(" ")[0].split("/");
  const pieces = new Map();
  for (let rankIndex = 0; rankIndex < 8; rankIndex += 1) {
    let fileIndex = 0;
    for (const token of placement[rankIndex]) {
      if (/\d/.test(token)) {
        fileIndex += Number(token);
      } else {
        pieces.set(`${files[fileIndex]}${8 - rankIndex}`, token);
        fileIndex += 1;
      }
    }
  }
  return pieces;
}

function renderPlayers() {
  const white = state.players.find((player) => player.color === "white");
  const black = state.players.find((player) => player.color === "black");
  const you = myColor === "white" ? white : black;
  const opponent = myColor === "white" ? black : white;
  const inLocalGame = mode === "local";
  const opponentText = inLocalGame
    ? `${opponent.name} · Black`
    : `${opponent.name}${opponent.connected ? " · Black" : " · waiting"}`;
  const youText = `${you.name} · ${inLocalGame ? "White" : myColor === "white" ? "White" : "Black"}`;
  elements.opponentBar.innerHTML = "";
  elements.youBar.innerHTML = "";
  elements.opponentBar.append(makePlayerDot(opponent.color), document.createTextNode(opponentText));
  elements.youBar.append(makePlayerDot(you.color), document.createTextNode(youText));
  if (mode === "remote") {
    const turnLabel = state.turn === myColor ? "Your turn" : "Opponent's turn";
    elements.turnMessage.textContent = state.game_over
      ? ""
      : state.players.every((player) => player.connected)
        ? turnLabel
        : "Share the invite link to bring your opponent in.";
  } else {
    elements.turnMessage.textContent = state.game_over ? "" : `${state.turn === "white" ? "White" : "Black"} to move.`;
  }
}

function makePlayerDot(color) {
  const dot = document.createElement("span");
  dot.className = `player-dot ${color}`;
  dot.setAttribute("aria-hidden", "true");
  return dot;
}

function renderBoard() {
  const pieces = fenPieces(state.fen);
  const flipBoard = mode === "remote" && myColor === "black";
  const ranks = flipBoard ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const boardFiles = flipBoard ? [...files].reverse() : [...files];
  const legalMoves = state.legal_moves;
  const lastMove = state.last_move ? state.last_move.uci : "";
  const fragment = document.createDocumentFragment();

  for (const rank of ranks) {
    for (const file of boardFiles) {
      const squareName = `${file}${rank}`;
      const piece = pieces.get(squareName);
      const square = document.createElement("button");
      const isLight = (files.indexOf(file) + rank) % 2 === 0;
      square.type = "button";
      square.className = `square ${isLight ? "light" : "dark"}`;
      square.dataset.square = squareName;
      square.setAttribute("role", "gridcell");
      square.setAttribute(
        "aria-label",
        `${squareName}${piece ? ` ${pieceSymbols[piece]}` : ""}${selectedSquare === squareName ? " selected" : ""}`,
      );
      if (selectedSquare === squareName) square.classList.add("selected");
      if (lastMove && (lastMove.slice(0, 2) === squareName || lastMove.slice(2, 4) === squareName)) {
        square.classList.add("last-move");
      }

      if ((flipBoard && rank === 1) || (!flipBoard && rank === 8)) {
        square.append(makeCoordinate(file));
      } else if ((flipBoard && file === "h") || (!flipBoard && file === "a")) {
        square.append(makeCoordinate(String(rank)));
      }

      if (piece) {
        const pieceElement = document.createElement("span");
        pieceElement.className = `piece piece-${piece === piece.toUpperCase() ? "white" : "black"}`;
        pieceElement.textContent = pieceSymbols[piece];
        pieceElement.setAttribute("aria-hidden", "true");
        square.append(pieceElement);
      }

      const destinations = selectedSquare
        ? legalMoves.filter((move) => move.slice(0, 2) === selectedSquare && move.slice(2, 4) === squareName)
        : [];
      if (destinations.length && piece && piece.toUpperCase() !== piece) {
        square.classList.add("legal-capture");
      } else if (destinations.length) {
        const dot = document.createElement("span");
        dot.className = "legal-dot";
        dot.setAttribute("aria-hidden", "true");
        square.append(dot);
      }
      square.addEventListener("click", () => selectSquare(squareName));
      fragment.append(square);
    }
  }
  elements.chessboard.replaceChildren(fragment);
}

function makeCoordinate(value) {
  const label = document.createElement("span");
  label.className = "coordinate";
  label.textContent = value;
  label.setAttribute("aria-hidden", "true");
  return label;
}

function renderState(nextState) {
  state = nextState;
  renderPlayers();
  renderBoard();
  elements.gameStatus.textContent = state.is_check && !state.game_over
    ? `${state.status} · Check`
    : state.status;
  elements.lastMove.textContent = state.last_move
    ? `${state.last_move.san} (${state.last_move.uci.slice(0, 2)}–${state.last_move.uci.slice(2, 4)})`
    : "The first move is yours.";
}

function selectSquare(squareName) {
  if (!state || state.game_over) return;
  if (mode === "remote" && state.turn !== myColor) return;

  const pieces = fenPieces(state.fen);
  const selectedPiece = selectedSquare && pieces.get(selectedSquare);
  const clickedPiece = pieces.get(squareName);
  if (selectedSquare) {
    const matchingMoves = state.legal_moves.filter(
      (move) => move.slice(0, 2) === selectedSquare && move.slice(2, 4) === squareName,
    );
    if (matchingMoves.length) {
      if (matchingMoves.some((move) => move.length === 5)) {
        pendingPromotion = { from: selectedSquare, to: squareName };
        elements.promotionDialog.showModal();
      } else {
        sendMove(matchingMoves[0]);
      }
      return;
    }
  }

  if (clickedPiece && (clickedPiece === clickedPiece.toUpperCase()) === (state.turn === "white")) {
    selectedSquare = squareName;
  } else if (!selectedPiece || selectedSquare !== squareName) {
    selectedSquare = null;
  }
  renderBoard();
}

function sendMove(move) {
  socket.emit("make_move", { room: roomCode, move });
  selectedSquare = null;
}

document.querySelector("#createRemote").addEventListener("click", () => {
  showLobbyError("");
  socket.emit("create_game", { mode: "remote", name: playerName() });
});

document.querySelector("#startLocal").addEventListener("click", () => {
  showLobbyError("");
  socket.emit("create_game", { mode: "local", name: playerName() });
});

document.querySelector("#joinRemote").addEventListener("click", () => {
  showLobbyError("");
  socket.emit("join_game", { room: elements.roomCode.value, name: playerName() });
});

elements.roomCode.addEventListener("keydown", (event) => {
  if (event.key === "Enter") document.querySelector("#joinRemote").click();
});

elements.copyInvite.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(elements.inviteUrl.value);
    elements.shareHint.textContent = "Invite link copied.";
  } catch {
    elements.inviteUrl.select();
    elements.shareHint.textContent = "Select and copy the invite link.";
  }
});

elements.promotionDialog.querySelectorAll("[data-promotion]").forEach((button) => {
  button.addEventListener("click", () => {
    if (pendingPromotion) {
      sendMove(`${pendingPromotion.from}${pendingPromotion.to}${button.dataset.promotion}`);
    }
    pendingPromotion = null;
    elements.promotionDialog.close();
  });
});

socket.on("connect", () => {
  showLobbyError("");
});
socket.on("connect_error", () => {
  showLobbyError("Could not connect to the game server. Refresh the page to try again.");
});
socket.on("joined", startGame);
socket.on("game_state", renderState);
socket.on("game_error", (message) => showLobbyError(message.message));
