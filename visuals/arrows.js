// Draws the "considered moves" on an SVG layer over the board.
// Green: your likely moves. Red: the fish’s answers.

import { after } from "../Premovefish/fish.js";
import { stepLines } from "./steps.js";

const boardEl = document.getElementById("board");
const svg = document.getElementById("arrows");
const info = document.getElementById("arrowInfo");
let data = null; // { fen, tree, white: is White at the bottom, sign: +1 if the human is White }
let hover = null;
let pinned = null; // a clicked arrow stays selected, so its steps can be scrolled

// The Steps button and panel go right under the list of likely moves
info.insertAdjacentHTML(
  "afterend",
  '<button id="stepsButton" hidden>Show steps</button><div id="steps" hidden></div>',
);
const stepsButton = document.getElementById("stepsButton");
const steps = document.getElementById("steps");
let open = false;
stepsButton.onclick = () => {
  open = !open;
  drawSteps();
};

function drawSteps() {
  const visible = open && !!data?.ranked;
  stepsButton.hidden = !data?.ranked;
  stepsButton.textContent = open ? "Hide steps" : "Show steps";
  steps.hidden = !visible;
  steps.closest("aside").classList.toggle("showSteps", visible);
  steps.textContent = "";
  if (!visible) return;
  for (const text of stepLines(data, hover)) {
    const el = document.createElement(text[0] === "#" ? "h4" : "div");
    el.textContent = text.replace(/^#/, "");
    steps.appendChild(el);
  }
}

export function setArrows(next) {
  if (next?.fen !== data?.fen) pinned = null;
  data = next;
  hover = pinned;
  render();
}

// Square name to coordinates on an 8x8 grid (depends on board orientation)
function point(square) {
  const file = square.charCodeAt(0) - 97,
    rank = Number(square[1]) - 1;
  return data.white ? [file + 0.5, 7.5 - rank] : [7.5 - file, rank + 0.5];
}

const san = (fen, move) => after(fen, move)?.history().at(-1) ?? move;

// Evaluations are written from White's point of view, as usual
function evalText(line, sign) {
  if (line.mate !== undefined)
    return (line.mate * sign > 0 ? "+" : "-") + "M" + Math.abs(line.mate);
  const pawns = (line.cp * sign) / 100;
  return (pawns > 0 ? "+" : "") + pawns.toFixed(2);
}

// How good an answer is compared with the best one to the same move
const strength = (answer, line) =>
  0.2 + 0.6 * Math.exp((answer.score - line.answers[0].score) / 0.05);

function render() {
  svg.innerHTML = info.innerHTML = "";
  drawSteps();
  if (!data) return;
  const { tree, fen, sign } = data;
  const top = Math.max(...tree.map((l) => l.weight));
  // Several branches can contain the same answer, so keep its strongest colour
  const reds = new Map();
  for (const line of tree) {
    for (const a of line.answers) {
      if (hover?.green && hover.move !== line.move) continue;
      const opacity =
        strength(a, line) * (hover?.green ? 1 : Math.sqrt(line.weight / top));
      reds.set(a.move, Math.max(opacity, reds.get(a.move) ?? 0));
    }
  }
  for (const [move, opacity] of reds) {
    if (hover && !hover.green && hover.move !== move) continue;
    draw(move, false, hover && !hover.green ? 1 : opacity);
  }
  for (const line of tree) {
    const answersHover =
      hover && !hover.green && line.answers.some((a) => a.move === hover.move);
    let opacity = 0.2 + 0.6 * (line.weight / top);
    if (hover?.green) opacity = hover.move === line.move ? 1 : 0.1;
    else if (hover) opacity = answersHover ? opacity : 0;
    if (opacity) draw(line.move, true, opacity);
  }
  // Review mode: the locked premove goes on top, in gold
  if (data.locked) draw(data.locked, false, 0.95, "#f5b400");
  describe(tree, fen, sign);
}

// An arrow is drawn pointing right, then moved and rotated into place
function draw(move, green, opacity, gold) {
  const [x1, y1] = point(move.slice(0, 2)),
    [x2, y2] = point(move.slice(2, 4));
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const length = Math.hypot(x2 - x1, y2 - y1);
  const color = gold ?? (green ? "#15803d" : "#c62828");
  svg.insertAdjacentHTML(
    "beforeend",
    `<path transform="translate(${x1} ${y1}) rotate(${angle})" fill="${color}" opacity="${opacity}"
      d="M0 -.07H${length - 0.35}V-.2L${length} 0L${length - 0.35} .2V.07H0Z"/>`,
  );
}

function describe(tree, fen, sign) {
  const add = (text) =>
    (info.appendChild(document.createElement("div")).textContent = text);
  if (hover?.green) {
    const line = tree.find((l) => l.move === hover.move);
    add("If " + (data.opponent ? data.opponent + " plays " : "you play ") + san(fen, line.move) + " (" + evalText(line, sign) + "):");
    line.answers.forEach((a) => add(san(line.fen, a.move) + "  " + evalText(a, -sign)));
  } else if (hover) {
    for (const line of tree) {
      const a = line.answers.find((x) => x.move === hover.move);
      if (a)
        add(
          "After " +
            san(fen, line.move) +
            ": " +
            san(line.fen, a.move) +
            "  " +
            evalText(a, -sign),
        );
    }
  } else {
    add((data.opponent ? data.opponent + "’s" : "Your") + " likely moves (hover an arrow for more):");
    tree.forEach((l) =>
      add(
        san(fen, l.move) + "  " + Math.round(l.weight * 100) + "%  " + evalText(l, sign),
      ),
    );
  }
}

// The arrows ignore the mouse so pieces stay draggable; we measure the distance instead
function distance(x, y, a) {
  const dx = a.x2 - a.x1,
    dy = a.y2 - a.y1;
  const t = Math.max(
    0,
    Math.min(1, ((x - a.x1) * dx + (y - a.y1) * dy) / (dx * dx + dy * dy)),
  );
  return Math.hypot(x - a.x1 - t * dx, y - a.y1 - t * dy);
}

function setHover(next) {
  if (next?.move === hover?.move && next?.green === hover?.green) return;
  hover = next;
  render();
}

const same = (a, b) => a?.move === b?.move && a?.green === b?.green;

// Every arrow of this turn under the pointer, shortest first among equally near ones.
// Built from the data, so arrows hidden by the current selection are still found.
function arrowsAt(event) {
  const box = boardEl.getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * 8;
  const y = ((event.clientY - box.top) / box.height) * 8;
  const reds = new Set(data.tree.flatMap((l) => l.answers.map((a) => a.move)));
  if (data.locked) reds.add(data.locked);
  return [
    ...data.tree.map((l) => ({ move: l.move, green: true })),
    ...[...reds].map((move) => ({ move, green: false })),
  ]
    .map((arrow) => {
      const [x1, y1] = point(arrow.move.slice(0, 2)),
        [x2, y2] = point(arrow.move.slice(2, 4));
      const d = distance(x, y, { x1, y1, x2, y2 });
      return { ...arrow, d, length: Math.hypot(x2 - x1, y2 - y1) };
    })
    .filter((a) => a.d <= 0.2)
    .sort((a, b) => Math.round(a.d * 10) - Math.round(b.d * 10) || a.length - b.length);
}

function point_at(event) {
  if (!data || event.buttons) return;
  const hits = arrowsAt(event);
  setHover(hits.find((a) => same(a, pinned)) ?? hits[0] ?? pinned);
}
boardEl.parentElement.addEventListener("pointermove", point_at);
boardEl.parentElement.addEventListener("pointerdown", (event) => {
  if (!data) return;
  // Each click selects the next arrow in the pile, and the last click releases it
  const hits = arrowsAt(event);
  pinned = hits[hits.findIndex((a) => same(a, pinned)) + 1] ?? null;
  setHover(pinned);
});
boardEl.parentElement.addEventListener("pointerleave", (event) => {
  if (event.pointerType !== "touch") setHover(pinned);
});