// The page where you play against the fish.

import { Chess, SQUARES } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { Chessground } from "https://cdn.jsdelivr.net/npm/@lichess-org/chessground@10.5.0/dist/chessground.min.js";

import { setArrows } from "./visuals/arrows.js";
import { fillHeaders, exportPgn } from "./Premovefish/pgn.js";
import { createEngine } from "./Premovefish/engine.js";
import { premoveRound, pickPremove, choose, explain, STOPPED } from "./Premovefish/fish.js";

const engine = createEngine(new Worker("Stockfish/stockfish-19-lite-single.js"));
const game = new Chess();
// Holds: position, depth reached, results and the moved/cancelled flags
let session = null; // the fish's thinking for the current turn
const statusEl = document.getElementById("status");
const ground = Chessground(document.getElementById("board"), {
  animation: { enabled: false },
  movable: { free: false, events: { after: onMove } },
});

// chess.js knows the rules; this tells the board which moves are allowed
function legalDests() {
  const dests = new Map();
  for (const square of SQUARES) {
    const moves = game.moves({ square, verbose: true });
    if (moves.length)
      dests.set(
        square,
        moves.map((m) => m.to),
      );
  }
  return dests;
}

// Read these as settings.replies, settings.mode and so on
const settings = {};
const inputs = document.querySelectorAll("#settings select, #settings input");

function readSettings() {
  for (const input of inputs) {
    settings[input.id] = input.type === "checkbox" ? input.checked : input.value;
  }
  document.getElementById("depthCap").disabled = settings.mode !== "think";
  document.getElementById("fixedDepth").disabled = settings.mode !== "fixed";
}

// Settings are remembered in the browser between visits
function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem("premovefish-settings")) ?? {};
  } catch {
    // nothing usable saved, so keep the defaults
  }
  for (const input of inputs) {
    if (!(input.id in saved)) continue;
    if (input.type === "checkbox") input.checked = saved[input.id];
    else input.value = saved[input.id];
  }
  readSettings();
}

document.getElementById("settings").onchange = (event) => {
  readSettings();
  // Mid-game, a new colour waits until the next game
  if (event.target.id === "color" && game.history().length === 0) newGame();
  else showExtras();
  try {
    localStorage.setItem("premovefish-settings", JSON.stringify(settings));
  } catch {
    // saving is optional
  }
};

let playerColor = "white";

function chooseColor() {
  playerColor =
    settings.color === "random"
      ? Math.random() < 0.5
        ? "white"
        : "black"
      : settings.color;
  ground.set({ orientation: playerColor });
}

function drawHistory() {
  const list = document.getElementById("history");
  const moves = game.history();
  list.innerHTML = "";
  for (let i = 0; i < moves.length; i += 2) {
    const row = document.createElement("li");
    for (const [j, move] of moves.slice(i, i + 2).entries()) {
      const cell = document.createElement("span");
      cell.textContent = move;
      const ply = i + j; // half-move number, counted from 0
      // Your move and the fish's answer to it both open the same turn
      cell.onclick = () => openReview(turns[ply] ? ply : ply - 1);
      if (reviewing !== null && (ply === reviewing || ply === reviewing + 1))
        cell.className = "reviewed";
      row.appendChild(cell);
    }
    list.appendChild(row);
  }
  if (reviewing === null) list.scrollTop = list.scrollHeight;
}

function update() {
  drawHistory();
  const color = game.turn() === "w" ? "white" : "black";
  const last = game.history({ verbose: true }).at(-1);
  ground.set({
    fen: game.fen(),
    turnColor: color,
    check: game.isCheck() ? color : false,
    lastMove: last ? [last.from, last.to] : undefined,
    movable: {
      color: playerColor,
      dests: color === playerColor ? legalDests() : new Map(),
    },
  });

  const side = game.turn() === "w" ? "White" : "Black";
  if (game.isCheckmate()) statusEl.textContent = "Checkmate. " + side + " loses.";
  else if (game.isDraw()) statusEl.textContent = "Draw.";
  else statusEl.textContent = side + " to move" + (game.isCheck() ? ", in check." : ".");
}

