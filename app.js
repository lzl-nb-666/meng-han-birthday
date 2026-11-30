const experience = document.querySelector("#experience");
const camera = document.querySelector("#camera");
const startButton = document.querySelector("#start-button");
const retryButton = document.querySelector("#retry-button");
const demoButton = document.querySelector("#demo-button");
const resetButton = document.querySelector("#reset-button");
const intro = document.querySelector("#intro");
const loading = document.querySelector("#loading");
const loadingCopy = document.querySelector("#loading-copy");
const permission = document.querySelector("#permission");
const permissionTitle = document.querySelector("#permission-title");
const permissionCopy = document.querySelector("#permission-copy");
const hintText = document.querySelector("#hint-text");
const greeting = document.querySelector(".greeting");
const heart = document.querySelector("#heart");
const cake = document.querySelector("#cake");
const cakeRenderImage = document.querySelector("#cake-render-image");
const cakeTiers = [...cake.querySelectorAll(".cake__tier")].sort((a, b) => Number(a.dataset.tier) - Number(b.dataset.tier));
const handCanvas = document.querySelector("#hand-layer");
const effectsCanvas = document.querySelector("#effects-layer");

const handCtx = handCanvas.getContext("2d");
const effectCtx = effectsCanvas.getContext("2d");
const skillRoot = new URL(".", import.meta.url);
const params = new URLSearchParams(location.search);

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

const LEFT_LABELS = [
  [8, "HAPPY"],
  [12, "BIRTHDAY"],
  [16, "TO"],
  [20, "YOU"]
];

const WORD_PINCHES = [
  { tip: 8, word: "happy" },
  { tip: 12, word: "birthday" },
  { tip: 16, word: "to" },
  { tip: 20, word: "you" }
];

const FIREWORK_COLORS = ["#fff2b9", "#ffd181", "#ff7eb8", "#8edcff", "#fff8e8"];
const WORD_AUDIO = Object.fromEntries(
  WORD_PINCHES.map(({ word }) => {
    const audio = new Audio(new URL(`./assets/audio/${word}.wav`, import.meta.url).href);
    audio.preload = "auto";
    return [word, audio];
  })
);
const CAKE_LAYER_IMAGES = [1, 2, 3].map((layers) => {
  const image = new Image();
  image.src = new URL(`./assets/cake-${layers}.png`, import.meta.url).href;
  return image;
});
const CAKE_OUT_IMAGE = new Image();
CAKE_OUT_IMAGE.src = new URL("./assets/cake-3-out.png", import.meta.url).href;

const state = {
  phase: "intro",
  starting: false,
  stream: null,
  audioStream: false,
  audioContext: null,
  analyser: null,
  audioData: null,
  liveAt: 0,
  baseline: 0.012,
  baselineFrames: 0,
  blowStartedAt: 0,
  cakeSpawned: false,
  cakeLayers: 0,
  candlesLit: true,
  fireworksUnlocked: false,
  detector: null,
  trackerReady: false,
  trackerFailed: false,
  detectBusy: false,
  lastDetectAt: 0,
  handsSeenOnce: false,
  emptyHandSince: 0,
  rightFistActive: false,
  lastFireworkAt: 0,
  lastHeartAt: 0,
  lastWordAt: {},
  wordPinchActive: { happy: false, birthday: false, to: false, you: false },
  wordsHeard: new Set(),
  rightTapSeen: false,
  rightTapAt: 0,
  rightTapHistory: [],
  heartVisible: false,
  heartTimer: 0,
  particles: [],
  particleFrame: 0,
  lastFrameAt: 0,
  timers: new Set(),
  canvasWidth: 0,
  canvasHeight: 0,
  dpr: 1
};

function later(callback, delay) {
  const timer = window.setTimeout(() => {
    state.timers.delete(timer);
    callback();
  }, delay);
  state.timers.add(timer);
  return timer;
}

function clearTimers() {
  for (const timer of state.timers) window.clearTimeout(timer);
  state.timers.clear();
}

function setHint(message) {
  if (hintText.textContent !== message) hintText.textContent = message;
}

