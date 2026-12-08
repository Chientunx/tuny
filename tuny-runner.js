/* ==========================================================================
   TUNY RUNNER — Endless Runner Mini-Game
   Self-contained vanilla Canvas engine harmonized with TUNY Portfolio.
   Controls: Space, ArrowUp, Click, Tap. Zero external dependencies.
   ========================================================================== */
(function initTunyRunner() {
  "use strict";

  const card = document.getElementById("tunyRunnerCard");
  const stage = document.getElementById("tunyRunnerStage");
  const canvas = document.getElementById("tunyRunnerCanvas");
  if (!card || !stage || !canvas) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const scoreEl = document.getElementById("tunyRunnerScore");
  const hiWrapEl = document.getElementById("tunyRunnerHi");
  const hiValEl = document.getElementById("tunyRunnerHiValue");
  const statusEl = document.getElementById("tunyRunnerStatus");
  const readyOverlay = document.getElementById("tunyRunnerReadyOverlay");
  const pauseOverlay = document.getElementById("tunyRunnerPauseOverlay");
  const gameOverOverlay = document.getElementById("tunyRunnerGameOverOverlay");
  const finalScoreEl = document.getElementById("tunyRunnerFinalScore");
  const restartBtn = document.getElementById("tunyRunnerRestartBtn");

  // Palette synchronized with TUNY portfolio
  const COLORS = {
    ink: "#1e1917",
    inkSoft: "rgba(30, 25, 23, 0.72)",
    blue: "#3f72ff",
    blueLight: "#87a5f7",
    blueTint: "rgba(63, 114, 255, 0.14)",
    gridLine: "rgba(63, 114, 255, 0.055)",
    cloudFill: "rgba(255, 255, 255, 0.85)",
    cloudStroke: "rgba(135, 165, 247, 0.38)",
    groundLine: "rgba(30, 25, 23, 0.24)",
    groundTick: "rgba(30, 25, 23, 0.16)",
    groundDot: "rgba(63, 114, 255, 0.22)",
    accent: "#e85d3f",
    white: "#ffffff",
    shadow: "rgba(35, 55, 95, 0.13)",
  };

  // Logical reference bounds (uniform aspect scaling prevents distortion)
  const MIN_LOGICAL_W = 290;
  const MIN_LOGICAL_H = 165;
  const GROUND_OFFSET = 26;

  // Physics constants (logical units / second)
  const PLAYER_W = 24;
  const PLAYER_H = 28;
  const PLAYER_X = 34;
  const JUMP_VY = -475;
  const GRAVITY = 1380;
  const JUMP_BUFFER_SEC = 0.12;
  const GAMEOVER_LOCKOUT_MS = 260;

  // Reduced motion preference
  const motionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  let prefersReducedMotion = Boolean(motionQuery && motionQuery.matches);

  // Viewport & Canvas state
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let stageW = 300;
  let stageH = 170;
  let worldW = MIN_LOGICAL_W;
  let worldH = MIN_LOGICAL_H;
  let worldScale = 1;
  let groundY = worldH - GROUND_OFFSET;

  // Game state
  let state = "ready"; // 'ready' | 'playing' | 'paused' | 'gameover'
  let rafId = null;
  let lastFrameTime = 0;
  let elapsedIdle = 0;
  let pausedByVisibility = false;
  let gameOverAt = 0;

  // Score & speed
  let distanceScore = 0;
  let displayScore = 0;
  let bestScore = 0;
  let lastMilestone = 0;
  let speed = 172;
  let groundScroll = 0;
  let gridScroll = 0;
  let hitFlash = 0;

  // Player state
  const player = {
    x: PLAYER_X,
    y: 0,
    vy: 0,
    w: PLAYER_W,
    h: PLAYER_H,
    grounded: true,
    runPhase: 0,
    squashX: 1,
    squashY: 1,
    jumpBuffer: 0,
    blinkTimer: 2.2,
    isBlinking: false,
  };

  // Dynamic entities
  let obstacles = [];
  let nextObstacleDist = 140;
  let particles = [];
  let clouds = [];

  function formatScore(val) {
    return String(Math.floor(val)).padStart(4, "0");
  }

  function isModalOpen() {
    return document.body.classList.contains("modal-open");
  }

  function getBaseSpeed() {
    return prefersReducedMotion ? 148 : 172;
  }

  function getMaxSpeed() {
    return prefersReducedMotion ? 245 : 325;
  }

  // Initialize decorative minimalist clouds
  function seedClouds() {
    clouds = [
      { x: worldW * 0.24, y: Math.max(22, groundY * 0.24), w: 34, h: 11, speed: 12 },
      { x: worldW * 0.62, y: Math.max(32, groundY * 0.38), w: 26, h: 9, speed: 9 },
      { x: worldW * 0.9, y: Math.max(18, groundY * 0.2), w: 40, h: 12, speed: 14 },
    ];
  }

  function updateHudScore(val) {
    const rounded = Math.floor(val);
    if (rounded === displayScore) return;
    displayScore = rounded;
    if (scoreEl) {
      scoreEl.textContent = formatScore(displayScore);
    }

    const milestone = Math.floor(displayScore / 100);
    if (milestone > lastMilestone && milestone > 0) {
      lastMilestone = milestone;
      if (scoreEl && !prefersReducedMotion) {
        scoreEl.classList.add("is-milestone");
        window.setTimeout(() => {
          scoreEl.classList.remove("is-milestone");
        }, 420);
      }
    }
  }

  function updateBestScore(val) {
    const rounded = Math.floor(val);
    if (rounded <= bestScore) return;
    bestScore = rounded;
    if (hiValEl) hiValEl.textContent = formatScore(bestScore);
    if (hiWrapEl && bestScore > 0) hiWrapEl.hidden = false;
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

    if (statusEl) {
      const labelMap = {
        ready: "READY",
        playing: "PLAYING",
        paused: "PAUSED",
        gameover: "OVER",
      };
      statusEl.textContent = labelMap[nextState] || "READY";
    }

    if (nextState === "gameover" && finalScoreEl) {
      finalScoreEl.textContent = formatScore(displayScore);
    }
  }

  function resizeCanvas() {
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    dpr = Math.min(window.devicePixelRatio || 1, 2);
    stageW = rect.width;
    stageH = rect.height;

    canvas.width = Math.max(1, Math.round(stageW * dpr));
    canvas.height = Math.max(1, Math.round(stageH * dpr));

    const prevGroundY = groundY;
    worldScale = Math.min(stageW / MIN_LOGICAL_W, stageH / MIN_LOGICAL_H);
    worldW = stageW / worldScale;
    worldH = stageH / worldScale;
    groundY = worldH - GROUND_OFFSET;

    // Preserve player elevation relative to ground across resizes
    if (player.grounded || prevGroundY <= 0) {
      player.y = groundY - player.h;
    } else {
      const elevation = Math.max(0, prevGroundY - player.h - player.y);
      player.y = groundY - player.h - elevation;
    }

    if (clouds.length === 0) {
      seedClouds();
    } else {
      clouds.forEach((c, idx) => {
        c.y = Math.max(18, Math.min(groundY - 70, 22 + idx * 14));
      });
    }

    render();
  }

  function spawnDust(x, y, count) {
    if (prefersReducedMotion) return;
    for (let i = 0; i < count; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y - Math.random() * 2,
        vx: -25 - Math.random() * 55,
        vy: -18 - Math.random() * 42,
        r: 1.4 + Math.random() * 1.8,
        life: 0.28 + Math.random() * 0.16,
        maxLife: 0.44,
      });
    }
  }

  function executeJump() {
    player.vy = JUMP_VY;
    player.grounded = false;
    player.jumpBuffer = 0;
    if (!prefersReducedMotion) {
      player.squashX = 0.86;
      player.squashY = 1.15;
      spawnDust(player.x + player.w * 0.35, groundY, 4);
    }
  }

  function requestJump() {
    if (player.grounded) {
      executeJump();
    } else {
      // Buffer jump input shortly before landing for crisp responsiveness
      player.jumpBuffer = JUMP_BUFFER_SEC;
    }
  }

  function resetRunState() {
    distanceScore = 0;
    displayScore = -1; // force HUD refresh to 0000
    updateHudScore(0);
    lastMilestone = 0;
    speed = getBaseSpeed();
    groundScroll = 0;
    gridScroll = 0;
    hitFlash = 0;

    player.y = groundY - player.h;
    player.vy = 0;
    player.grounded = true;
    player.runPhase = 0;
    player.squashX = 1;
    player.squashY = 1;
    player.jumpBuffer = 0;

    obstacles = [];
    particles = [];
    nextObstacleDist = Math.max(135, worldW * 0.55);
  }

  function startGame(withJump) {
    resetRunState();
    pausedByVisibility = false;
    setState("playing");
    if (withJump) {
      executeJump();
    }
    ensureLoop();
  }

  function pauseGame(byVisibility) {
    if (state !== "playing") return;
    pausedByVisibility = Boolean(byVisibility);
    setState("paused");
    stopLoop();
    render();
  }

  function resumeGame(withJump) {
    if (state !== "paused") return;
    pausedByVisibility = false;
    setState("playing");
    if (withJump) {
      requestJump();
    }
    ensureLoop();
  }

  function triggerGameOver() {
    updateBestScore(displayScore);
    gameOverAt = performance.now();
    hitFlash = prefersReducedMotion ? 0 : 1;
    setState("gameover");
    render();
  }

  // Spawn clean, design-themed geometric obstacles
  function spawnObstacle() {
    const roll = Math.random();
    let type = "pillar";

    if (displayScore >= 150 && roll > 0.78) {
      type = "drone";
    } else if (displayScore >= 60 && roll > 0.52) {
      type = "double";
    } else if (roll > 0.34) {
      type = "card";
    }

    if (type === "pillar") {
      const h = 25 + Math.floor(Math.random() * 10);
      obstacles.push({
        type,
        x: worldW + 14,
        y: groundY - h,
        w: 14,
        h,
      });
    } else if (type === "card") {
      const w = 25;
      const h = 22;
      obstacles.push({
        type,
        x: worldW + 14,
        y: groundY - h,
        w,
        h,
      });
    } else if (type === "double") {
      const h = 24 + Math.floor(Math.random() * 6);
      obstacles.push({
        type,
        x: worldW + 14,
        y: groundY - h,
        w: 26,
        h,
      });
    } else {
      // Hovering cursor-chip positioned low enough to jump cleanly over
      const w = 20;
      const h = 14;
      const hoverHeight = 14 + Math.floor(Math.random() * 8);
      obstacles.push({
        type,
        x: worldW + 14,
        y: groundY - h - hoverHeight,
        w,
        h,
        phase: Math.random() * Math.PI * 2,
      });
    }

    // Safe jumpable spacing scaled to current speed
    const minGap = Math.max(118, speed * 0.68);
    const variance = Math.max(65, 115 - (speed - getBaseSpeed()) * 0.18);
    nextObstacleDist = minGap + Math.random() * variance;
  }

  function checkCollisions() {
    // Forgiving inner hitbox for fair Chrome-Dino-like feel
    const px1 = player.x + 4;
    const py1 = player.y + 3;
    const px2 = player.x + player.w - 4;
    const py2 = player.y + player.h - 2;

    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const ox1 = o.x + 2;
      const oy1 = o.y + 2;
      const ox2 = o.x + o.w - 2;
      const oy2 = o.y + o.h - 1;

      if (px1 < ox2 && px2 > ox1 && py1 < oy2 && py2 > oy1) {
        return true;
      }
    }
    return false;
  }

  function update(dt) {
    // Subtle idle blink & cloud drift
    elapsedIdle += dt;
    player.blinkTimer -= dt;
    if (player.blinkTimer <= 0) {
      player.isBlinking = !player.isBlinking;
      player.blinkTimer = player.isBlinking ? 0.12 : 2.1 + Math.random() * 2.4;
    }

    if (state === "ready") {
      if (!prefersReducedMotion) {
        for (let i = 0; i < clouds.length; i++) {
          const c = clouds[i];
          c.x -= c.speed * 0.4 * dt;
          if (c.x + c.w < -10) {
            c.x = worldW + 12 + Math.random() * 30;
          }
        }
      }
      return;
    }

    if (state === "gameover") {
      if (hitFlash > 0) {
        hitFlash = Math.max(0, hitFlash - dt * 4);
      }
      return;
    }

    if (state !== "playing") return;

    // Gradually ramp speed with score
    const baseSpeed = getBaseSpeed();
    const maxSpeed = getMaxSpeed();
    speed = Math.min(maxSpeed, baseSpeed + distanceScore * 0.42);

    // Score increments steadily with distance survived
    distanceScore += dt * (speed / 15.5);
    updateHudScore(distanceScore);

    // Parallax scrolling
    groundScroll = (groundScroll + speed * dt) % 40;
    gridScroll = (gridScroll + speed * 0.25 * dt) % 24;

    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.x -= (c.speed + speed * 0.08) * dt;
      if (c.x + c.w < -12) {
        c.x = worldW + 14 + Math.random() * 45;
        c.y = Math.max(16, Math.min(groundY - 68, 18 + Math.random() * Math.max(24, groundY - 96)));
      }
    }

    // Jump buffer countdown
    if (player.jumpBuffer > 0) {
      player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
    }

    // Player vertical physics
    if (!player.grounded) {
      player.vy += GRAVITY * dt;
      player.y += player.vy * dt;

      if (player.y >= groundY - player.h) {
        player.y = groundY - player.h;
        player.vy = 0;
        player.grounded = true;
        if (!prefersReducedMotion) {
          player.squashX = 1.14;
          player.squashY = 0.88;
          spawnDust(player.x + player.w * 0.45, groundY, 3);
        }
        if (player.jumpBuffer > 0) {
          executeJump();
        }
      }
    } else {
      player.runPhase += dt * (speed * 0.075);
    }

    // Smooth squash/stretch spring recovery
    player.squashX += (1 - player.squashX) * Math.min(1, dt * 14);
    player.squashY += (1 - player.squashY) * Math.min(1, dt * 14);

    // Obstacles movement & spawning
    nextObstacleDist -= speed * dt;
    if (nextObstacleDist <= 0) {
      spawnObstacle();
    }

    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      o.x -= speed * dt;
      if (o.type === "drone" && !prefersReducedMotion) {
        o.phase += dt * 5;
      }
      if (o.x + o.w < -20) {
        obstacles.splice(i, 1);
      }
    }

    // Dust particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
      }
    }

    // Collision check
    if (checkCollisions()) {
      triggerGameOver();
    }
  }

  // Helper for rounded rectangles
  function drawRoundedRect(x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawBackground() {
    ctx.clearRect(0, 0, worldW, worldH);

    // Subtle Figma-inspired blueprint dot/line grid
    ctx.strokeStyle = COLORS.gridLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const step = 24;
    for (let x = -gridScroll; x < worldW; x += step) {
      const sx = Math.round(x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, groundY);
    }
    for (let y = groundY - step; y > 0; y -= step) {
      const sy = Math.round(y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(worldW, sy);
    }
    ctx.stroke();

    // Minimal floating UI pill clouds
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      ctx.save();
      drawRoundedRect(c.x, c.y, c.w, c.h, c.h / 2);
      ctx.fillStyle = COLORS.cloudFill;
      ctx.fill();
      ctx.strokeStyle = COLORS.cloudStroke;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Tiny blue UI dot inside cloud pill
      ctx.fillStyle = "rgba(63, 114, 255, 0.35)";
      ctx.beginPath();
      ctx.arc(c.x + 6, c.y + c.h / 2, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawGround() {
    const y = Math.round(groundY) + 0.5;

    // Crisp horizon baseline
    ctx.strokeStyle = COLORS.groundLine;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(worldW, y);
    ctx.stroke();

    // Design ruler tick marks scrolling below baseline
    ctx.strokeStyle = COLORS.groundTick;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -groundScroll; x < worldW + 40; x += 10) {
      const sx = Math.round(x) + 0.5;
      const isMajor = Math.abs(Math.round((x + groundScroll) / 10)) % 4 === 0;
      ctx.moveTo(sx, y + 1);
      ctx.lineTo(sx, y + (isMajor ? 6 : 3.2));
    }
    ctx.stroke();

    // Subtle secondary texture dots
    ctx.fillStyle = COLORS.groundDot;
    for (let x = -(groundScroll * 1.4) % 56; x < worldW; x += 56) {
      ctx.fillRect(Math.round(x + 12), y + 10, 4, 1.5);
      ctx.fillRect(Math.round(x + 34), y + 14, 2.5, 1.5);
    }
  }

  function drawObstacles() {
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      ctx.save();

      if (o.type === "pillar") {
        // Dark design monolith with accent cap
        drawRoundedRect(o.x, o.y, o.w, o.h, 4);
        ctx.fillStyle = COLORS.ink;
        ctx.fill();

        // Warm vermilion accent top bar
        drawRoundedRect(o.x + 2, o.y + 3, o.w - 4, 4, 2);
        ctx.fillStyle = COLORS.accent;
        ctx.fill();

        // Subtle inner vertical highlight
        ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
        ctx.fillRect(o.x + 3.5, o.y + 10, 2, Math.max(4, o.h - 14));
      } else if (o.type === "card") {
        // Minimal UI wireframe card obstacle
        drawRoundedRect(o.x, o.y, o.w, o.h, 5);
        ctx.fillStyle = COLORS.white;
        ctx.fill();
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Mini header dots & blue wireframe bars
        ctx.fillStyle = COLORS.accent;
        ctx.beginPath();
        ctx.arc(o.x + 5.5, o.y + 5.5, 2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = COLORS.blue;
        drawRoundedRect(o.x + 10, o.y + 4, o.w - 14, 3, 1.5);
        ctx.fill();

        ctx.fillStyle = "rgba(30, 25, 23, 0.16)";
        drawRoundedRect(o.x + 4, o.y + 11, o.w - 8, 2.5, 1);
        ctx.fill();
        drawRoundedRect(o.x + 4, o.y + 15.5, o.w - 12, 2.5, 1);
        ctx.fill();
      } else if (o.type === "double") {
        // Twin geometric pillars
        const gap = 4;
        const singleW = (o.w - gap) / 2;
        const leftH = o.h;
        const rightH = Math.max(18, o.h - 6);

        drawRoundedRect(o.x, o.y, singleW, leftH, 3.5);
        ctx.fillStyle = COLORS.ink;
        ctx.fill();
        ctx.fillStyle = COLORS.accent;
        ctx.fillRect(o.x + 2, o.y + 3, singleW - 4, 3);

        drawRoundedRect(o.x + singleW + gap, groundY - rightH, singleW, rightH, 3.5);
        ctx.fillStyle = COLORS.ink;
        ctx.fill();
        ctx.fillStyle = COLORS.blue;
        ctx.fillRect(o.x + singleW + gap + 2, groundY - rightH + 3, singleW - 4, 3);
      } else if (o.type === "drone") {
        // Floating hover-chip obstacle
        const bob = prefersReducedMotion ? 0 : Math.sin(o.phase || 0) * 1.8;
        const dy = o.y + bob;

        // Faint ground shadow under drone
        ctx.fillStyle = COLORS.shadow;
        ctx.beginPath();
        ctx.ellipse(o.x + o.w / 2, groundY - 0.5, o.w * 0.36, 2, 0, 0, Math.PI * 2);
        ctx.fill();

        drawRoundedRect(o.x, dy, o.w, o.h, 6);
        ctx.fillStyle = COLORS.ink;
        ctx.fill();

        // Accent core indicator
        ctx.fillStyle = COLORS.accent;
        ctx.beginPath();
        ctx.arc(o.x + 6, dy + o.h / 2, 2.4, 0, Math.PI * 2);
        ctx.fill();

        // Mini blue wing stripe
        ctx.fillStyle = COLORS.blueLight;
        drawRoundedRect(o.x + 11, dy + o.h / 2 - 1.5, 6, 3, 1.5);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  function drawParticles() {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const alpha = Math.max(0, p.life / p.maxLife) * 0.45;
      ctx.fillStyle = `rgba(63, 114, 255, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Draw the TUNY Design Mascot (minimalist geometric character echoing Logo.svg)
  function drawPlayer() {
    const cx = player.x + player.w / 2;
    const bottomY = player.y + player.h;
    const heightAboveGround = Math.max(0, groundY - bottomY);

    // Dynamic ground shadow
    const shadowRatio = Math.max(0.35, 1 - heightAboveGround / 110);
    ctx.fillStyle = COLORS.shadow;
    ctx.beginPath();
    ctx.ellipse(cx, groundY - 0.5, (player.w * 0.46) * shadowRatio, 2.5 * shadowRatio, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle idle breathing bob
    const idleBob =
      state === "ready" && !prefersReducedMotion
        ? Math.sin(elapsedIdle * 3.2) * 1.1
        : 0;

    ctx.save();
    ctx.translate(cx, bottomY + idleBob);
    ctx.scale(player.squashX, player.squashY);

    // Slight forward lean while running, crisp upward pitch when jumping
    if (state === "playing") {
      if (!player.grounded) {
        const tilt = Math.max(-0.14, Math.min(0.12, player.vy * 0.00024));
        ctx.rotate(tilt);
      } else if (!prefersReducedMotion) {
        ctx.rotate(0.035);
      }
    }

    const halfW = player.w / 2;
    const bodyW = player.w;
    const bodyH = 21;
    const legH = 7;

    // Animated legs
    let leftLegY = -legH;
    let rightLegY = -legH;
    let leftLegX = -5.5;
    let rightLegX = 1.5;

    if (state === "playing" && player.grounded) {
      const swing = Math.sin(player.runPhase * 2.2);
      leftLegY = -legH - Math.max(0, swing) * 3.4;
      rightLegY = -legH - Math.max(0, -swing) * 3.4;
      leftLegX = -5.5 + swing * 1.8;
      rightLegX = 1.5 - swing * 1.8;
    } else if (!player.grounded) {
      // Tucked jump stance
      leftLegY = -legH - 2.2;
      rightLegY = -legH - 1.2;
      leftLegX = -6;
      rightLegX = 2;
    }

    // Draw legs
    ctx.fillStyle = COLORS.ink;
    drawRoundedRect(leftLegX, leftLegY, 4.2, legH, 2);
    ctx.fill();
    drawRoundedRect(rightLegX, rightLegY, 4.2, legH, 2);
    ctx.fill();

    // Blue shoe tips (TUNY accent)
    ctx.fillStyle = COLORS.blue;
    ctx.fillRect(leftLegX + 1.5, leftLegY + legH - 2, 3, 2);
    ctx.fillRect(rightLegX + 1.5, rightLegY + legH - 2, 3, 2);

    // Main mascot body (clean rounded geometric shell)
    const bodyTop = -player.h;
    drawRoundedRect(-halfW, bodyTop, bodyW, bodyH, 7);
    ctx.fillStyle = COLORS.ink;
    ctx.fill();

    // Signature TUNY diagonal blue crown/crest accent (inspired by Logo.svg)
    const grad = ctx.createLinearGradient(-halfW, bodyTop, halfW, bodyTop + 9);
    grad.addColorStop(0, COLORS.blue);
    grad.addColorStop(1, COLORS.blueLight);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-halfW + 6, bodyTop);
    ctx.lineTo(halfW - 4, bodyTop);
    ctx.quadraticCurveTo(halfW, bodyTop, halfW, bodyTop + 4);
    ctx.lineTo(halfW, bodyTop + 6);
    ctx.lineTo(-halfW + 1, bodyTop + 6);
    ctx.closePath();
    ctx.fill();

    // Little geometric ear/antenna notch on top-left (echoes TUNY's chamfer)
    ctx.fillStyle = COLORS.blue;
    drawRoundedRect(-halfW + 3, bodyTop - 3, 7, 3.5, 1.5);
    ctx.fill();

    // Expressive minimalist eyes (shifted slightly right = forward facing)
    const eyeY = bodyTop + 11.5;
    const eyeLeftX = -1.5;
    const eyeRightX = 5.5;

    if (state === "gameover") {
      // Crisp "x x" eyes on collision
      ctx.strokeStyle = COLORS.white;
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      [eyeLeftX, eyeRightX].forEach((ex) => {
        ctx.beginPath();
        ctx.moveTo(ex - 2, eyeY - 2);
        ctx.lineTo(ex + 2, eyeY + 2);
        ctx.moveTo(ex + 2, eyeY - 2);
        ctx.lineTo(ex - 2, eyeY + 2);
        ctx.stroke();
      });
    } else if (player.isBlinking && state === "ready") {
      // Gentle blink
      ctx.strokeStyle = COLORS.white;
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      [eyeLeftX, eyeRightX].forEach((ex) => {
        ctx.beginPath();
        ctx.moveTo(ex - 1.8, eyeY);
        ctx.lineTo(ex + 1.8, eyeY);
        ctx.stroke();
      });
    } else {
      // Bright alert eyes
      ctx.fillStyle = COLORS.white;
      const eyeR = !player.grounded ? 2.2 : 1.9;
      ctx.beginPath();
      ctx.arc(eyeLeftX, eyeY, eyeR, 0, Math.PI * 2);
      ctx.arc(eyeRightX, eyeY, eyeR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle impact ring on collision
    if (state === "gameover" && hitFlash > 0) {
      ctx.strokeStyle = `rgba(232, 93, 63, ${(hitFlash * 0.65).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -player.h * 0.55, 16 + (1 - hitFlash) * 10, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function render() {
    ctx.save();
    ctx.setTransform(dpr * worldScale, 0, 0, dpr * worldScale, 0, 0);

    drawBackground();
    drawGround();
    drawParticles();
    drawObstacles();
    drawPlayer();

    ctx.restore();
  }

  function frame(timestamp) {
    rafId = null;
    if (document.hidden) return;

    if (!lastFrameTime) lastFrameTime = timestamp;
    const rawDt = (timestamp - lastFrameTime) / 1000;
    lastFrameTime = timestamp;
    const dt = Math.min(Math.max(rawDt, 0), 0.05);

    update(dt);
    render();

    // Continue animation loop only while needed
    const needsLoop =
      state === "playing" ||
      (state === "ready" && !prefersReducedMotion) ||
      (state === "gameover" && hitFlash > 0);

    if (needsLoop) {
      rafId = window.requestAnimationFrame(frame);
    }
  }

  function ensureLoop() {
    if (rafId !== null || document.hidden) return;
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

  // Unified primary action handler (Start / Jump / Resume / Restart)
  function handlePrimaryAction() {
    if (isModalOpen()) return;

    if (state === "ready") {
      startGame(true);
    } else if (state === "playing") {
      requestJump();
    } else if (state === "paused") {
      resumeGame(true);
    } else if (state === "gameover") {
      if (performance.now() - gameOverAt >= GAMEOVER_LOCKOUT_MS) {
        startGame(true);
      }
    }
  }

  // Keyboard controls (Space & ArrowUp) — prevent page scroll safely
  window.addEventListener("keydown", (e) => {
    const isJumpKey =
      e.code === "Space" ||
      e.key === " " ||
      e.code === "ArrowUp" ||
      e.key === "ArrowUp";
    if (!isJumpKey) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isModalOpen()) return;

    const target = e.target;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }

    // Do not hijack Space if user intentionally tabbed onto an external link
    if (target && target.tagName === "A") return;

    // Prevent Space / ArrowUp from scrolling the viewport or re-triggering focused toolbar buttons
    e.preventDefault();
    if (e.repeat) return;

    handlePrimaryAction();
  });

  // Pointer (Mouse Click + Mobile Touch Tap) on the game stage
  stage.addEventListener("pointerdown", (e) => {
    // Ignore non-primary mouse buttons
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // Let the Restart button handle its own click cleanly
    if (e.target.closest("#tunyRunnerRestartBtn")) return;

    if (card.focus) {
      try {
        card.focus({ preventScroll: true });
      } catch (err) {
        card.focus();
      }
    }
    handlePrimaryAction();
  });

  // Dedicated Restart button (instant, bypasses lockout)
  if (restartBtn) {
    restartBtn.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
    });
    restartBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      startGame(false);
    });
  }

  // Pause when browser tab becomes inactive; resume automatically when returning
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (state === "playing") {
        pauseGame(true);
      } else {
        stopLoop();
      }
    } else {
      if (state === "paused" && pausedByVisibility && !isModalOpen()) {
        resumeGame(false);
      } else if (state === "ready" && !prefersReducedMotion) {
        ensureLoop();
      }
    }
  });

  // Automatically pause if user opens a project detail popup modal
  if (typeof MutationObserver !== "undefined") {
    const bodyObserver = new MutationObserver(() => {
      if (isModalOpen() && state === "playing") {
        pauseGame(false);
      }
    });
    bodyObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  // Respect dynamic changes to prefers-reduced-motion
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

  // Responsive canvas sizing via ResizeObserver + window fallback
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      resizeCanvas();
    });
    ro.observe(stage);
  }
  window.addEventListener("resize", resizeCanvas);

  // Initial boot
  resizeCanvas();
  resetRunState();
  setState("ready");
  render();
  if (!prefersReducedMotion) {
    ensureLoop();
  }
})();
