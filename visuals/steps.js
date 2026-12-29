// Text of the Steps panel. Lines starting with "#" are headings.
import { after } from "../Premovefish/fish.js";

const pc = (v) => (100 * v).toFixed(1) + "%";
const san = (fen, m) => after(fen, m)?.history().at(-1) ?? m.slice(0, 2) + "→" + m.slice(2, 4);

export function stepLines({ fen, tree, ranked = [], locked, outcome, opponent }, hover) {
  const them = opponent ?? "you";
  // An answer is named from the first position where it is legal
  const name = (m) => san((tree.find((l) => l.fen && after(l.fen, m)) ?? tree[0]).fen, m);
  const total = ranked.reduce((s, r) => s + r.value ** 4, 0);
  const chance = (r) => pc(r.value ** 4 / total);
  const impossible = (r) => tree.filter((_, i) => r.how[i] === "impossible").map((l) => san(fen, l.move));
  const row = (r) =>
    ranked.indexOf(r) + 1 + ". " + name(r.move) + ": value " + pc(r.value) +
    " (average " + pc(r.mean) + ", worst " + pc(r.worst) + ")" +
    (impossible(r).length ? ". Impossible after " + impossible(r).join(", ") : "");
  // "Softmax" weights, written relative to the best reply (same result, smaller numbers)
  const top = Math.max(...tree.map((l) => l.score));
  const power = (l) => Math.exp((l.score - top) / 0.05);
  const powers = tree.reduce((s, l) => s + power(l), 0);
  const equal = tree.every((l) => l.weight === tree[0].weight);
  const backup = (r) =>
    r.legalWorst === Infinity || r.legalMean === undefined || !r.how.some((h, i) => h !== "impossible" && tree[i].over === undefined)
      ? "never legal after these replies, so " + pc(0)
      : pc(r.legalMean) + " − 0.25 × (" + pc(r.legalMean) + " − " + pc(r.legalWorst) + ") = " + pc(r.backupValue);
  const out = [];

  if (hover?.green) {
    const i = tree.findIndex((l) => l.move === hover.move);
    const line = tree[i];
    out.push("#If " + them + " played " + san(fen, line.move),
      "Win chance for " + them + ": " + pc(line.score) + ". Weight in the average: " + pc(line.weight),
      equal ? "Weight = 1 / " + tree.length : "Weight = " + power(line).toFixed(3) + " / " + powers.toFixed(3),
      "#Best answers found");
    if (!line.answers.length) out.push("The game ends here, so there is no answer.");
    line.answers.forEach((a) => out.push(san(line.fen, a.move) + ": " + pc(a.score)));
    out.push("#How the premove candidates do against it");
    ranked.forEach((r) => out.push(name(r.move) + ": " + pc(r.values[i]) + " (" + r.how[i] + ")"));
  } else if (hover) {
    const r = ranked.find((x) => x.move === hover.move);
    if (!r) return ["No calculation for this move."];
    out.push("#" + name(r.move) + " against each reply");
    tree.forEach((l, i) =>
      out.push(san(fen, l.move) + " (weight " + pc(l.weight) + "): " + pc(r.values[i]) + ", " +
        (r.how[i] === "impossible" ? "impossible, so the best normal answer is counted" : r.how[i])));
    out.push("#Result",
      "Value = average − 0.25 × (average − worst)",
      pc(r.mean) + " − 0.25 × (" + pc(r.mean) + " − " + pc(r.worst) + ") = " + pc(r.value),
      "Rank " + (ranked.indexOf(r) + 1) + " of " + ranked.length + ". Weighted random chance: " + chance(r),
      "Chance = value⁴ / sum of all values⁴",
      "#If used as a backup",
      "Only replies where it is legal count:",
      backup(r));
  } else {
    out.push("#1. Guess the replies",
      "Stockfish picks the likeliest moves of " + them + " and each gets a weight.",
      "Win chance p = 1 / (1 + e^(−centipawns / 250)); a forced mate is 100% or 0%.",
      equal
        ? "Equal weights: each reply gets 1 / " + tree.length + "."
        : "Weight = e^((p − best p) / 0.05) / sum of these powers, with p from 0 to 1.");
    tree.forEach((l) => out.push(san(fen, l.move) + ": p = " + pc(l.score) +
      (equal ? "" : ", " + power(l).toFixed(3) + " / " + powers.toFixed(3)) + ", weight " + pc(l.weight)));
    out.push("#2. Find answers to each reply");
    tree.forEach((l) => out.push(san(fen, l.move) + ": " +
      (l.answers.map((a) => san(l.fen, a.move)).join(", ") || "game over")));
    out.push("#3. Test every answer against every reply",
      "Value = average − 0.25 × (average − worst). An impossible premove counts as the best normal answer to that reply.");
    ranked.forEach((r) => out.push(row(r)));
    out.push("#4. Lock a premove",
      "Best: the highest value. Weighted random: chance = value⁴ / sum of all values⁴.",
      "Backups are ordered by backup value: the same formula, using only replies where the move is legal.");
    [...ranked].sort((a, b) => b.backupValue - a.backupValue)
      .forEach((r, i) => out.push("Backup " + (i + 1) + ". " + name(r.move) + ": " + pc(r.backupValue)));
    const pick = ranked.find((r) => r.move === locked);
    if (pick)
      out.push("Locked " + name(locked) + " (rank " + (ranked.indexOf(pick) + 1) +
        (ranked.indexOf(pick) ? ", drawn by weighted random with chance " + chance(pick) : "") + ").");
    else if (ranked.length)
      out.push("Not locked yet. The top candidate is " + name(ranked[0].move) +
        "; with weighted random any candidate can be drawn.");
    if (outcome) out.push("#5. After the reply", ...outcome);
    out.push("Hover an arrow for details. Click again to reach arrows underneath.");
  }
  return out;
}