const fishInfo = document.getElementById("fishInfo");
// chess.js calls the colours "w"/"b", hence playerColor[0]
const fishTurn = () =>
  !game.isGameOver() && !game.history().length
    ? playerColor === "black"
    : !game.isGameOver() && game.turn() !== playerColor[0];

function showEval(best) {
  if (best) {
    const sign = playerColor === "white" ? 1 : -1;
    const { score, cp, mate } = best;
    const pawns = (cp * sign) / 100;
    document.getElementById("evalFill").style.width =
      100 * (sign === 1 ? score : 1 - score) + "%";
    document.getElementById("evalValue").textContent =
      mate !== undefined
        ? (mate * sign > 0 ? "+M" : "-M") + Math.abs(mate)
        : (pawns > 0 ? "+" : "") + pawns.toFixed(2);
  }
}

function showExtras() {
  document.getElementById("eval").hidden = !settings.evalBar;
  if (reviewing !== null) return showReview();
  showEval(session?.best);
  const visible = settings.considered && session?.tree && !session.moved;
  setArrows(
    visible
      ? {
          fen: session.fen,
          tree: session.tree,
          ranked: session.ranked,
          white: playerColor === "white",
          sign: playerColor === "white" ? 1 : -1,
        }
      : null,
  );
}

// Review mode: what the fish was thinking on earlier turns
let turns = {}; // half-move number of your move -> saved calculation
let reviewing = null; // the turn on screen, or null during live play

function saveTurn(current, locked, played, outcome) {
  if (!current.tree) return;
  turns[current.ply] = {
    fen: current.fen,
    tree: current.tree,
    ranked: current.ranked,
    outcome,
    best: current.best,
    depth: current.depth,
    yours: game.history()[current.ply],
    locked,
    played,
  };
}

function openReview(ply) {
  // Not while the fish is about to move
  if (!turns[ply] || (!game.isGameOver() && game.turn() !== playerColor[0])) return;
  reviewing = ply;
  drawHistory();
  showReview();
}

function showReview() {
  const turn = turns[reviewing];
  const sign = playerColor === "white" ? 1 : -1;
  ground.set({
    fen: turn.fen,
    lastMove: undefined,
    check: false,
    turnColor: playerColor,
    movable: { dests: new Map() },
  });
  document.getElementById("reviewBar").hidden = false;
  document.getElementById("eval").hidden = !settings.evalBar;
  showEval(turn.best);
  const { locked } = turn;
  const { fen, tree, ranked, outcome } = turn;
  setArrows({ fen, tree, ranked, outcome, white: sign === 1, sign, locked });

  // The premove may be illegal after your move, so it is written as two squares
  const premove = locked ? locked.slice(0, 2) + "→" + locked.slice(2, 4) : "none";
  statusEl.textContent = "Reviewing move " + (Math.floor(reviewing / 2) + 1) + ".";
  fishInfo.textContent =
    "Depth " + turn.depth + ". Premove: " + premove + ". You played " + turn.yours +
    "." + (turn.played ? " " + turn.played : "");
}

function closeReview() {
  if (reviewing === null) return;
  reviewing = null;
  document.getElementById("reviewBar").hidden = true;
  fishInfo.textContent = "";
  update();
  showExtras();
}

function stepReview(direction) {
  if (reviewing === null) return;
  const plies = Object.keys(turns).map(Number);
  const next = plies[plies.indexOf(reviewing) + direction];
  if (next !== undefined) openReview(next);
}

document.getElementById("prev").onclick = () => stepReview(-1);
document.getElementById("next").onclick = () => stepReview(1);
document.getElementById("live").onclick = closeReview;
document.addEventListener("keydown", (event) => {
  if (event.target.tagName === "SELECT") return;
  if (event.key === "ArrowLeft") stepReview(-1);
  if (event.key === "ArrowRight") stepReview(1);
});

