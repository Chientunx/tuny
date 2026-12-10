/* ==========================================================================
   TUNY DODGE — Retro Pixel-Arcade Endless Dodge Mini-Game
   Uses the exact reference pixel-art character (assets/tuny-dodge-player.png).
   Controls: ArrowLeft/ArrowRight, A/D, Mouse Hold L/R, Touch Hold L/R.
   Best Score persisted via localStorage. Zero external dependencies.
   ========================================================================== */
(function initTunyDodge() {
  "use strict";

  const card = document.getElementById("tunyDodgeCard");
  const stage = document.getElementById("tunyDodgeStage");
  const canvas = document.getElementById("tunyDodgeCanvas");
  if (!card || !stage || !canvas) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const scoreEl = document.getElementById("tunyDodgeScore");
  const bestEl = document.getElementById("tunyDodgeBest");
  const statusEl = document.getElementById("tunyDodgeStatus");
  const pauseBtn = document.getElementById("tunyDodgePauseBtn");
  const zoneLeftEl = document.getElementById("tunyDodgeZoneLeft");
  const zoneRightEl = document.getElementById("tunyDodgeZoneRight");

  const readyOverlay = document.getElementById("tunyDodgeReadyOverlay");
  const pauseOverlay = document.getElementById("tunyDodgePauseOverlay");
  const gameOverOverlay = document.getElementById("tunyDodgeGameOverOverlay");

  const startBtn = document.getElementById("tunyDodgeStartBtn");
  const resumeBtn = document.getElementById("tunyDodgeResumeBtn");
  const restartBtn = document.getElementById("tunyDodgeRestartBtn");
  const finalScoreEl = document.getElementById("tunyDodgeFinalScore");
  const finalBestEl = document.getElementById("tunyDodgeFinalBest");
  const newBestEl = document.getElementById("tunyDodgeNewBest");

  const STORAGE_KEY = "tuny_dodge_best_score";
  const SPRITE_SRC = "assets/tuny-dodge-player.png";

  // Pixel-arcade palette harmonized with the clean light portfolio stage
  const COLORS = {
    gridDot: "rgba(35, 55, 95, 0.08)",
    floorBg: "rgba(35, 55, 95, 0.05)",
    floorLine: "rgba(30, 25, 23, 0.22)",
    floorTile: "rgba(30, 25, 23, 0.09)",
    shadow: "rgba(24, 24, 27, 0.16)",
    obstacleBorder: "#09090b",
    obstacleFill: "#1c1917",
    obstacleHighlight: "#44403c",
    obstacleInner: "#292524",
    redOutline: "#7f1d1d",
    redFill: "#dc2626",
    redCore: "#ef4444",
    redGlint: "#fecaca",
    redGlow: "rgba(220, 38, 38, 0.16)",
    dust: "rgba(30, 25, 23, 0.24)",
  };

  // Logical coordinate reference (uniform scale prevents distortion across viewports)
  const MIN_LOGICAL_W = 270;
  const MIN_LOGICAL_H = 185;
  const FLOOR_HEIGHT = 18;
  const WALL_PAD = 6;

  // Player sprite dimensions (exact 48:60 = 4:5 aspect ratio of tuny-dodge-player.png)
  const PLAYER_W = 28;
  const PLAYER_H = 35;
  const PLAYER_SPEED = 230;
  const COLLECTIBLE_POINTS = 10;
  const GAMEOVER_LOCKOUT_MS = 280;

  // Reduced motion preference
  const motionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  let prefersReducedMotion = Boolean(motionQuery && motionQuery.matches);

  // Reference pixel-art character image (source assigned after state init)
  const playerSprite = new Image();
  let spriteLoaded = false;
  playerSprite.onload = () => {
    spriteLoaded = true;
    render();
  };

  // Canvas geometry
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let stageW = 300;
  let stageH = 200;
  let worldW = MIN_LOGICAL_W;
  let worldH = MIN_LOGICAL_H;
  let worldScale = 1;
  let floorY = worldH - FLOOR_HEIGHT;

  // Game state
  let state = "ready"; // 'ready' | 'playing' | 'paused' | 'gameover'
  let rafId = null;
  let lastFrameTime = 0;
  let idleTime = 0;
  let runTime = 0;
  let survivalAcc = 0;
  let gameOverAt = 0;
  let pausedByVisibility = false;
  let isNewBestRun = false;

  // Feedback timers
  let shakeTime = 0;
  let gameOverBlinkTime = 0;

  // Score & Best Score (localStorage)
  let score = 0;
  let bestScore = readBestScore();
  let scorePopTimer = null;

  // Player state
  const player = {
    x: 0,
    y: 0,
    w: PLAYER_W,
    h: PLAYER_H,
    facing: 1, // 1 = right (matches reference orientation), -1 = left
    movingDir: 0, // -1, 0, 1
    runPhase: 0,
    dustCooldown: 0,
  };

  // Input state (Keyboard + Mouse + Touch simultaneous)
  const keyState = {
    left: false,
    right: false,
    lastDir: 0,
  };
  const activePointers = new Map(); // pointerId -> -1 | 1

  // Falling objects & FX
  let items = []; // { kind: 'obstacle'|'collectible', x, y, w, h, vy, phase }
  let spawnTimer = 0.55;
  let obstaclesSinceRed = 0;
  let particles = [];
  let floatingTexts = [];

  function readBestScore() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch (err) {
      return 0;
    }
  }

  function saveBestScore(val) {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(Math.floor(val)));
    } catch (err) {
      // Ignore storage quota/privacy restrictions gracefully
    }
  }

  function isModalOpen() {
    return document.body.classList.contains("modal-open");
  }

  function updateScoreHud(animatePop) {
    if (scoreEl) {
      scoreEl.textContent = String(score);
      if (animatePop && !prefersReducedMotion) {
        scoreEl.classList.add("is-pop");
        if (scorePopTimer) window.clearTimeout(scorePopTimer);
        scorePopTimer = window.setTimeout(() => {
          scoreEl.classList.remove("is-pop");
        }, 210);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      isNewBestRun = true;
      saveBestScore(bestScore);
    }

    if (bestEl) {
      bestEl.textContent = String(bestScore);
    }
  }

  function setOverlayVisibility(el, visible) {
    if (!el) return;
    el.classList.toggle("is-visible", visible);
    el.setAttribute("aria-hidden", visible ? "false" : "true");
  }

  function setState(nextState) {
    state = nextState;
    card.dataset.state = nextState;

    setOverlayVisibility(readyOverlay, nextState === "ready");
    setOverlayVisibility(pauseOverlay, nextState === "paused");
    setOverlayVisibility(gameOverOverlay, nextState === "gameover");

    if (pauseBtn) {
      const showPause = nextState === "playing" || nextState === "paused";
      pauseBtn.hidden = !showPause;
      pauseBtn.setAttribute(
        "aria-label",
        nextState === "paused" ? "Resume game" : "Pause game"
      );
    }

    if (statusEl) {
      const labels = {
        ready: "READY",
        playing: "PLAYING",
        paused: "PAUSED",
        gameover: "OVER",
      };
      statusEl.textContent = labels[nextState] || "READY";
    }

    if (nextState === "gameover") {
      if (finalScoreEl) finalScoreEl.textContent = String(score);
      if (finalBestEl) finalBestEl.textContent = String(bestScore);
      if (newBestEl) newBestEl.hidden = !isNewBestRun || score <= 0;
    }

    if (nextState !== "playing") {
      updateZoneIndicators(0);
    }
  }

  function updateZoneIndicators(dir) {
    if (zoneLeftEl) zoneLeftEl.classList.toggle("is-active", dir === -1 && state === "playing");
    if (zoneRightEl) zoneRightEl.classList.toggle("is-active", dir === 1 && state === "playing");
  }

  function getActiveMoveDirection() {
    // Pointer hold takes priority when actively touching/clicking inside stage
    let pointerDir = 0;
    if (activePointers.size > 0) {
      // Use the most recent active pointer's side
      for (const dir of activePointers.values()) {
        pointerDir = dir;
      }
      return pointerDir;
    }

    if (keyState.left && keyState.right) {
      return keyState.lastDir || 0;
    }
    if (keyState.left) return -1;
    if (keyState.right) return 1;
    return 0;
  }

  function clearAllInputs() {
    keyState.left = false;
    keyState.right = false;
    keyState.lastDir = 0;
    activePointers.clear();
    updateZoneIndicators(0);
  }

  function resizeCanvas() {
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    dpr = Math.min(window.devicePixelRatio || 1, 2);
    stageW = rect.width;
    stageH = rect.height;

    canvas.width = Math.max(1, Math.round(stageW * dpr));
    canvas.height = Math.max(1, Math.round(stageH * dpr));

    const prevWorldW = worldW;
    worldScale = Math.min(stageW / MIN_LOGICAL_W, stageH / MIN_LOGICAL_H);
    worldW = stageW / worldScale;
    worldH = stageH / worldScale;
    floorY = worldH - FLOOR_HEIGHT;

    if (state === "ready" || prevWorldW <= 0) {
      player.x = (worldW - player.w) / 2;
    } else {
      const ratio = (player.x + player.w / 2) / prevWorldW;
      player.x = Math.max(
        WALL_PAD,
        Math.min(worldW - WALL_PAD - player.w, ratio * worldW - player.w / 2)
      );
    }
    player.y = floorY - player.h;

    render();
  }

  function resetRun() {
    score = 0;
    runTime = 0;
    survivalAcc = 0;
    isNewBestRun = false;
    shakeTime = 0;
    gameOverBlinkTime = 0;
    obstaclesSinceRed = 0;
    spawnTimer = 0.3;

    items = [];
    particles = [];
    floatingTexts = [];

    player.x = (worldW - player.w) / 2;
    player.y = floorY - player.h;
    player.facing = 1;
    player.movingDir = 0;
    player.runPhase = 0;
    player.dustCooldown = 0;

    updateScoreHud(false);
  }

  function startGame() {
    resetRun();
    pausedByVisibility = false;
    setState("playing");
    ensureLoop();
  }

  function pauseGame(byVisibility) {
    if (state !== "playing") return;
    pausedByVisibility = Boolean(byVisibility);
    clearAllInputs();
    setState("paused");
    stopLoop();
    render();
  }

  function resumeGame() {
    if (state !== "paused") return;
    pausedByVisibility = false;
    setState("playing");
    ensureLoop();
  }

  function triggerGameOver() {
    gameOverAt = performance.now();
    shakeTime = prefersReducedMotion ? 0 : 0.28;
    gameOverBlinkTime = prefersReducedMotion ? 0 : 0.52;
    clearAllInputs();
    updateScoreHud(false);
    setState("gameover");
    render();
    if (!prefersReducedMotion) {
      ensureLoop();
    }
  }

  function spawnPixelBurst(cx, cy, color, count) {
    if (prefersReducedMotion) return;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 45 + Math.random() * 75;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 20,
        size: 2.5 + Math.random() * 2,
        color,
        life: 0.28 + Math.random() * 0.16,
        maxLife: 0.44,
      });
    }
  }

  function spawnStepDust(x, y, dir) {
    if (prefersReducedMotion) return;
    particles.push({
      x,
      y: y - 2,
      vx: -dir * (18 + Math.random() * 22),
      vy: -12 - Math.random() * 18,
      size: 2.2,
      color: COLORS.dust,
      life: 0.22,
      maxLife: 0.22,
    });
  }

  // Verify placing a black obstacle at candidateX still leaves a safe horizontal lane
  function leavesSafeLane(candidateX, candidateW) {
    const activeTopObstacles = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === "obstacle" && it.y < worldH * 0.52) {
        activeTopObstacles.push([it.x, it.x + it.w]);
      }
    }
    activeTopObstacles.push([candidateX, candidateX + candidateW]);
    activeTopObstacles.sort((a, b) => a[0] - b[0]);

    // Merge intervals and compute widest clear gap
    let cursor = WALL_PAD;
    let maxGap = 0;
    for (let i = 0; i < activeTopObstacles.length; i++) {
      const [start, end] = activeTopObstacles[i];
      if (start > cursor) {
        maxGap = Math.max(maxGap, start - cursor);
      }
      cursor = Math.max(cursor, end);
    }
    maxGap = Math.max(maxGap, worldW - WALL_PAD - cursor);

    return maxGap >= player.w * 1.9;
  }

  function overlapsRecentSpawn(x, w) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.y < 36 && x < it.x + it.w + 8 && x + w + 8 > it.x) {
        return true;
      }
    }
    return false;
  }

  function spawnFallingItem() {
    // Faster progressive difficulty ramp over time + score (~30s to peak)
    const difficulty = Math.min(1, runTime / 30 + score / 240);

    // Choose obstacle vs collectible (guarantee periodic red collectibles)
    const shouldBeRed = obstaclesSinceRed >= 4 || Math.random() < 0.32;
    const kind = shouldBeRed ? "collectible" : "obstacle";

    const size =
      kind === "collectible"
        ? 15
        : 16 + Math.floor(Math.random() * 6); // 16..21px chunky pixel blocks

    const minX = WALL_PAD + 2;
    const maxX = Math.max(minX, worldW - WALL_PAD - size - 2);

    let chosenX = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const cx = minX + Math.random() * (maxX - minX);
      if (overlapsRecentSpawn(cx, size)) continue;
      if (kind === "obstacle" && !leavesSafeLane(cx, size)) continue;
      chosenX = cx;
      break;
    }

    if (chosenX === null) {
      // Skip spawn this tick rather than creating an unfair wall
      spawnTimer = 0.24;
      return;
    }

    const baseFall = prefersReducedMotion
      ? 86 + difficulty * 80
      : 110 + difficulty * 135;
    const speedJitter = (Math.random() - 0.5) * 24;
    const vy = Math.max(80, baseFall + speedJitter + (kind === "collectible" ? -6 : 0));

    items.push({
      kind,
      x: chosenX,
      y: -size - 4,
      w: size,
      h: size,
      vy,
      phase: Math.random() * Math.PI * 2,
    });

    if (kind === "collectible") {
      obstaclesSinceRed = 0;
    } else {
      obstaclesSinceRed += 1;
    }

    // Next spawn interval tightens quicker with difficulty
    const minInterval = prefersReducedMotion ? 0.44 : 0.3;
    const startInterval = prefersReducedMotion ? 0.86 : 0.74;
    const targetInterval = startInterval - difficulty * (startInterval - minInterval);
    spawnTimer = Math.max(minInterval, targetInterval + (Math.random() - 0.5) * 0.14);
  }

  function update(dt) {
    idleTime += dt;

    if (state === "ready") {
      return;
    }

    if (state === "gameover") {
      if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
      if (gameOverBlinkTime > 0) gameOverBlinkTime = Math.max(0, gameOverBlinkTime - dt);
      updateFx(dt);
      return;
    }

    if (state !== "playing") return;

    runTime += dt;

    // Gentle survival scoring (+1 per second survived) on top of +10 red pickups
    survivalAcc += dt;
    if (survivalAcc >= 1) {
      const wholeSec = Math.floor(survivalAcc);
      survivalAcc -= wholeSec;
      score += wholeSec;
      updateScoreHud(false);
    }

    // Horizontal movement
    const dir = getActiveMoveDirection();
    player.movingDir = dir;
    if (dir !== 0) {
      player.facing = dir;
      player.x += dir * PLAYER_SPEED * dt;
      player.x = Math.max(WALL_PAD, Math.min(worldW - WALL_PAD - player.w, player.x));
      player.runPhase += dt * 15;

      player.dustCooldown -= dt;
      if (player.dustCooldown <= 0) {
        const footX = dir > 0 ? player.x + 5 : player.x + player.w - 5;
        spawnStepDust(footX, floorY, dir);
        player.dustCooldown = 0.14;
      }
    } else {
      player.runPhase = 0;
    }

    // Spawning
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnFallingItem();
    }

    // Forgiving inner player hitbox for crisp dodge collisions
    const pObsX1 = player.x + 5;
    const pObsY1 = player.y + 5;
    const pObsX2 = player.x + player.w - 5;
    const pObsY2 = player.y + player.h - 2;

    // Slightly generous player hitbox for collecting red items
    const pColX1 = player.x + 2;
    const pColY1 = player.y + 2;
    const pColX2 = player.x + player.w - 2;
    const pColY2 = player.y + player.h;

    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      it.y += it.vy * dt;
      it.phase += dt * 6;

      if (it.kind === "collectible") {
        // Check pickup
        if (
          pColX1 < it.x + it.w &&
          pColX2 > it.x &&
          pColY1 < it.y + it.h &&
          pColY2 > it.y
        ) {
          score += COLLECTIBLE_POINTS;
          updateScoreHud(true);
          spawnPixelBurst(it.x + it.w / 2, it.y + it.h / 2, COLORS.redCore, 7);
          floatingTexts.push({
            x: it.x + it.w / 2,
            y: it.y,
            text: `+${COLLECTIBLE_POINTS}`,
            life: 0.55,
            maxLife: 0.55,
          });
          items.splice(i, 1);
          continue;
        }
      } else {
        // Check black obstacle collision
        const ox1 = it.x + 2;
        const oy1 = it.y + 2;
        const ox2 = it.x + it.w - 2;
        const oy2 = it.y + it.h - 2;

        if (pObsX1 < ox2 && pObsX2 > ox1 && pObsY1 < oy2 && pObsY2 > oy1) {
          spawnPixelBurst(player.x + player.w / 2, player.y + player.h / 2, COLORS.obstacleFill, 8);
          triggerGameOver();
          return;
        }
      }

      // Remove items that fell past the floor
      if (it.y > floorY + 8) {
        items.splice(i, 1);
      }
    }

    updateFx(dt);
  }

  function updateFx(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 150 * dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.life -= dt;
      ft.y -= 28 * dt;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }
  }

  function drawArena() {
    ctx.clearRect(0, 0, worldW, worldH);

    // Subtle minimal pixel grid dots (clean & low-noise so sprites pop)
    ctx.fillStyle = COLORS.gridDot;
    for (let y = 18; y < floorY - 8; y += 22) {
      for (let x = 16; x < worldW - 8; x += 22) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    // Crisp retro arcade floor strip
    ctx.fillStyle = COLORS.floorBg;
    ctx.fillRect(0, floorY, worldW, worldH - floorY);

    ctx.fillStyle = COLORS.floorLine;
    ctx.fillRect(0, Math.round(floorY), worldW, 1.5);

    // Subtle pixel floor bricks
    ctx.fillStyle = COLORS.floorTile;
    for (let x = 8; x < worldW; x += 24) {
      ctx.fillRect(x, Math.round(floorY) + 5, 10, 2);
      ctx.fillRect(x + 12, Math.round(floorY) + 10, 8, 2);
    }
  }

  function drawItems() {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const x = Math.round(it.x);
      const y = Math.round(it.y);
      const w = Math.round(it.w);
      const h = Math.round(it.h);

      if (it.kind === "obstacle") {
        // Chunky pixel-art black obstacle block with crisp arcade bevel
        ctx.fillStyle = COLORS.obstacleBorder;
        ctx.fillRect(x, y, w, h);

        ctx.fillStyle = COLORS.obstacleFill;
        ctx.fillRect(x + 1.5, y + 1.5, w - 3, h - 3);

        // Top-left retro pixel highlight
        ctx.fillStyle = COLORS.obstacleHighlight;
        ctx.fillRect(x + 2, y + 2, w - 5, 2);
        ctx.fillRect(x + 2, y + 2, 2, h - 5);

        // Subtle inner hazard pixel mark
        ctx.fillStyle = "#52525b";
        const cx = Math.round(x + w / 2);
        const cy = Math.round(y + h / 2);
        ctx.fillRect(cx - 2, cy - 2, 1.5, 1.5);
        ctx.fillRect(cx + 0.5, cy + 0.5, 1.5, 1.5);
        ctx.fillRect(cx + 0.5, cy - 2, 1.5, 1.5);
        ctx.fillRect(cx - 2, cy + 0.5, 1.5, 1.5);
      } else {
        // Vibrant pixel-art red collectible cube/gem with pulse glow
        const pulse = prefersReducedMotion ? 0 : Math.sin(it.phase) * 1.2;

        // Soft pulsing red aura so collectibles stand out immediately
        ctx.fillStyle = COLORS.redGlow;
        ctx.fillRect(x - 2 - pulse * 0.5, y - 2 - pulse * 0.5, w + 4 + pulse, h + 4 + pulse);

        // Crisp dark-red pixel outline (chamfered pixel gem look)
        ctx.fillStyle = COLORS.redOutline;
        ctx.fillRect(x + 2, y, w - 4, h);
        ctx.fillRect(x, y + 2, w, h - 4);

        // Vibrant red body
        ctx.fillStyle = COLORS.redFill;
        ctx.fillRect(x + 2, y + 1.5, w - 4, h - 3);
        ctx.fillRect(x + 1.5, y + 2, w - 3, h - 4);

        // Bright inner red core
        ctx.fillStyle = COLORS.redCore;
        ctx.fillRect(x + 3.5, y + 3.5, w - 7, h - 7);

        // Crisp pixel specular glint
        ctx.fillStyle = COLORS.redGlint;
        ctx.fillRect(x + 3.5, y + 3, 3.5, 2);
        ctx.fillRect(x + 3.5, y + 5, 2, 2);
      }
    }
  }

  function drawPlayer() {
    const cx = player.x + player.w / 2;
    const isRunning = state === "playing" && player.movingDir !== 0;

    // Gentle non-distorting movement bounce
    let hopY = 0;
    let tilt = 0;
    if (isRunning && !prefersReducedMotion) {
      hopY = -Math.abs(Math.sin(player.runPhase)) * 2.4;
      tilt = player.facing * Math.sin(player.runPhase) * 0.045;
    } else if (state === "ready" && !prefersReducedMotion) {
      hopY = Math.sin(idleTime * 3.4) * 0.7;
    }

    // Ground shadow directly beneath boots
    const shadowScale = 1 + hopY * 0.04;
    ctx.fillStyle = COLORS.shadow;
    ctx.beginPath();
    ctx.ellipse(cx, floorY + 0.5, 10.5 * shadowScale, 2.3 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Brief arcade blink feedback on Game Over
    if (state === "gameover" && gameOverBlinkTime > 0) {
      if (Math.floor(gameOverBlinkTime * 16) % 2 === 0) {
        ctx.globalAlpha = 0.35;
      }
    }

    ctx.save();
    ctx.translate(cx, player.y + player.h + hopY);
    if (tilt !== 0) ctx.rotate(tilt);
    ctx.scale(player.facing, 1);

    ctx.imageSmoothingEnabled = false;
    if (spriteLoaded) {
      ctx.drawImage(playerSprite, -player.w / 2, -player.h, player.w, player.h);
    } else {
      // Instant pixel fallback only for the brief moment before image decodes
      ctx.fillStyle = COLORS.redFill;
      ctx.fillRect(-player.w / 2 + 4, -player.h + 2, player.w - 8, player.h - 4);
    }

    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawFx() {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;

    if (floatingTexts.length > 0) {
      ctx.font = "800 10px SVN-Gilroy, system-ui, sans-serif";
      ctx.textAlign = "center";
      for (let i = 0; i < floatingTexts.length; i++) {
        const ft = floatingTexts[i];
        ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(ft.text, Math.round(ft.x) + 0.8, Math.round(ft.y) + 0.8);
        ctx.fillStyle = COLORS.redFill;
        ctx.fillText(ft.text, Math.round(ft.x), Math.round(ft.y));
      }
      ctx.globalAlpha = 1;
    }
  }

  function render() {
    ctx.save();
    let shakeX = 0;
    let shakeY = 0;
    if (shakeTime > 0 && !prefersReducedMotion) {
      const amp = (shakeTime / 0.28) * 3.5;
      shakeX = (Math.random() - 0.5) * 2 * amp;
      shakeY = (Math.random() - 0.5) * 2 * amp;
    }
    ctx.setTransform(
      dpr * worldScale,
      0,
      0,
      dpr * worldScale,
      shakeX * dpr * worldScale,
      shakeY * dpr * worldScale
    );

    drawArena();
    drawItems();
    drawPlayer();
    drawFx();

    ctx.restore();
  }

  function frame(timestamp) {
    rafId = null;
    if (document.hidden || isModalOpen()) return;

    if (!lastFrameTime) lastFrameTime = timestamp;
    const rawDt = (timestamp - lastFrameTime) / 1000;
    lastFrameTime = timestamp;
    const dt = Math.min(Math.max(rawDt, 0), 0.05);

    update(dt);
    render();

    const needsLoop =
      state === "playing" ||
      (state === "ready" && !prefersReducedMotion) ||
      (state === "gameover" &&
        (shakeTime > 0 || gameOverBlinkTime > 0 || particles.length > 0 || floatingTexts.length > 0));

    if (needsLoop) {
      rafId = window.requestAnimationFrame(frame);
    }
  }

  function ensureLoop() {
    if (rafId !== null || document.hidden || isModalOpen()) return;
    lastFrameTime = 0;
    rafId = window.requestAnimationFrame(frame);
  }

  function stopLoop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastFrameTime = 0;
  }

  // ---- Keyboard Controls (Capture Phase prevents carousel arrow hijacking while playing) ----
  function getKeyDirection(e) {
    if (e.code === "ArrowLeft" || e.key === "ArrowLeft" || e.code === "KeyA" || e.key === "a" || e.key === "A") {
      return -1;
    }
    if (e.code === "ArrowRight" || e.key === "ArrowRight" || e.code === "KeyD" || e.key === "d" || e.key === "D") {
      return 1;
    }
    return 0;
  }

  function isEditableTarget(target) {
    if (!target) return false;
    return (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable
    );
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isModalOpen() || isEditableTarget(e.target)) return;

      const dir = getKeyDirection(e);
      const isStartKey = e.code === "Space" || e.key === " " || e.code === "Enter" || e.key === "Enter";
      const isPauseKey = e.code === "KeyP" || e.key === "p" || e.key === "P" || e.key === "Escape";

      if (isPauseKey && (state === "playing" || state === "paused")) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (state === "playing") pauseGame(false);
        else resumeGame();
        return;
      }

      if (dir !== 0) {
        if (state === "ready") {
          // Start immediately on movement key and begin moving in that direction
          e.preventDefault();
          e.stopPropagation();
          if (dir === -1) keyState.left = true;
          else keyState.right = true;
          keyState.lastDir = dir;
          startGame();
          return;
        }
        if (state === "playing") {
          e.preventDefault();
          e.stopPropagation();
          if (dir === -1) keyState.left = true;
          else keyState.right = true;
          keyState.lastDir = dir;
          return;
        }
        if (state === "paused" && card.contains(document.activeElement)) {
          e.preventDefault();
          e.stopPropagation();
          if (dir === -1) keyState.left = true;
          else keyState.right = true;
          keyState.lastDir = dir;
          resumeGame();
          return;
        }
      }

      if (isStartKey) {
        if (e.target && e.target.tagName === "A") return;
        // Let non-game portfolio buttons keep normal Enter behavior when not actively playing
        if (
          e.key === "Enter" &&
          e.target &&
          e.target.tagName === "BUTTON" &&
          !card.contains(e.target)
        ) {
          return;
        }

        if (state === "ready") {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) startGame();
        } else if (state === "paused") {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) resumeGame();
        } else if (state === "gameover") {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat && performance.now() - gameOverAt >= GAMEOVER_LOCKOUT_MS) {
            startGame();
          }
        } else if (state === "playing" && (e.code === "Space" || e.key === " ")) {
          e.preventDefault();
        }
      }
    },
    { capture: true }
  );

  window.addEventListener("keyup", (e) => {
    const dir = getKeyDirection(e);
    if (dir === -1) {
      keyState.left = false;
      if (keyState.right) keyState.lastDir = 1;
    } else if (dir === 1) {
      keyState.right = false;
      if (keyState.left) keyState.lastDir = -1;
    }
  });

  // ---- Mouse & Touch Hold Controls (Left Half / Right Half of Stage) ----
  function getPointerSide(clientX) {
    const rect = stage.getBoundingClientRect();
    const relX = clientX - rect.left;
    return relX < rect.width / 2 ? -1 : 1;
  }

  stage.addEventListener("pointerdown", (e) => {
    if (isModalOpen()) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest("button")) return;

    if (card.focus) {
      try {
        card.focus({ preventScroll: true });
      } catch (err) {
        card.focus();
      }
    }

    const dir = getPointerSide(e.clientX);

    if (state === "ready") {
      startGame();
      activePointers.set(e.pointerId, dir);
      updateZoneIndicators(dir);
    } else if (state === "playing") {
      activePointers.set(e.pointerId, dir);
      updateZoneIndicators(dir);
    } else if (state === "paused") {
      resumeGame();
      activePointers.set(e.pointerId, dir);
      updateZoneIndicators(dir);
    } else if (state === "gameover") {
      if (performance.now() - gameOverAt >= GAMEOVER_LOCKOUT_MS) {
        startGame();
      }
      return;
    }

    if (stage.setPointerCapture) {
      try {
        stage.setPointerCapture(e.pointerId);
      } catch (err) {
        // Ignore capture failures on synthetic events
      }
    }
  });

  stage.addEventListener("pointermove", (e) => {
    if (!activePointers.has(e.pointerId)) return;
    const dir = getPointerSide(e.clientX);
    activePointers.set(e.pointerId, dir);
    updateZoneIndicators(dir);
  });

  function releasePointer(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    let remainingDir = 0;
    for (const dir of activePointers.values()) {
      remainingDir = dir;
    }
    updateZoneIndicators(remainingDir);
  }

  stage.addEventListener("pointerup", releasePointer);
  stage.addEventListener("pointercancel", releasePointer);
  window.addEventListener("pointerup", releasePointer);
  window.addEventListener("pointercancel", releasePointer);
  window.addEventListener("blur", clearAllInputs);

  // ---- UI Buttons ----
  if (startBtn) {
    startBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      startGame();
    });
  }

  if (resumeBtn) {
    resumeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      resumeGame();
    });
  }

  if (restartBtn) {
    restartBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      startGame();
    });
  }

  if (pauseBtn) {
    pauseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (state === "playing") pauseGame(false);
      else if (state === "paused") resumeGame();
    });
  }

  // Pause cleanly when switching tabs; resume on return if paused by visibility
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearAllInputs();
      if (state === "playing") {
        pauseGame(true);
      } else {
        stopLoop();
      }
    } else {
      if (state === "paused" && pausedByVisibility && !isModalOpen()) {
        resumeGame();
      } else if (state === "ready" && !prefersReducedMotion) {
        ensureLoop();
      }
    }
  });

  // Pause automatically (and stop idle 60fps canvas redraws) when project detail modal is open
  if (typeof MutationObserver !== "undefined") {
    const bodyObserver = new MutationObserver(() => {
      if (isModalOpen()) {
        if (state === "playing") {
          pauseGame(false);
        } else {
          stopLoop();
        }
      } else if (state === "ready" && !prefersReducedMotion && !document.hidden) {
        ensureLoop();
      }
    });
    bodyObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  // Respect dynamic prefers-reduced-motion changes
  if (motionQuery) {
    const onMotionChange = (evt) => {
      prefersReducedMotion = Boolean(evt.matches);
      if (state === "ready") {
        if (prefersReducedMotion) {
          stopLoop();
          render();
        } else {
          ensureLoop();
        }
      }
    };
    if (motionQuery.addEventListener) {
      motionQuery.addEventListener("change", onMotionChange);
    } else if (motionQuery.addListener) {
      motionQuery.addListener(onMotionChange);
    }
  }

  // Responsive canvas sizing
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => resizeCanvas());
    ro.observe(stage);
  }
  window.addEventListener("resize", resizeCanvas);

  // Initial boot (stays in Ready state; never auto-starts)
  resizeCanvas();
  resetRun();
  setState("ready");
  playerSprite.src = SPRITE_SRC;
  render();
  if (!prefersReducedMotion) {
    ensureLoop();
  }
})();
