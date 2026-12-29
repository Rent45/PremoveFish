// Fish vs fish. Each fish prepares its premove during the other fish’s turn.

import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { Chessground } from "https://cdn.jsdelivr.net/npm/@lichess-org/chessground@10.5.0/dist/chessground.min.js";
import { fillHeaders, exportPgn } from "../Premovefish/pgn.js";
import { createEngine } from "../Premovefish/engine.js";
import { setArrows } from "../visuals/arrows.js";
import { premoveRound, pickPremove, choose, explain, after, STOPPED } from "../Premovefish/fish.js";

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
  paused = false;
let games = []; // every game of the match, including the running one
let view = { game: 0, ply: null }; // ply null = follow the latest position

const side = (g, f) => (g.white === f ? "White" : "Black");

// The plies for which the chosen fish has a saved calculation
const reviewPlies = (g) =>
  Object.keys(g.turns).map(Number).filter((p) => g.turns[p].waiter === fish[$("viewFish").value]);

function drawGameList() {
  $("game").innerHTML = "";
  games.forEach((g, i) => {
    const text = "Game " + (i + 1) + ": " + g.white.name + " (White) vs " + g.black.name +
      " (Black), " + (g.chess.header().Result ?? "*").replace("*", "playing");
    $("game").add(new Option(text, i));
  });
  $("game").value = view.game;
}

function show() {
  const g = games[view.game];
  if (!g) return;
  const chosen = fish[$("viewFish").value];
  const turn = view.ply === null ? null : g.turns[view.ply];
  const history = g.chess.history({ verbose: true });
  const last = turn ? history[view.ply - 1] : history.at(-1);
  const fen = turn ? turn.fen : g.chess.fen();
  // While reviewing, the chosen fish sits at the bottom
  const bottom = turn ? chosen : g.white;
  const top = bottom === g.white ? g.black : g.white;
  const orientation = side(g, bottom).toLowerCase();
  ground.set({ fen, orientation, lastMove: last ? [last.from, last.to] : undefined });
  for (const [id, f] of [["topName", top], ["bottomName", bottom]]) {
    $(id).textContent = (g.white === f ? "♔ " : "♚ ") + "Fish " + f.name + " plays " +
      side(g, f) + " (" + (f === fish[0] ? "our baseline" : "original Premovefish") + ")";
    $(id).classList.toggle("toMove", (fen.split(" ")[1] === "w") === (g.white === f));
  }

  if (turn) {
    const opponent = chosen === fish[0] ? fish[1] : fish[0];
    const { tree, ranked, locked, outcome } = turn;
    setArrows({
      fen, tree, ranked, locked, outcome,
      opponent: "Fish " + opponent.name,
      white: orientation === "white",
      sign: fen.split(" ")[1] === "w" ? 1 : -1,
    });
    $("status").textContent = "Fish " + chosen.name + " at move " + (Math.floor(view.ply / 2) + 1) +
      ", before Fish " + opponent.name + " moved. Depth " + turn.depth + ". Gold arrow = premove.";
  } else {
    setArrows(null);
    $("status").textContent = g.message;
  }

  $("log").innerHTML = "";
  let row;
  history.forEach((m, ply) => {
    if (ply % 2 === 0 || !row) row = $("log").appendChild(document.createElement("li"));
    const cell = row.appendChild(document.createElement("span"));
    cell.textContent = m.san;
    // A move opens the calculation the chosen fish made while it was being chosen
    if (g.turns[ply]?.waiter === chosen) cell.className = "hasArrows";
    else if (g.turns[ply - 1]?.waiter === chosen) cell.className = "hasArrows";
    if (turn && ply === view.ply) cell.classList.add("reviewed");
    cell.onclick = () => {
      const p = [ply, ply - 1].find((i) => g.turns[i]?.waiter === chosen);
      if (p === undefined) return;
      view.ply = p;
      show();
    };
  });
  if (!turn) $("log").scrollTop = $("log").scrollHeight;
}

function step(direction) {
  const plies = reviewPlies(games[view.game] ?? { turns: {} });
  let i = plies.indexOf(view.ply);
  if (view.ply === null) i = plies.length;
  const next = plies[i + direction];
  if (next === undefined) return;
  view.ply = next;
  show();
}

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