// Runs while the human thinks
function startThinking() {
  const fixed = settings.mode === "fixed";
  const limit = Number(fixed ? settings.fixedDepth : settings.depthCap);
  // `needed` is the depth that must be finished even if you have already moved
  const needed = fixed ? limit : Math.min(limit, Math.max(1, Number(settings.minDepth)));
  const options = {
    replies: Number(settings.replies),
    equal: settings.weighting === "equal",
  };
  const current = { fen: game.fen(), depth: 0, needed, moved: false, cancelled: false };
  // Stop for a new game, or once you have moved and the fish is deep enough
  const shouldStop = () =>
    current.cancelled || (current.moved && current.depth >= current.needed);
  current.ply = game.history().length;
  session = current;

  // Iterative deepening: depth 1, 2, 3... keeping the last complete round.
  // This async function starts at once and runs while you think.
  current.done = (async () => {
    for (let depth = 1; depth <= limit && !shouldStop(); depth++) {
      const result = await premoveRound(current.fen, depth, options, engine, shouldStop);
      current.ranked = result.ranked;
      current.depth = depth;
      current.tree = result.tree;
      current.best = result.best;
      if (!current.moved && reviewing === null) {
        fishInfo.textContent = "Premove ready at depth " + depth + ".";
        showExtras();
      }
    }
  })().catch((error) => {
    if (error !== STOPPED) throw error;
  });
}

async function fishMove() {
  const current = session;
  const position = game.fen();
  let move, note;
  if (current) {
    current.moved = true;
    if (current.depth >= current.needed) engine.stop();
    await current.done;
    if (current.cancelled) return;
    const random = settings.choice === "random";
    const locked = choose(current.ranked ?? [], random);
    const picked = pickPremove(
      current.ranked,
      position,
      random,
      settings.fallback,
      locked,
    );
    if (picked) {
      move = picked.move;
      note = "Played a " + picked.kind + " (depth " + current.depth + ").";
    }
    const outcome = explain(current.ranked ?? [], position, locked, settings.fallback);
    saveTurn(current, locked, note ?? "The premove was impossible.", outcome);
  }
  if (!move) {
    const depth = settings.mode === "fixed" ? Number(settings.fixedDepth) : 12;
    move = (await engine.analyse(position, depth))[0].move;
    note = current
      ? "Premove was impossible, so this is a normal move."
      : "Normal first move.";
  }
  // Waiting takes time, so make sure this is still the same game
  if (game.fen() !== position) return; // a new game was started meanwhile
  game.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
  fishInfo.textContent = note;
  session = null;
  update();
  showExtras();
  if (!game.isGameOver()) startThinking();
}

// Resolves to "q", "r", "b", "n", or "" if closed with Esc
function askPromotion() {
  const dialog = document.getElementById("promotion");
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue), { once: true });
  });
}

// Your move. The premove was calculated without knowing it.
async function onMove(from, to) {
  let promotion;
  if (game.get(from).type === "p" && (to[1] === "8" || to[1] === "1")) {
    promotion = await askPromotion();
    if (!promotion) return update(); // cancelled, so put the pawn back
  }
  game.move({ from, to, promotion });
  update();
  setArrows(null);
  if (!game.isGameOver()) fishMove();
  else if (session) {
    session.cancelled = true;
    saveTurn(session); // your final move can be reviewed too
  }
}

let startTime, round = 0; // for the PGN headers

function newGame() {
  startTime = new Date();
  round++;
  if (session) {
    session.cancelled = true;
    engine.stop();
    session = null;
  }
  game.reset();
  turns = {};
  reviewing = null;
  document.getElementById("reviewBar").hidden = true;
  fishInfo.textContent = "";
  chooseColor();
  update();
  setArrows(null);
  if (fishTurn()) fishMove();
  else startThinking();
}

document.getElementById("reset").onclick = newGame;
document.getElementById("helpButton").onclick = () =>
  document.getElementById("help").showModal();
document.getElementById("export").onclick = () => {
  fillHeaders(game, {
    event: "PremoveFish casual game",
    white: playerColor === "white" ? "Human" : "PremoveFish",
    black: playerColor === "black" ? "Human" : "PremoveFish",
    round,
    start: startTime,
  });
  exportPgn(game.pgn());
};

loadSettings();
newGame();