(() => {
  "use strict";

  const SIZE = 16;
  const CELL = 800 / SIZE; // internal px per cell (canvas is 800x800)

  const COLORS = {
    red: "#e6483c",
    blue: "#3d7fe0",
    yellow: "#e8b93d",
    green: "#3fae56",
  };

  const DIRS = {
    up: { dr: -1, dc: 0, bit: 1, opp: 2 },
    down: { dr: 1, dc: 0, bit: 2, opp: 1 },
    right: { dr: 0, dc: 1, bit: 4, opp: 8 },
    left: { dr: 0, dc: -1, bit: 8, opp: 4 },
  };

  const CORNER_PAIRS = [
    ["up", "right"],
    ["right", "down"],
    ["down", "left"],
    ["left", "up"],
  ];

  const CENTER = [Math.floor(SIZE / 2) - 1, Math.floor(SIZE / 2)]; // 7,8

  // ---------- state ----------
  let walls, blocked, targets, robots, currentRoundIndex;
  let activeTarget, roundStartPositions, moveHistory, moveCount, selectedRobot, solved;

  const key = (r, c) => r * SIZE + c;

  function inBounds(r, c) {
    return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
  }

  function isBlocked(r, c) {
    return blocked.has(key(r, c));
  }

  function randomInt(n) {
    return Math.floor(Math.random() * n);
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function addWallBetween(r, c, dirName) {
    const d = DIRS[dirName];
    walls[r][c] |= d.bit;
    const nr = r + d.dr, nc = c + d.dc;
    if (inBounds(nr, nc)) walls[nr][nc] |= d.opp;
  }

  function randomFreeCell(used) {
    let r, c, k, guard = 0;
    do {
      r = randomInt(SIZE);
      c = randomInt(SIZE);
      k = key(r, c);
      guard++;
      if (guard > 5000) throw new Error("board too crowded");
    } while (blocked.has(k) || used.has(k));
    return { r, c };
  }

  // Random corner/extra walls can, in combination with the board edge or the
  // center vault, seal a cell off on all four sides so it can never be slid
  // into. Flood-fill from an open cell and knock down a wall to reconnect
  // any pocket that got cut off, so every non-blocked cell stays reachable.
  function ensureConnectivity() {
    const totalOpen = SIZE * SIZE - blocked.size;
    let start = null;
    for (let r = 0; r < SIZE && !start; r++) {
      for (let c = 0; c < SIZE && !start; c++) {
        if (!isBlocked(r, c)) start = { r, c };
      }
    }
    if (!start) return;

    function reachableSet() {
      const seen = new Set([key(start.r, start.c)]);
      const queue = [start];
      while (queue.length) {
        const cur = queue.shift();
        for (const dn of Object.keys(DIRS)) {
          const d = DIRS[dn];
          if (walls[cur.r][cur.c] & d.bit) continue;
          const nr = cur.r + d.dr, nc = cur.c + d.dc;
          if (!inBounds(nr, nc) || isBlocked(nr, nc)) continue;
          const k = key(nr, nc);
          if (seen.has(k)) continue;
          seen.add(k);
          queue.push({ r: nr, c: nc });
        }
      }
      return seen;
    }

    let reached = reachableSet();
    let guard = 0;
    while (reached.size < totalOpen && guard < 1000) {
      guard++;
      let connectedOne = false;
      for (let r = 0; r < SIZE && !connectedOne; r++) {
        for (let c = 0; c < SIZE && !connectedOne; c++) {
          if (isBlocked(r, c) || !reached.has(key(r, c))) continue;
          for (const dn of Object.keys(DIRS)) {
            const d = DIRS[dn];
            const nr = r + d.dr, nc = c + d.dc;
            if (!inBounds(nr, nc) || isBlocked(nr, nc)) continue;
            if (reached.has(key(nr, nc))) continue;
            walls[r][c] &= ~d.bit;
            walls[nr][nc] &= ~d.opp;
            connectedOne = true;
            break;
          }
        }
      }
      reached = reachableSet();
    }
  }

  // ---------- board generation ----------
  function generateBoard() {
    walls = Array.from({ length: SIZE }, () => new Array(SIZE).fill(0));
    blocked = new Set();
    for (let r = CENTER[0]; r <= CENTER[1]; r++) {
      for (let c = CENTER[0]; c <= CENTER[1]; c++) {
        blocked.add(key(r, c));
      }
    }

    const used = new Set(blocked);

    const shapes = ["circle", "triangle", "square", "hex"];
    const colorNames = ["red", "blue", "yellow", "green"];
    const combos = [];
    for (const color of colorNames) {
      for (const shape of shapes) combos.push({ color, shape });
    }
    combos.push({ color: "wild", shape: "star" });
    shuffle(combos);

    targets = combos.map((combo) => {
      const cell = randomFreeCell(used);
      used.add(key(cell.r, cell.c));
      const [d1, d2] = CORNER_PAIRS[randomInt(CORNER_PAIRS.length)];
      addWallBetween(cell.r, cell.c, d1);
      addWallBetween(cell.r, cell.c, d2);
      return { row: cell.r, col: cell.c, color: combo.color, shape: combo.shape };
    });

    for (let i = 0; i < 45; i++) {
      const r = randomInt(SIZE), c = randomInt(SIZE);
      if (isBlocked(r, c)) continue;
      const dirName = Object.keys(DIRS)[randomInt(4)];
      addWallBetween(r, c, dirName);
    }

    ensureConnectivity();

    robots = colorNames.map((color) => {
      const cell = randomFreeCell(used);
      used.add(key(cell.r, cell.c));
      return { color, row: cell.r, col: cell.c };
    });

    currentRoundIndex = 0;
    startRound();
  }

  function startRound() {
    activeTarget = targets[currentRoundIndex];
    roundStartPositions = robots.map((r) => ({ ...r }));
    moveHistory = [];
    moveCount = 0;
    selectedRobot = null;
    solved = false;
    setupMode = false;
    hideWinOverlay();
    updateUI();
    render();
  }

  function nextTarget() {
    currentRoundIndex = (currentRoundIndex + 1) % targets.length;
    startRound();
  }

  // ---------- movement ----------
  function robotAt(r, c, exclude) {
    return robots.find((rb) => rb !== exclude && rb.row === r && rb.col === c);
  }

  function computeSlide(row, col, dirName, excludeRobot) {
    const d = DIRS[dirName];
    let r = row, c = col;
    while (true) {
      if (walls[r][c] & d.bit) break;
      const nr = r + d.dr, nc = c + d.dc;
      if (!inBounds(nr, nc)) break;
      if (isBlocked(nr, nc)) break;
      if (robotAt(nr, nc, excludeRobot)) break;
      r = nr; c = nc;
    }
    return { row: r, col: c };
  }

  function tryMove(dirName) {
    if (setupMode || !selectedRobot || solved) return;
    const dest = computeSlide(selectedRobot.row, selectedRobot.col, dirName, selectedRobot);
    if (dest.row === selectedRobot.row && dest.col === selectedRobot.col) return;
    moveHistory.push({
      color: selectedRobot.color,
      from: { row: selectedRobot.row, col: selectedRobot.col },
    });
    selectedRobot.row = dest.row;
    selectedRobot.col = dest.col;
    moveCount++;
    checkWin();
    updateUI();
    render();
  }

  function robotWinsOnTarget(robot) {
    if (activeTarget.color !== "wild" && activeTarget.color !== robot.color) return false;
    return robot.row === activeTarget.row && robot.col === activeTarget.col;
  }

  function checkWin() {
    if (robotWinsOnTarget(selectedRobot)) {
      solved = true;
      showWinOverlay();
    }
  }

  // ---------- robot setup mode ----------
  // Lets the player pick up any robot and place it on any free cell before a
  // round starts, instead of always starting from a random position.
  let setupMode = false;

  function enterSetupMode() {
    setupMode = true;
    selectedRobot = null;
    hideWinOverlay();
    updateUI();
    render();
  }

  function placeRobotAt(robot, r, c) {
    if (isBlocked(r, c) || robotAt(r, c, robot)) return;
    robot.row = r;
    robot.col = c;
    render();
  }

  function finishSetupMode() {
    setupMode = false;
    roundStartPositions = robots.map((r) => ({ ...r }));
    moveHistory = [];
    moveCount = 0;
    solved = false;
    selectedRobot = null;
    for (const r of robots) {
      if (robotWinsOnTarget(r)) {
        solved = true;
        showWinOverlay();
        break;
      }
    }
    updateUI();
    render();
  }

  function undo() {
    if (!moveHistory.length) return;
    const last = moveHistory.pop();
    const robot = robots.find((r) => r.color === last.color);
    robot.row = last.from.row;
    robot.col = last.from.col;
    moveCount = Math.max(0, moveCount - 1);
    solved = false;
    hideWinOverlay();
    updateUI();
    render();
  }

  function resetRound() {
    robots = roundStartPositions.map((r) => ({ ...r }));
    moveHistory = [];
    moveCount = 0;
    solved = false;
    hideWinOverlay();
    updateUI();
    render();
  }

  // ---------- rendering ----------
  const boardCanvas = document.getElementById("board");
  const ctx = boardCanvas.getContext("2d");
  const previewCanvas = document.getElementById("targetPreview");
  const previewCtx = previewCanvas.getContext("2d");

  function lighten(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.min(255, r + amt);
    g = Math.min(255, g + amt);
    b = Math.min(255, b + amt);
    return `rgb(${r},${g},${b})`;
  }

  function shapePath(ctx2, size, shape) {
    ctx2.beginPath();
    if (shape === "circle") {
      ctx2.arc(0, 0, size, 0, Math.PI * 2);
    } else if (shape === "square") {
      ctx2.rect(-size * 0.8, -size * 0.8, size * 1.6, size * 1.6);
    } else if (shape === "triangle") {
      ctx2.moveTo(0, -size);
      ctx2.lineTo(size * 0.92, size * 0.7);
      ctx2.lineTo(-size * 0.92, size * 0.7);
      ctx2.closePath();
    } else if (shape === "hex") {
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 2;
        const x = size * Math.cos(angle), y = size * Math.sin(angle);
        if (i === 0) ctx2.moveTo(x, y); else ctx2.lineTo(x, y);
      }
      ctx2.closePath();
    } else if (shape === "star") {
      for (let i = 0; i < 10; i++) {
        const angle = (Math.PI / 5) * i - Math.PI / 2;
        const rad = i % 2 === 0 ? size : size * 0.45;
        const x = rad * Math.cos(angle), y = rad * Math.sin(angle);
        if (i === 0) ctx2.moveTo(x, y); else ctx2.lineTo(x, y);
      }
      ctx2.closePath();
    }
  }

  function drawTargetShape(ctx2, cx, cy, size, shape, color, glow) {
    ctx2.save();
    ctx2.translate(cx, cy);
    if (glow) {
      ctx2.shadowColor = color === "wild" ? "#ffffff" : COLORS[color];
      ctx2.shadowBlur = size * 0.9;
    }
    shapePath(ctx2, size, shape);
    if (color === "wild") {
      const grad = ctx2.createLinearGradient(-size, -size, size, size);
      grad.addColorStop(0, COLORS.red);
      grad.addColorStop(0.33, COLORS.yellow);
      grad.addColorStop(0.66, COLORS.green);
      grad.addColorStop(1, COLORS.blue);
      ctx2.fillStyle = grad;
    } else {
      ctx2.fillStyle = COLORS[color];
    }
    ctx2.globalAlpha = 0.88;
    ctx2.fill();
    ctx2.globalAlpha = 1;
    ctx2.shadowBlur = 0;
    ctx2.lineWidth = size * 0.08;
    ctx2.strokeStyle = "rgba(0,0,0,0.35)";
    ctx2.stroke();
    ctx2.restore();
  }

  function roundedRectPath(ctx2, x, y, w, h, r) {
    ctx2.beginPath();
    ctx2.moveTo(x + r, y);
    ctx2.arcTo(x + w, y, x + w, y + h, r);
    ctx2.arcTo(x + w, y + h, x, y + h, r);
    ctx2.arcTo(x, y + h, x, y, r);
    ctx2.arcTo(x, y, x + w, y, r);
    ctx2.closePath();
  }

  function drawRobot(ctx2, cx, cy, size, color, isSelected) {
    ctx2.save();
    ctx2.translate(cx, cy);
    const half = size * 0.72;
    roundedRectPath(ctx2, -half, -half, half * 2, half * 2, size * 0.28);
    const grad = ctx2.createLinearGradient(-half, -half, half, half);
    grad.addColorStop(0, lighten(COLORS[color], 55));
    grad.addColorStop(1, COLORS[color]);
    ctx2.fillStyle = grad;
    ctx2.fill();
    ctx2.lineWidth = isSelected ? 4 : 2;
    ctx2.strokeStyle = isSelected ? "#ffffff" : "rgba(0,0,0,0.45)";
    ctx2.stroke();

    ctx2.fillStyle = "rgba(255,255,255,0.92)";
    ctx2.beginPath();
    ctx2.arc(-size * 0.22, -size * 0.06, size * 0.13, 0, Math.PI * 2);
    ctx2.arc(size * 0.22, -size * 0.06, size * 0.13, 0, Math.PI * 2);
    ctx2.fill();
    ctx2.fillStyle = "rgba(0,0,0,0.75)";
    ctx2.beginPath();
    ctx2.arc(-size * 0.22, -size * 0.06, size * 0.055, 0, Math.PI * 2);
    ctx2.arc(size * 0.22, -size * 0.06, size * 0.055, 0, Math.PI * 2);
    ctx2.fill();

    if (isSelected) {
      ctx2.beginPath();
      ctx2.arc(0, 0, size * 0.95, 0, Math.PI * 2);
      ctx2.setLineDash([6, 5]);
      ctx2.lineWidth = 2.5;
      ctx2.strokeStyle = "rgba(255,255,255,0.85)";
      ctx2.stroke();
      ctx2.setLineDash([]);
    }
    ctx2.restore();
  }

  function render() {
    ctx.clearRect(0, 0, boardCanvas.width, boardCanvas.height);

    // background
    ctx.fillStyle = "#161b22";
    ctx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);

    // grid
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= SIZE; i++) {
      ctx.beginPath();
      ctx.moveTo(i * CELL, 0);
      ctx.lineTo(i * CELL, SIZE * CELL);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * CELL);
      ctx.lineTo(SIZE * CELL, i * CELL);
      ctx.stroke();
    }

    // blocked center vault
    ctx.fillStyle = "#2a3140";
    for (const k of blocked) {
      const r = Math.floor(k / SIZE), c = k % SIZE;
      ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 2;
    ctx.strokeRect(CENTER[0] * CELL, CENTER[0] * CELL, CELL * 2, CELL * 2);

    // targets (non-active ones faint, active one glowing)
    for (const t of targets) {
      const isActive = t === activeTarget;
      if (!isActive) {
        drawTargetShape(ctx, t.col * CELL + CELL / 2, t.row * CELL + CELL / 2, CELL * 0.22, t.shape, t.color, false);
        ctx.save();
        ctx.globalAlpha = 0.35;
        ctx.restore();
      }
    }
    // draw active target last so it's on top with glow
    drawTargetShape(
      ctx,
      activeTarget.col * CELL + CELL / 2,
      activeTarget.row * CELL + CELL / 2,
      CELL * 0.34,
      activeTarget.shape,
      activeTarget.color,
      true
    );

    // walls
    ctx.strokeStyle = "#e7ecf3";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const w = walls[r][c];
        const x = c * CELL, y = r * CELL;
        if (w & 1) line(x, y, x + CELL, y); // up
        if (w & 2) line(x, y + CELL, x + CELL, y + CELL); // down
        if (w & 4) line(x + CELL, y, x + CELL, y + CELL); // right
        if (w & 8) line(x, y, x, y + CELL); // left
      }
    }

    // robots
    for (const r of robots) {
      drawRobot(ctx, r.col * CELL + CELL / 2, r.row * CELL + CELL / 2, CELL * 0.38, r.color, r === selectedRobot);
    }

    // preview
    previewCtx.clearRect(0, 0, 64, 64);
    drawTargetShape(previewCtx, 32, 32, 22, activeTarget.shape, activeTarget.color, true);
  }

  function line(x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // ---------- UI wiring ----------
  const targetLabel = document.getElementById("targetLabel");
  const moveCounter = document.getElementById("moveCounter");
  const winOverlay = document.getElementById("winOverlay");
  const winMoves = document.getElementById("winMoves");
  const btnUndo = document.getElementById("btnUndo");
  const btnReset = document.getElementById("btnReset");
  const btnNewTarget = document.getElementById("btnNewTarget");
  const btnSetup = document.getElementById("btnSetup");
  const btnDoneSetup = document.getElementById("btnDoneSetup");
  const setupBanner = document.getElementById("setupBanner");
  const dpadButtons = document.querySelectorAll(".dbtn");

  function colorLabel(color) {
    if (color === "wild") return "ANY";
    return color.toUpperCase();
  }

  function updateUI() {
    const colorWord = colorLabel(activeTarget.color);
    targetLabel.innerHTML =
      activeTarget.color === "wild"
        ? "Move <b>ANY</b> robot to the rainbow target"
        : `Move the <b style="color:${COLORS[activeTarget.color]}">${colorWord}</b> robot to the target`;
    moveCounter.textContent = `Moves: ${moveCount}`;
    btnUndo.disabled = setupMode || moveHistory.length === 0;
    btnReset.disabled = setupMode || moveHistory.length === 0;
    btnNewTarget.disabled = setupMode;
    btnSetup.classList.toggle("hidden", setupMode);
    btnDoneSetup.classList.toggle("hidden", !setupMode);
    setupBanner.classList.toggle("hidden", !setupMode);
    dpadButtons.forEach((b) => (b.disabled = setupMode));
  }

  function showWinOverlay() {
    winMoves.textContent = `in ${moveCount} move${moveCount === 1 ? "" : "s"}`;
    winOverlay.classList.remove("hidden");
  }

  function hideWinOverlay() {
    winOverlay.classList.add("hidden");
  }

  function cellFromEvent(evt) {
    const rect = boardCanvas.getBoundingClientRect();
    const point = evt.touches ? evt.touches[0] : evt;
    const x = ((point.clientX - rect.left) / rect.width) * boardCanvas.width;
    const y = ((point.clientY - rect.top) / rect.height) * boardCanvas.height;
    const col = Math.floor(x / CELL);
    const row = Math.floor(y / CELL);
    if (!inBounds(row, col)) return null;
    return { row, col };
  }

  boardCanvas.addEventListener("click", (evt) => {
    const cell = cellFromEvent(evt);
    if (!cell) return;
    const clicked = robotAt(cell.row, cell.col, null);

    if (setupMode) {
      if (clicked) {
        selectedRobot = clicked;
        render();
      } else if (selectedRobot) {
        placeRobotAt(selectedRobot, cell.row, cell.col);
      }
      return;
    }

    if (clicked) {
      selectedRobot = clicked;
      render();
      return;
    }
    if (selectedRobot) {
      if (cell.row === selectedRobot.row) {
        tryMove(cell.col > selectedRobot.col ? "right" : "left");
      } else if (cell.col === selectedRobot.col) {
        tryMove(cell.row > selectedRobot.row ? "down" : "up");
      } else {
        selectedRobot = null;
        render();
      }
    }
  });

  document.addEventListener("keydown", (evt) => {
    const map = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    if (map[evt.key]) {
      evt.preventDefault();
      tryMove(map[evt.key]);
    } else if (evt.key.toLowerCase() === "z") {
      undo();
    } else if (evt.key.toLowerCase() === "r") {
      resetRound();
    }
  });

  document.querySelectorAll(".dbtn").forEach((btn) => {
    btn.addEventListener("click", () => tryMove(btn.dataset.dir));
  });

  document.getElementById("btnNewBoard").addEventListener("click", generateBoard);
  document.getElementById("btnNewTarget").addEventListener("click", nextTarget);
  document.getElementById("btnUndo").addEventListener("click", undo);
  document.getElementById("btnReset").addEventListener("click", resetRound);
  document.getElementById("btnNext").addEventListener("click", nextTarget);
  btnSetup.addEventListener("click", enterSetupMode);
  btnDoneSetup.addEventListener("click", finishSetupMode);

  generateBoard();
})();
