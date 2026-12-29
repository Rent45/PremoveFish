// Fish vs fish. Each fish prepares its premove during the other fish’s turn.

import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { Chessground } from "https://cdn.jsdelivr.net/npm/@lichess-org/chessground@10.5.0/dist/chessground.min.js";
import { fillHeaders, exportPgn } from "../Premovefish/pgn.js";
import { createEngine } from "../Premovefish/engine.js";
import { premoveRound, pickPremove, STOPPED } from "../Premovefish/fish.js";

const $ = (id) => document.getElementById(id);
const ground = Chessground($("board"), { viewOnly: true, animation: { enabled: false } });
// Separate engines, so neither fish can reuse the other's calculations
const fish = ["A", "B"].map((name) => ({
  name,
  points: 0,
  engine: createEngine(new Worker("../Stockfish/stockfish-19-lite-single.js")),
}));
// Varied openings; each is played twice with colours swapped
const OPENINGS = [
  "e4 e5",
  "d4 d5",
  "e4 c5",
  "d4 Nf6",
  "c4 e5",
  "Nf3 d5",
  "e4 e6",
  "e4 c6",
];
let run = 0,
  games = 0,
  paused = false;

function readSettings(f) {
  const value = (key) => $(f.name + key).value;
  f.options = {
    replies: Number(value("replies")),
    equal: value("weighting") === "equal",
  };
  f.depth = Number(value("depth"));
  f.random = value("choice") === "random";
  f.fallback = value("fallback");
}

let pgn = ""; // the current or last game

async function playGame(id) {
  const start = new Date();
  const game = new Chess();
  for (const move of OPENINGS[Math.floor(games / 2) % OPENINGS.length].split(" "))
    game.move(move);
  // Swap colours every game
  const white = fish[games % 2],
    black = fish[1 - (games % 2)];
  const used = () => id !== run;
  // plans: fish -> the premove options it prepared on the previous turn
  const plans = new Map();
  $("players").textContent = "White: Fish " + white.name + ", Black: Fish " + black.name;
  ground.set({ fen: game.fen(), orientation: "white", lastMove: undefined });
  $("log").textContent = "";

  const record = () => {
    fillHeaders(game, {
      event: "PremoveFish arena",
      white: "Fish " + white.name,
      black: "Fish " + black.name,
      round: games + 1,
      start,
      adjudicated: !game.isGameOver() && game.history().length >= 300,
    });
    pgn = game.pgn();
    $("log").textContent = pgn;
    $("log").scrollTop = $("log").scrollHeight;
  };
  record();

  while (!game.isGameOver() && game.history().length < 300) {
    while (paused && !used()) await new Promise((r) => setTimeout(r, 200));
    if (used()) return;
    const mover = game.turn() === "w" ? white : black;
    const waiter = mover === white ? black : white;
    const position = game.fen();

    // The waiting fish commits to its premove before the move is made
    const next = await premoveRound(
      position,
      waiter.depth,
      waiter.options,
      waiter.engine,
      used,
    );

    // Use the premove if possible, otherwise search normally
    let picked = pickPremove(plans.get(mover), position, mover.random, mover.fallback);
    if (!picked) {
      const [line] = await mover.engine.analyse(position, mover.depth);
      picked = { move: line.move, kind: "normal move" };
    }
    await new Promise((r) => setTimeout(r, Number($("speed").value)));
    if (used()) return;
    const { move } = picked;
    const made = game.move({
      from: move.slice(0, 2),
      to: move.slice(2, 4),
      promotion: move[4],
    });
    plans.set(waiter, next.ranked);
    ground.set({ fen: game.fen(), lastMove: [made.from, made.to] });
    $("status").textContent =
      "Fish " + mover.name + " played " + made.san + " (" + picked.kind + ")";
    record();
  }

  if (game.isCheckmate()) (game.turn() === "w" ? black : white).points += 1;
  else fish.forEach((f) => (f.points += 0.5));
  games++;
  $("score").textContent =
    "Fish A " + fish[0].points + " : " + fish[1].points + " Fish B";
}

// A new `run` number makes any older match notice and quit
async function start() {
  const id = ++run;
  fish.forEach((f) => {
    f.engine.stop();
    f.points = 0;
    readSettings(f);
  });
  games = 0;
  paused = false;
  $("pause").textContent = "Pause";
  $("score").textContent = "Fish A 0 : 0 Fish B";
  try {
    while (id === run && games < Number($("count").value)) await playGame(id);
    if (id === run) $("status").textContent = "Match finished.";
  } catch (error) {
    if (error !== STOPPED) throw error;
  }
}

$("start").onclick = start;
$("export").onclick = () => pgn && exportPgn(pgn);
$("pause").onclick = () => {
  paused = !paused;
  $("pause").textContent = paused ? "Resume" : "Pause";
};
