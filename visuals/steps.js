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
  const out = [];

  if (hover?.green) {
    const i = tree.findIndex((l) => l.move === hover.move);
    const line = tree[i];
    out.push("#If " + them + " played " + san(fen, line.move),
      "Win chance for " + them + ": " + pc(line.score) + ". Weight in the average: " + pc(line.weight),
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
      "Rank " + (ranked.indexOf(r) + 1) + " of " + ranked.length + ". Weighted random chance: " + chance(r));
  } else {
    out.push("#1. Guess the replies",
      "Stockfish picks the likeliest moves of " + them + " and each gets a weight:");
    tree.forEach((l) => out.push(san(fen, l.move) + ": win chance " + pc(l.score) + ", weight " + pc(l.weight)));
    out.push("#2. Find answers to each reply");
    tree.forEach((l) => out.push(san(fen, l.move) + ": " +
      (l.answers.map((a) => san(l.fen, a.move)).join(", ") || "game over")));
    out.push("#3. Test every answer against every reply",
      "Value = average − 0.25 × (average − worst). An impossible premove counts as the best normal answer to that reply.");
    ranked.forEach((r) => out.push(row(r)));
    out.push("#4. Lock a premove");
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