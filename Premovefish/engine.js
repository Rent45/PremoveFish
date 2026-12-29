// Wraps the Stockfish Web Worker, which only exchanges lines of text (the UCI protocol).

// Talks to Stockfish. Scores are 0..1 win chances for the side to move.
export function createEngine(worker) {
  let listener = () => {};
  let searching = false;
  let queue = Promise.resolve();
  worker.onmessage = (e) => {
    clearTimeout(timer); // any output means the engine is running
    listener(String(e.data));
  };
  worker.postMessage("uci");

  const fail = () => {
    const status = document.getElementById("status");
    status.textContent =
      "Stockfish did not load. Check that both of its files are in the Stockfish folder.";
  };
  // If the engine stays silent for 15 s, its files are probably missing
  const timer = setTimeout(fail, 15000);
  worker.onerror = fail;

  // Runs one search and collects the best `count` moves ("MultiPV")
  function search(fen, depth, count) {
    return new Promise((resolve) => {
      const lines = [];
      listener = (text) => {
        // Reads rank, score and first move from an "info" line.
        // Lines marked lowerbound/upperbound are unfinished estimates, so they are skipped.
        const m = text.match(
          /multipv (\d+) score (cp|mate) (-?\d+)(?! \w+bound).* pv (\S+)/,
        );
        if (m) {
          const value = Number(m[3]);
          // Centipawns are squashed into a 0..1 winning chance, so that
          // huge scores and mates don’t dominate the averages
          const score =
            m[2] === "mate" ? (value > 0 ? 1 : 0) : 1 / (1 + Math.exp(-value / 250));
          lines[m[1] - 1] = { move: m[4], score, [m[2]]: value };
        }
        if (text.startsWith("bestmove")) {
          searching = false;
          resolve(lines);
        }
      };
      searching = true;
      worker.postMessage("setoption name MultiPV value " + count);
      worker.postMessage("position fen " + fen);
      worker.postMessage("go depth " + depth);
    });
  }

  return {
    // Each search is chained after the previous one: one engine, one job at a time
    analyse(fen, depth, count = 1) {
      const result = queue.then(() => search(fen, depth, count));
      queue = result;
      return result;
    },
    stop() {
      if (searching) worker.postMessage("stop");
    },
  };
}