function setPhase(phase) {
  state.phase = phase;
  experience.dataset.phase = phase;
  experience.classList.toggle("is-live", phase === "live");
  experience.classList.toggle("is-demo", phase === "demo");
  intro.hidden = !["intro"].includes(phase);
  loading.hidden = phase !== "loading";
  permission.hidden = phase !== "permission";
}

function showPermission(error) {
  setPhase("permission");
  const insecure = !window.isSecureContext || !navigator.mediaDevices?.getUserMedia;
  if (insecure) {
    permissionTitle.textContent = "请通过 HTTPS 或本机地址打开";
    permissionCopy.textContent = "浏览器只允许安全链接访问摄像头和麦克风。部署到 HTTPS 网站后，再点重新开启权限。";
  } else if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    permissionTitle.textContent = "摄像头或麦克风权限被关闭";
    permissionCopy.textContent = "请在浏览器地址栏的网站权限中允许摄像头和麦克风，然后重新开启。画面不会上传。";
  } else if (error?.name === "NotFoundError" || error?.name === "DevicesNotFoundError") {
    permissionTitle.textContent = "没有找到可用的摄像头";
    permissionCopy.textContent = "请连接摄像头后重试，或者先进入无摄像头预览查看页面效果。";
  } else {
    permissionTitle.textContent = "生日魔法没有启动成功";
    permissionCopy.textContent = "请检查摄像头是否被其他应用占用，然后重试。你也可以先进入无摄像头预览。";
  }
}

async function requestCameraAndMicrophone() {
  if (state.starting) return;
  state.starting = true;
  startButton.disabled = true;
  setPhase("loading");
  loadingCopy.textContent = "请允许浏览器使用摄像头和麦克风";

  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new DOMException("Secure context required", "SecurityError");
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 }
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });
      state.audioStream = true;
    } catch (firstError) {
      if (["NotAllowedError", "SecurityError"].includes(firstError.name)) throw firstError;
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 }
        }
      });
      state.audioStream = false;
    }

    state.stream = stream;
    camera.srcObject = stream;
    await camera.play();
    state.liveAt = performance.now();
    setPhase("live");

    if (state.audioStream) {
      await setupAudio(stream);
    } else {
      setHint("没有检测到麦克风，手势互动仍可使用");
    }

    loading.hidden = true;
    setHint("正在加载手势识别…");
    loadHandTracker();
  } catch (error) {
    stopMedia();
    showPermission(error);
  } finally {
    state.starting = false;
    startButton.disabled = false;
  }
}

function stopMedia() {
  if (state.stream) {
    for (const track of state.stream.getTracks()) track.stop();
    state.stream = null;
  }
  if (state.audioContext) {
    state.audioContext.close().catch(() => {});
    state.audioContext = null;
  }
  camera.srcObject = null;
}

async function setupAudio(stream) {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) throw new Error("Web Audio is unavailable");
    state.audioContext = new AudioContext();
    if (state.audioContext.state === "suspended") await state.audioContext.resume();

    const source = state.audioContext.createMediaStreamSource(stream);
    const lowpass = state.audioContext.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 900;
    lowpass.Q.value = 0.72;

    const silentOutput = state.audioContext.createGain();
    silentOutput.gain.value = 0;
    state.analyser = state.audioContext.createAnalyser();
    state.analyser.fftSize = 1024;
    state.analyser.smoothingTimeConstant = 0.55;
    state.audioData = new Float32Array(state.analyser.fftSize);

    source.connect(lowpass);
    lowpass.connect(state.analyser);
    state.analyser.connect(silentOutput);
    silentOutput.connect(state.audioContext.destination);
  } catch {
    state.audioStream = false;
    setHint("麦克风无法分析，手势互动仍可使用");
  }
}

