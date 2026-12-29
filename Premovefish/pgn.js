// PGN export, shared by the play page and the arena.

// Fills in the game's header tags. Ratings are "?" because none are measured.
export function fillHeaders(game, { event, white, black, round, start, adjudicated }) {
  const iso = start.toISOString(); // UTC, e.g. 2026-12-29T14:05:09.000Z
  const two = (n) => String(n).padStart(2, "0");
  const date = (y, m, d) => [y, two(m), two(d)].join(".");
  let result = "*"; // "*" means the game is unfinished
  if (game.isCheckmate()) result = game.turn() === "w" ? "0-1" : "1-0";
  else if (game.isDraw() || adjudicated) result = "1/2-1/2";

  const tags = {
    Event: event,
    Site: location.origin + location.pathname,
    Date: date(start.getFullYear(), start.getMonth() + 1, start.getDate()),
    Round: String(round),
    White: white,
    Black: black,
    Result: result,
    Time: start.toTimeString().slice(0, 8),
    UTCDate: iso.slice(0, 10).replaceAll("-", "."),
    UTCTime: iso.slice(11, 19),
    WhiteElo: "?",
    BlackElo: "?",
    TimeControl: "-", // no clock
    Termination: adjudicated ? "adjudication" : result === "*" ? "unterminated" : "normal",
    PlyCount: String(game.history().length),
  };
  for (const [name, value] of Object.entries(tags)) game.header(name, value);
}

// Asks how to export, then downloads a file or copies the text
export function exportPgn(text) {
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<form method="dialog"><p>Export PGN</p>
    <button value="file">Download file</button>
    <button value="copy">Copy to clipboard</button>
    <button value="">Cancel</button></form>`;
  document.body.appendChild(dialog);
  dialog.addEventListener("close", async () => {
    const choice = dialog.returnValue;
    dialog.remove();
    if (choice === "file") {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([text], { type: "application/x-chess-pgn" }));
      link.download = "premovefish.pgn";
      link.click();
      URL.revokeObjectURL(link.href);
    } else if (choice === "copy") {
      const status = document.getElementById("status");
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = "PGN copied.";
      } catch {
        status.textContent = "Copying was blocked. Use Download file instead.";
      }
    }
  });
  dialog.showModal();
}