async function playGame(id) {
  const number = games.length;
  const start = new Date();
  const chess = new Chess();
  for (const move of OPENINGS[Math.floor(number / 2) % OPENINGS.length].split(" "))
    chess.move(move);
  // Swap colours every game
  const g = { chess, white: fish[number % 2], black: fish[1 - (number % 2)], turns: {}, message: "Thinking…" };
  // Keep following the live game unless the user is reviewing
  const follow = view.ply === null && view.game === Math.max(0, number - 1);
  games.push(g);
  if (follow) view.game = number;
  const used = () => id !== run;
  const refresh = () => {
    if (view.game === number && view.ply === null) show();
  };
  // plans: fish -> the premove it prepared on the previous turn
  const plans = new Map();
  const record = () => {
    fillHeaders(chess, {
      event: "PremoveFish arena",
      white: "Fish " + g.white.name,
      black: "Fish " + g.black.name,
      round: number + 1,
      start,
      adjudicated: !chess.isGameOver() && chess.history().length >= 300,
    });
    drawGameList();
  };
  record();
  refresh();

  while (!chess.isGameOver() && chess.history().length < 300) {
    while (paused && !used()) await new Promise((r) => setTimeout(r, 200));
    if (used()) return;
    const mover = chess.turn() === "w" ? g.white : g.black;
    const waiter = mover === g.white ? g.black : g.white;
    const position = chess.fen();
    const ply = chess.history().length;

    // The waiting fish commits to its premove before the move is made
    const next = await premoveRound(position, waiter.depth, waiter.options, waiter.engine, used);
    const turn = {
      waiter, fen: position, tree: next.tree, ranked: next.ranked, depth: waiter.depth,
      locked: choose(next.ranked, waiter.random),
    };

    // Use the premove if possible, otherwise search normally
    const plan = plans.get(mover);
    let picked = plan && pickPremove(plan.ranked, position, mover.random, mover.fallback, plan.locked);
    if (plan) plan.outcome = explain(plan.ranked, position, plan.locked, mover.fallback);
    if (!picked) {
      const [line] = await mover.engine.analyse(position, mover.depth);
      picked = { move: line.move, kind: "normal move" };
    }
    await new Promise((r) => setTimeout(r, Number($("speed").value)));
    if (used()) return;
    const { move } = picked;
    const made = chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
    g.turns[ply] = turn;
    plans.set(waiter, turn);
    g.message = "Fish " + mover.name + " (" + side(g, mover) + ") played " + made.san + " (" + picked.kind + ").";
    record();
    refresh();
  }

  if (chess.isCheckmate()) (chess.turn() === "w" ? g.black : g.white).points += 1;
  else fish.forEach((f) => (f.points += 0.5));
  showScore();
}

function showScore() {
  $("score").textContent = "Score: Fish A " + fish[0].points + " : " + fish[1].points + " Fish B";
}

// A new `run` number makes any older match notice and quit
async function start() {
  const id = ++run;
  fish.forEach((f) => {
    f.engine.stop();
    f.points = 0;
    readSettings(f);
  });
  games = [];
  view = { game: 0, ply: null };
  paused = false;
  $("pause").textContent = "Pause";
  showScore();
  try {
    while (id === run && games.length < Number($("count").value)) await playGame(id);
    if (id === run && view.ply === null) $("status").textContent = "Match finished.";
  } catch (error) {
    if (error !== STOPPED) throw error;
  }
}

$("start").onclick = start;
$("export").onclick = () => games[view.game] && exportPgn(games[view.game].chess.pgn());
$("pause").onclick = () => {
  paused = !paused;
  $("pause").textContent = paused ? "Resume" : "Pause";
};
$("game").onchange = () => {
  view = { game: Number($("game").value), ply: null };
  show();
};
$("viewFish").onchange = () => {
  // Jump to the chosen fish's nearest turn
  if (view.ply !== null) {
    const plies = reviewPlies(games[view.game]);
    view.ply = plies.find((p) => p >= view.ply) ?? plies.at(-1) ?? null;
  }
  show();
};
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("live").onclick = () => {
  view.ply = null;
  show();
};
document.addEventListener("keydown", (event) => {
  if (event.target.tagName === "SELECT") return;
  if (event.key === "ArrowLeft") step(-1);
  if (event.key === "ArrowRight") step(1);
});