async function loadHandTracker() {
  try {
    const vision = await import("./vendor/mediapipe/vision_bundle.mjs");
    const wasmFiles = new URL("./vendor/mediapipe/wasm", import.meta.url).href;
    const fileset = await vision.FilesetResolver.forVisionTasks(wasmFiles);
    const modelPath = new URL("./assets/models/hand_landmarker.task", import.meta.url).href;

    const options = {
      baseOptions: {
        modelAssetPath: modelPath,
        delegate: "GPU"
      },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.32,
      minHandPresenceConfidence: 0.34,
      minTrackingConfidence: 0.3
    };

    try {
      state.detector = await vision.HandLandmarker.createFromOptions(fileset, options);
    } catch {
      options.baseOptions.delegate = "CPU";
      state.detector = await vision.HandLandmarker.createFromOptions(fileset, options);
    }

    state.trackerReady = true;
    setHint("举起右手食指，轻点屏幕召唤蛋糕");
    requestAnimationFrame(trackFrame);
  } catch (error) {
    console.error("Hand tracker could not start:", error);
    state.trackerFailed = true;
    setHint("手势识别加载失败，请刷新页面重试");
  }
}

function setCanvasSize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  state.canvasWidth = width;
  state.canvasHeight = height;
  state.dpr = dpr;

  for (const canvas of [handCanvas, effectsCanvas]) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  handCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  effectCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function mapPoint(point) {
  const vw = camera.videoWidth || 1280;
  const vh = camera.videoHeight || 720;
  const width = state.canvasWidth;
  const height = state.canvasHeight;
  const scale = Math.max(width / vw, height / vh);
  const drawnWidth = vw * scale;
  const drawnHeight = vh * scale;
  const offsetX = (width - drawnWidth) / 2;
  const offsetY = (height - drawnHeight) / 2;

  return {
    x: offsetX + (1 - point.x) * drawnWidth,
    y: offsetY + point.y * drawnHeight
  };
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function drawHand(points, color, showLabels, showTapTarget = false) {
  const context = handCtx;
  const palm = [0, 1, 5, 9, 13, 17];

  context.save();
  context.beginPath();
  palm.forEach((index, order) => {
    const point = points[index];
    if (order === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  });
  context.closePath();
  const palmGradient = context.createRadialGradient(
    points[9].x, points[9].y, 1,
    points[9].x, points[9].y, Math.max(52, distance(points[0], points[9]) * 1.35)
  );
  palmGradient.addColorStop(0, `${color}26`);
  palmGradient.addColorStop(1, `${color}00`);
  context.fillStyle = palmGradient;
  context.fill();

  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  for (const [start, end] of HAND_CONNECTIONS) {
    context.moveTo(points[start].x, points[start].y);
    context.lineTo(points[end].x, points[end].y);
  }
  context.shadowColor = color;
  context.shadowBlur = 9;
  context.strokeStyle = `${color}72`;
  context.lineWidth = 3.4;
  context.stroke();
  context.shadowBlur = 0;
  context.strokeStyle = `${color}e8`;
  context.lineWidth = 1.45;
  context.stroke();

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    const radius = [0, 4, 5, 8].includes(index) ? 2.25 : 1.55;
    context.beginPath();
    context.arc(point.x, point.y, radius, 0, Math.PI * 2);
    context.fillStyle = index === 4 || index === 8 ? "#fff8ee" : `${color}e6`;
    context.fill();
  }

  if (showLabels) {
    context.shadowBlur = 7;
    context.fillStyle = "rgba(255, 250, 243, .92)";
    context.font = '500 10px "Montserrat", sans-serif';
    context.textAlign = "center";
    for (const [index, label] of LEFT_LABELS) {
      const point = points[index];
      context.fillText(label, point.x, point.y - 13);
    }
  }

  if (showTapTarget) {
    const point = points[8];
    const pulse = 12 + Math.sin(performance.now() / 180) * 3;
    context.shadowBlur = 16;
    context.strokeStyle = "rgba(255, 151, 193, .9)";
    context.lineWidth = 1.4;
    context.beginPath();
    context.arc(point.x, point.y - 16, pulse, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = "rgba(255, 246, 241, .9)";
    context.font = '500 9px "Montserrat", sans-serif';
    context.textAlign = "center";
    context.fillText(state.cakeSpawned ? "" : "轻点", point.x, point.y - 33);
  }
  context.restore();
}

function drawTracks(handLandmarks) {
  handCtx.clearRect(0, 0, state.canvasWidth, state.canvasHeight);
  if (!handLandmarks?.length) return [];

  return handLandmarks.slice(0, 2).map((hand) => {
    const points = hand.map(mapPoint);
    const side = points[0].x < state.canvasWidth / 2 ? "left" : "right";
    drawHand(points, side === "left" ? "#75dcff" : "#ff82ba", side === "left", side === "right" && !state.cakeSpawned);
    return { points, side };
  });
}

function fingerExtendedCount(points) {
  const wrist = points[0];
  let count = 0;
  for (const [tip, pip] of [[8, 6], [12, 10], [16, 14], [20, 18]]) {
    if (distance(wrist, points[tip]) > distance(wrist, points[pip]) * 1.08) count += 1;
  }
  return count;
}

function isHeartGesture(hands) {
  if (hands.length < 2) return false;
  const sorted = [...hands].sort((a, b) => a[0].x - b[0].x);
  const [left, right] = sorted;
  const unit = Math.min(state.canvasWidth, state.canvasHeight);

  const thumbGap = distance(left[4], right[4]);
  const indexGap = distance(left[8], right[8]);
  const leftBridge = distance(left[4], left[8]);
  const rightBridge = distance(right[4], right[8]);
  const thumbIsBelow = (left[4].y + right[4].y) / 2 > (left[8].y + right[8].y) / 2 - unit * 0.01;

  return thumbIsBelow &&
    thumbGap < unit * 0.14 &&
    indexGap < unit * 0.15 &&
    leftBridge < unit * 0.17 &&
    rightBridge < unit * 0.17;
}

function pointingWithIndex(points) {
  const wrist = points[0];
  const indexUp = distance(wrist, points[8]) > distance(wrist, points[6]) * 1.12;
  const othersDown = [12, 16, 20].every((tip, index) => {
    const pip = [10, 14, 18][index];
    return distance(wrist, points[tip]) < distance(wrist, points[pip]) * 1.04;
  });
  return indexUp && othersDown;
}

function spawnCake(point) {
  if (state.cakeLayers >= 3) return;
  state.cakeLayers += 1;
  state.cakeSpawned = true;
  state.candlesLit = true;
  experience.dataset.cake = "shown";
  experience.dataset.cakeLayers = String(state.cakeLayers);
  cakeTiers[state.cakeLayers - 1].classList.add("is-visible");
  cakeRenderImage.src = CAKE_LAYER_IMAGES[state.cakeLayers - 1].src;
  cakeRenderImage.alt = `${state.cakeLayers === 3 ? "三层" : state.cakeLayers === 2 ? "两层" : "一层"}紫色生日蛋糕`;
  cakeRenderImage.animate(
    [
      { opacity: .42, transform: "translateY(12px) scale(.965)" },
      { opacity: 1, transform: "translateY(0) scale(1)" }
    ],
    { duration: 460, easing: "cubic-bezier(.2,.8,.2,1)" }
  );

  if (state.cakeLayers < 3) {
    setHint(`第 ${state.cakeLayers} 层蛋糕已出现，右手食指再轻点一次`);
  } else {
    setHint("三层生日蛋糕已生成，左手拇指依次捏合四指");
  }

  if (point) {
    showWordBurst(`第 ${state.cakeLayers} 层`, point);
  }
  playChime("blow");
}

function showWordBurst(word, point) {
  const label = document.createElement("span");
  label.className = "word-burst";
  label.textContent = word.toUpperCase();
  label.style.left = `${point.x}px`;
  label.style.top = `${point.y}px`;
  experience.append(label);
  window.setTimeout(() => label.remove(), 1200);
}

function playWord(word, point) {
  const now = performance.now();
  if (now - (state.lastWordAt[word] || 0) < 380) return;
  state.lastWordAt[word] = now;

  const clip = WORD_AUDIO[word];
  if (clip) {
    clip.currentTime = 0;
    clip.play().catch(() => {});
  }
  state.wordsHeard.add(word);
  showWordBurst(word, point);
  if (state.wordsHeard.size === WORD_PINCHES.length) {
    setHint("吹一口气，让蜡烛熄灭");
  } else {
    setHint(`${word.toUpperCase()} · 继续捏合下一根手指`);
  }
}

function detectLeftWordPinches(leftHand, now) {
  if (!leftHand) return;
  const points = leftHand.points;
  const pinchLimit = Math.min(state.canvasWidth, state.canvasHeight) * 0.058;

  for (const { tip, word } of WORD_PINCHES) {
    const pinched = distance(points[4], points[tip]) < pinchLimit;
    if (pinched && !state.wordPinchActive[word] && now - (state.lastWordAt[word] || 0) > 380) {
      playWord(word, points[tip]);
    }
    state.wordPinchActive[word] = pinched;
  }
}

function detectRightIndexTap(rightHand, now) {
  if (!rightHand || state.cakeLayers >= 3) return;
  const points = rightHand.points;
  const indexTip = points[8];
  const unit = Math.min(state.canvasWidth, state.canvasHeight);
  const pinchLimit = unit * 0.058;
  const pinch = distance(points[4], indexTip) < pinchLimit;

  if (pinch && !state.rightTapSeen) {
    spawnCake(indexTip);
    state.rightTapSeen = true;
    state.rightTapAt = now;
    return;
  }
  if (!pinch) state.rightTapSeen = false;

  if (pointingWithIndex(points)) {
    state.rightTapHistory.push({ x: indexTip.x, y: indexTip.y, at: now });
    state.rightTapHistory = state.rightTapHistory.filter((sample) => now - sample.at < 420);
    const oldest = state.rightTapHistory[0];
    if (oldest && now - oldest.at > 90 && indexTip.y - oldest.y > unit * 0.052) {
      spawnCake(indexTip);
      state.rightTapHistory = [];
    }
  } else {
    state.rightTapHistory = [];
  }
}

function analyzeGestures(handRecords, now) {
  const hands = handRecords.map(({ points }) => points);
  const leftHand = handRecords.find(({ side }) => side === "left");
  const rightHand = handRecords.find(({ side }) => side === "right");

  if (!leftHand) {
    for (const { word } of WORD_PINCHES) state.wordPinchActive[word] = false;
  }

  if (!state.handsSeenOnce && hands.length) {
    state.handsSeenOnce = true;
    if (!state.cakeSpawned) setHint("右手食指轻点屏幕，召唤生日蛋糕");
  }

  if (hands.length) {
    const recovered = state.emptyHandSince > 0;
    state.emptyHandSince = 0;
    if (recovered && !state.cakeSpawned) setHint("右手食指轻点屏幕，召唤生日蛋糕");
  } else if (state.trackerReady) {
    if (!state.emptyHandSince) state.emptyHandSince = now;
    if (now - state.emptyHandSince > 4200 && !state.cakeSpawned) {
      setHint("让整只手掌进入画面，伸出一根食指轻点");
    }
  }

  detectRightIndexTap(rightHand, now);
  detectLeftWordPinches(leftHand, now);

  const rightFist = Boolean(rightHand && fingerExtendedCount(rightHand.points) <= 1);
  if (
    rightHand &&
    rightFist &&
    !state.rightFistActive &&
    now - state.lastFireworkAt > 1800
  ) {
    launchCelebration(rightHand.points[9]);
  }
  state.rightFistActive = rightFist;

  if (now - state.lastHeartAt > 5200 && isHeartGesture(hands)) {
    showHeart(hands);
  }
}

async function trackFrame(now) {
  if (state.phase !== "live" || !state.trackerReady || !state.detector) return;
  if (camera.readyState >= 2 && !state.detectBusy && now - state.lastDetectAt > 46) {
    state.detectBusy = true;
    state.lastDetectAt = now;
    try {
      const result = state.detector.detectForVideo(camera, now);
      const handRecords = drawTracks(result.landmarks || []);
      analyzeGestures(handRecords, now);
    } catch (error) {
      console.error("Hand tracking frame failed:", error);
    } finally {
      state.detectBusy = false;
    }
  }
  requestAnimationFrame(trackFrame);
}

function monitorBlow(now) {
  if (state.phase !== "live" || !state.cakeSpawned || !state.candlesLit || !state.analyser || !state.audioData) return;
  state.analyser.getFloatTimeDomainData(state.audioData);
  let energy = 0;
  for (const value of state.audioData) energy += value * value;
  const rms = Math.sqrt(energy / state.audioData.length);

  if (now - state.liveAt < 1800) {
    state.baselineFrames += 1;
    state.baseline += (rms - state.baseline) / Math.max(20, state.baselineFrames);
    return;
  }

  const threshold = Math.max(0.026, state.baseline * 3.15);
  if (rms > threshold) {
    if (!state.blowStartedAt) state.blowStartedAt = now;
    if (now - state.blowStartedAt > 260) extinguishCandles();
  } else {
    state.blowStartedAt = 0;
    if (rms < threshold * 1.5) state.baseline += (rms - state.baseline) * 0.018;
  }
}

function extinguishCandles() {
  if (!state.cakeSpawned || !state.candlesLit) return;
  state.candlesLit = false;
  state.fireworksUnlocked = true;
  experience.dataset.candles = "out";
  cakeRenderImage.src = CAKE_OUT_IMAGE.src;
  cakeRenderImage.animate(
    [{ opacity: .82 }, { opacity: 1 }],
    { duration: 260, easing: "ease-out" }
  );
  state.blowStartedAt = 0;
  setHint("右手握拳，点燃烟花");
  playChime("blow");
  launchSoftSparkle();
  later(() => {
    if (state.candlesLit) return;
    setHint("右手握拳，点燃烟花");
  }, 1800);
}

function launchCelebration(origin) {
  state.lastFireworkAt = performance.now();
  revealBirthdayGreeting();
  setHint("双手比心，收下爱心");
  playChime("fireworks");
  if (origin) {
    createFirework(origin.x, origin.y, "#ffe6a8", 96, 0.62);
  }
  const schemes = [
    { x: 0.14, y: 0.24, color: "#fff1ad" },
    { x: 0.3, y: 0.15, color: "#ff86b9" },
    { x: 0.72, y: 0.17, color: "#8fddff" },
    { x: 0.87, y: 0.26, color: "#ffe0a1" },
    { x: 0.43, y: 0.12, color: "#fff9df" },
    { x: 0.58, y: 0.2, color: "#f4aeff" }
  ];

  schemes.forEach((burst, index) => {
    later(() => {
      createFirework(
        burst.x * state.canvasWidth,
        burst.y * state.canvasHeight,
        burst.color,
        105 + (index % 3) * 20
      );
    }, index * 235);
  });
  startParticleLoop();
}

function revealBirthdayGreeting() {
  greeting.classList.remove("is-revealed");
  void greeting.offsetWidth;
  greeting.classList.add("is-revealed");
  greeting.setAttribute("aria-hidden", "false");
}

function launchSoftSparkle() {
  createFirework(state.canvasWidth * 0.5, state.canvasHeight * 0.43, "#ffe2a1", 44, 0.42);
  later(() => createFirework(state.canvasWidth * 0.56, state.canvasHeight * 0.36, "#ff98ca", 30, 0.34), 250);
  startParticleLoop();
}

function createFirework(x, y, color, count, speedScale = 1) {
  for (let index = 0; index < count; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (60 + Math.random() * 270) * speedScale;
    const life = 1.2 + Math.random() * 1.8;
    state.particles.push({
      kind: "spark",
      x,
      y,
      px: x,
      py: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life,
      maxLife: life,
      size: 1.1 + Math.random() * 2.2,
      color: Math.random() < 0.74 ? color : FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)],
      gravity: 34 + Math.random() * 24,
      drag: 0.985
    });
  }
}

