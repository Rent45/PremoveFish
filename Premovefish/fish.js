// The premove logic. It knows nothing about the page, so both pages share it.
// A "FEN" is a one-line text description of a position.

import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";

// Thrown to abandon a round that is no longer wanted
export const STOPPED = Symbol("stopped");

// Plays a move like "e2e4" or "e7e8q". Returns the new position, or null if illegal.
export function after(fen, uci) {
  const game = new Chess(fen);
  try {
    game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  return game;
}

// One full round at one depth. fen has the human to move.
export async function premoveRound(fen, depth, options, engine, shouldStop) {
  // A stopped search returns partial results, so check before and after
  async function analyse(position, d, count) {
    if (shouldStop()) throw STOPPED;
    const lines = await engine.analyse(position, d, count);
    if (shouldStop()) throw STOPPED;
    return lines;
  }

  // 1. What will the human probably play?
  const replies = await analyse(fen, depth, options.replies);
  // "Softmax": turns scores into likelihoods. A smaller divisor than 0.05
  // would concentrate even more weight on the best replies.
  const raw = replies.map((r) => (options.equal ? 1 : Math.exp(r.score / 0.05)));
  const total = raw.reduce((a, b) => a + b, 0);

  // 2. The fish's best answers to each of those
  // Each entry of `lines` is one branch: a reply and the answers to it
  const lines = [];
  const candidates = new Set();
  for (const [i, reply] of replies.entries()) {
    const game = after(fen, reply.move);
    const line = { ...reply, weight: raw[i] / total, fen: game.fen(), answers: [] };
    if (game.isGameOver()) line.over = game.isCheckmate() ? 0 : 0.5;
    else line.answers = await analyse(line.fen, depth, 5);
    line.answers.forEach((a) => candidates.add(a.move));
    lines.push(line);
  }

  // 3. Score every candidate against every reply
  // A candidate must be judged against ALL replies, because the fish commits
  // before knowing which one will be played
  const ranked = [];
  for (const move of candidates) {
    const values = [], how = []; // how each value was obtained, for Steps
    for (const line of lines) {
      // Reuse a known score if we have one (`??` means "otherwise")
      let value = line.over ?? line.answers.find((a) => a.move === move)?.score;
      let source = line.over !== undefined ? "game over" : "one of the top answers";
      if (value === undefined) {
        source = "extra search";
        const game = after(line.fen, move);
        if (!game) {
          value = line.answers[0].score; // illegal: a normal move gets played
          source = "impossible";
        } else if (game.isGameOver()) {
          value = game.isCheckmate() ? 1 : 0.5;
          source = "game over";
        }
        // The engine scores for the side to move (now the opponent), hence 1 - score
        else value = 1 - (await analyse(game.fen(), Math.max(1, depth - 1), 1))[0].score;
      }
      values.push(value);
      how.push(source);
    }
    // Weighted average, pulled a quarter of the way towards the worst case
    const mean = values.reduce((sum, v, i) => sum + v * lines[i].weight, 0);
    const worst = Math.min(...values);
    // A backup is only played where it is legal, so judge it on those replies alone
    const legal = lines
      .map((line, i) => ({ value: values[i], weight: line.weight, i }))
      .filter(({ i }) => lines[i].over === undefined && how[i] !== "impossible");
    const share = legal.reduce((sum, l) => sum + l.weight, 0);
    const legalMean = legal.reduce((sum, l) => sum + l.value * l.weight, 0) / (share || 1);
    const legalWorst = Math.min(...legal.map((l) => l.value));
    const backupValue = share ? legalMean - 0.25 * (legalMean - legalWorst) : 0;
    const value = mean - 0.25 * (mean - worst);
    ranked.push({ move, value, backupValue, legalMean, legalWorst, mean, worst, values, how });
  }
  ranked.sort((a, b) => b.value - a.value);
  return { ranked, tree: lines, best: replies[0] };
}

export function choose(ranked, random) {
  if (!random) return ranked[0]?.move;
  // Roulette wheel: each move gets a slice. The 4th power favours good moves.
  const weights = ranked.map((r) => r.value ** 4);
  let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
  return ranked.find((r, i) => (roll -= weights[i]) <= 0)?.move;
}

// The order in which backups are tried
const backupOrder = (ranked) => [...ranked].sort((a, b) => b.backupValue - a.backupValue);

// Turns a finished premove calculation into the move to play, or null
// `move` can be passed in if the caller has already chosen the premove
export function pickPremove(
  ranked,
  position,
  random,
  fallback,
  move = choose(ranked ?? [], random),
) {
  if (move && after(position, move)) return { move, kind: "premove" };
  if (fallback !== "next") return null;
  const backup = backupOrder(ranked ?? []).find((r) => after(position, r.move));
  return backup ? { move: backup.move, kind: "next-best premove" } : null;
}

// Says in words what happened to the locked premove once the reply was known
export function explain(ranked, position, locked, fallback) {
  const name = (m) => m.slice(0, 2) + "→" + m.slice(2, 4);
  if (!locked) return ["No premove was available."];
  if (after(position, locked)) return [name(locked) + " was legal, so it was played."];
  const out = [name(locked) + " was impossible after the reply."];
  if (fallback !== "next")
    return [...out, "Setting: make a normal Stockfish move instead."];
  for (const r of backupOrder(ranked)) {
    if (after(position, r.move))
      return [...out, "Next-best legal premove: " + name(r.move) + ", played."];
    if (r.move !== locked) out.push(name(r.move) + " was also impossible, skipped.");
  }
  return [...out, "No premove was legal, so a normal Stockfish move was made."];
}