function showHeart(hands) {
  state.lastHeartAt = performance.now();
  const sorted = [...hands].sort((a, b) => a[0].x - b[0].x);
  const [left, right] = sorted;
  const centerX = (left[4].x + left[8].x + right[4].x + right[8].x) / 4;
  const centerY = (left[4].y + left[8].y + right[4].y + right[8].y) / 4 - state.canvasHeight * 0.015;
  const span = distance(left[8], right[8]);
  const size = Math.max(92, Math.min(260, span * 1.45));

  heart.style.left = `${centerX}px`;
  heart.style.top = `${centerY}px`;
  heart.style.width = `${size}px`;
  heart.classList.add("is-visible");
  state.heartVisible = true;
  setHint("HAPPY BIRTHDAY · 你的祝福已经点亮");
  playChime("heart");
  launchHeartPetals(centerX);

  window.clearTimeout(state.heartTimer);
  state.heartTimer = window.setTimeout(() => {
    heart.classList.remove("is-visible");
    state.heartVisible = false;
    setHint("右手握拳，再来一场烟花");
  }, 3600);
}

function launchHeartPetals(centerX) {
  for (let index = 0; index < 82; index += 1) {
    const life = 3.2 + Math.random() * 3.4;
    state.particles.push({
      kind: "petal",
      x: centerX + (Math.random() - 0.5) * state.canvasWidth * 0.58,
      y: -20 - Math.random() * state.canvasHeight * 0.35,
      vx: (Math.random() - 0.5) * 24,
      vy: 50 + Math.random() * 55,
      life,
      maxLife: life,
      size: 3.5 + Math.random() * 5.5,
      rotation: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 3,
      sway: Math.random() * Math.PI * 2,
      color: Math.random() < 0.6 ? "#ff8cbd" : "#f3c3de",
      gravity: 12
    });
  }
  startParticleLoop();
}

function startParticleLoop() {
  if (state.particleFrame) return;
  state.lastFrameAt = performance.now();
  state.particleFrame = requestAnimationFrame(updateParticles);
}

function updateParticles(now) {
  const delta = Math.min(0.034, (now - state.lastFrameAt) / 1000) || 0.016;
  state.lastFrameAt = now;
  effectCtx.clearRect(0, 0, state.canvasWidth, state.canvasHeight);
  effectCtx.save();
  effectCtx.globalCompositeOperation = "lighter";

  for (const particle of state.particles) {
    particle.life -= delta;
    if (particle.life <= 0) continue;
    const friction = Math.pow(particle.drag || 1, delta * 60);
    particle.vx *= friction;
    particle.vy = particle.vy * friction + particle.gravity * delta;
    particle.px = particle.x;
    particle.py = particle.y;
    particle.x += particle.vx * delta;
    particle.y += particle.vy * delta;
    const alpha = Math.min(1, particle.life / Math.min(0.65, particle.maxLife * 0.35));

    if (particle.kind === "spark") {
      effectCtx.beginPath();
      effectCtx.moveTo(particle.px, particle.py);
      effectCtx.lineTo(particle.x, particle.y);
      effectCtx.lineCap = "round";
      effectCtx.lineWidth = particle.size;
      effectCtx.strokeStyle = particle.color;
      effectCtx.globalAlpha = alpha;
      effectCtx.shadowBlur = 0;
      effectCtx.stroke();
    } else {
      particle.sway += delta * 2.2;
      particle.rotation += particle.spin * delta;
      particle.x += Math.sin(particle.sway) * 8 * delta;
      effectCtx.save();
      effectCtx.translate(particle.x, particle.y);
      effectCtx.rotate(particle.rotation);
      effectCtx.globalAlpha = alpha * 0.88;
      effectCtx.fillStyle = particle.color;
      effectCtx.beginPath();
      effectCtx.ellipse(0, 0, particle.size, particle.size * 0.42, 0, 0, Math.PI * 2);
      effectCtx.fill();
      effectCtx.restore();
    }
  }

  effectCtx.restore();
  state.particles = state.particles.filter((particle) => particle.life > 0);
  if (state.particles.length) {
    state.particleFrame = requestAnimationFrame(updateParticles);
  } else {
    state.particleFrame = 0;
    effectCtx.clearRect(0, 0, state.canvasWidth, state.canvasHeight);
  }
}

function playChime(kind) {
  if (!state.audioContext) return;
  const context = state.audioContext;
  const start = context.currentTime + 0.02;
  const chords = {
    blow: [523.25, 659.25, 783.99],
    fireworks: [392, 523.25, 659.25, 783.99],
    heart: [659.25, 783.99, 987.77]
  };
  const notes = chords[kind] || chords.blow;

  notes.forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, start + index * 0.07);
    gain.gain.setValueAtTime(0.0001, start + index * 0.07);
    gain.gain.exponentialRampToValueAtTime(0.045, start + index * 0.07 + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.7 + index * 0.07);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start + index * 0.07);
    oscillator.stop(start + 1.9 + index * 0.07);
  });
}

function runAnalysisLoop(now) {
  monitorBlow(now);
  requestAnimationFrame(runAnalysisLoop);
}

function enterDemo() {
  stopMedia();
  state.phase = "demo";
  state.liveAt = performance.now();
  setPhase("demo");
  const previewLayers = Math.max(1, Math.min(3, Number(params.get("layers")) || 3));
  while (state.cakeLayers < previewLayers) spawnCake();
  setHint("无摄像头预览 · 点击蛋糕体验熄灭蜡烛");
  setTimeout(() => {
    if (state.phase === "demo" && state.candlesLit) setHint("点击蛋糕，体验一次吹蜡烛");
  }, 2600);
}

function resetExperience() {
  clearTimers();
  window.clearTimeout(state.heartTimer);
  state.particles = [];
  if (state.particleFrame) cancelAnimationFrame(state.particleFrame);
  effectCtx.clearRect(0, 0, state.canvasWidth, state.canvasHeight);
  stopMedia();
  window.location.reload();
}

startButton.addEventListener("click", requestCameraAndMicrophone);
retryButton.addEventListener("click", requestCameraAndMicrophone);
demoButton.addEventListener("click", enterDemo);
resetButton.addEventListener("click", resetExperience);
cake.addEventListener("click", () => {
  if (state.phase !== "demo") return;
  if (state.candlesLit) extinguishCandles();
  else launchCelebration();
});
window.addEventListener("resize", setCanvasSize);
window.addEventListener("pagehide", () => {
  clearTimers();
  stopMedia();
});

setCanvasSize();
requestAnimationFrame(runAnalysisLoop);

if (params.get("preview") === "1") {
  queueMicrotask(enterDemo);
  window.__birthdayWishes = {
    spawn: () => {
      if (state.phase === "demo") spawnCake({ x: state.canvasWidth / 2, y: state.canvasHeight / 2 });
    },
    extinguish: () => {
      if (state.phase === "demo" && state.candlesLit) extinguishCandles();
    },
    word: (word) => {
      if (state.phase === "demo" && WORD_PINCHES.some((item) => item.word === word)) {
        playWord(word, { x: state.canvasWidth / 2, y: state.canvasHeight / 2 });
      }
    },
    fireworks: () => {
      if (state.phase === "demo") launchCelebration();
    },
    heart: () => {
      if (state.phase !== "demo") return;
      showHeart([
        Array.from({ length: 21 }, (_, index) => ({ x: 600 + (index % 5) * 14, y: 330 + Math.floor(index / 5) * 18 })),
        Array.from({ length: 21 }, (_, index) => ({ x: 730 + (index % 5) * 14, y: 330 + Math.floor(index / 5) * 18 }))
      ]);
    },
    state: () => ({
      phase: state.phase,
      cakeSpawned: state.cakeSpawned,
      cakeLayers: state.cakeLayers,
      candlesLit: state.candlesLit,
      fireworksUnlocked: state.fireworksUnlocked,
      trackerReady: state.trackerReady,
      trackerFailed: state.trackerFailed
    })
  };
}
