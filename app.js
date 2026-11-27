import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getDatabase, ref, set, get, onChildAdded } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

// 1. PASTE YOUR FIREBASE CONFIG HERE
  const firebaseConfig = {
    apiKey: "AIzaSyAhEMNtjP2dOvg0XnYZRxhlG0NASt6AMbk",
    authDomain: "christmastreeinfinity-1c640.firebaseapp.com",
    databaseURL: "https://christmastreeinfinity-1c640-default-rtdb.firebaseio.com",
    projectId: "christmastreeinfinity-1c640",
    storageBucket: "christmastreeinfinity-1c640.firebasestorage.app",
    messagingSenderId: "970394575703",
    appId: "1:970394575703:web:2b10a2f37647013d9ad412",
    measurementId: "G-EXXCFQHP45"
  };

 
const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const auth = getAuth(app);
const SERVER_TIMESTAMP = { ".sv": "timestamp" };

// Canvas & Camera State
const canvas = document.getElementById("tree-canvas");
const ctx = canvas.getContext("2d");
let width = window.innerWidth;
let height = window.innerHeight;
let stars = [];

function resizeCanvas() {
  width = window.innerWidth;
  height = window.innerHeight;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 4);
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  generateStars();
}

resizeCanvas();

// Load the SVG tree image (replaces the procedurally drawn tree)
let treeImage = null;
let treePixelCanvas = null;
let treePixelCtx = null;
let imageLoaded = false;

function loadTreeImage() {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      treeImage = img;
      imageLoaded = true;

      // Create offscreen canvas for pixel-perfect green detection
      treePixelCanvas = document.createElement("canvas");
      treePixelCanvas.width = img.width;
      treePixelCanvas.height = img.height;
      treePixelCtx = treePixelCanvas.getContext("2d");
      treePixelCtx.drawImage(img, 0, 0);

      resolve();
      draw(); // Redraw once image is loaded
    };
    img.onerror = () => reject(new Error("Failed to load tree image"));
    img.src = "Untitled-design-1.svg";
  });
}

loadTreeImage().catch(console.error);

const ornamentPanel = document.getElementById("ornament-panel");
const ornamentPanelToggle = document.getElementById("ornament-panel-toggle");
const ornamentSearchInput = document.getElementById("ornament-search");
const ornamentSortSelect = document.getElementById("ornament-sort");
const ornamentList = document.getElementById("ornament-list");
const ornamentCount = document.getElementById("ornament-count");
const ornamentListStatus = document.getElementById("ornament-list-status");

function getOrnamentPanelWidth() {
  if (ornamentPanel.classList.contains("collapsed")) return 46;
  return Math.min(320, width * 0.88);
}

function getSceneViewportWidth() {
  return width <= 640 ? width : width - getOrnamentPanelWidth();
}

function getSceneCenterX() {
  return width <= 640 ? width / 2 : getSceneViewportWidth() / 2;
}

// Massive Tree Dimensions (Fits 15,000+ radius-12 ornaments easily)
const TREE_TOP_Y = 200;
const TREE_HEIGHT = 8000;
const TREE_BASE_HALF_WIDTH = 2400;
const TREE_TRUNK_HEIGHT = 700;
const TREE_STAR_TOP = TREE_TOP_Y - 305;
const TREE_FLOOR_Y = TREE_TOP_Y + TREE_HEIGHT + TREE_TRUNK_HEIGHT;
const TREE_FLOOR_HEIGHT = 560;
const TREE_FLOOR_BOTTOM = TREE_FLOOR_Y + TREE_FLOOR_HEIGHT;
const CAMERA_TOP_LIMIT = TREE_STAR_TOP - 850;
const CAMERA_BOTTOM_LIMIT = TREE_FLOOR_BOTTOM + 300;
const ORNAMENT_RADIUS = 12;
const ORNAMENT_MIN_DISTANCE = ORNAMENT_RADIUS * 2 + 4;
const ORNAMENT_BUCKET_SIZE = ORNAMENT_MIN_DISTANCE;
const TREE_SIDE_SLOPE = TREE_BASE_HALF_WIDTH / TREE_HEIGHT;
const TREE_EDGE_MARGIN = (ORNAMENT_RADIUS + 4) * Math.sqrt(1 + TREE_SIDE_SLOPE ** 2);
const TREE_VERTICAL_MARGIN = ORNAMENT_RADIUS + 4;
const TREE_GRID_ROW_STEP = ORNAMENT_MIN_DISTANCE * Math.sqrt(3) / 2 + 0.1;
const ornamentBuckets = new Map();

// Silhouette profile from the tree design - [xRatio, yProgress] pairs for the right edge
const silhouetteProfile = [
  [0.07, 0.08], [0.18, 0.14], [0.3, 0.18], [0.22, 0.19],
  [0.31, 0.22], [0.2, 0.21], [0.34, 0.31], [0.45, 0.36],
  [0.52, 0.4], [0.4, 0.4], [0.54, 0.45], [0.4, 0.44],
  [0.58, 0.54], [0.73, 0.59], [0.64, 0.6], [0.77, 0.64],
  [0.61, 0.63], [0.72, 0.71], [0.84, 0.75], [0.74, 0.75],
  [0.87, 0.8], [0.69, 0.79], [0.79, 0.85], [0.94, 0.89],
  [0.8, 0.9], [0.97, 0.94], [0.78, 0.93], [0.9, 0.97],
  [0.66, 0.95], [0.76, 0.99], [0.52, 0.96], [0.58, 0.995],
  [0.3, 0.975]
];

// Build envelope: sorted by y progress, running max of x (outermost edge)
const sortedProfile = [...silhouetteProfile].sort((a, b) => a[1] - b[1]);
const silhouetteEnvelope = [];
let maxX = 0;
for (const [x, y] of sortedProfile) {
  maxX = Math.max(maxX, x);
  silhouetteEnvelope.push([y, maxX]);
}

function getTreeHalfWidthAt(y) {
  const progress = Math.max(0, Math.min(1, (y - TREE_TOP_Y) / TREE_HEIGHT));

  // Binary search in silhouetteEnvelope
  let lo = 0, hi = silhouetteEnvelope.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (silhouetteEnvelope[mid][0] <= progress) lo = mid;
    else hi = mid - 1;
  }

  if (lo === silhouetteEnvelope.length - 1) {
    return silhouetteEnvelope[lo][1] * TREE_BASE_HALF_WIDTH;
  }

  const [y0, x0] = silhouetteEnvelope[lo];
  const [y1, x1] = silhouetteEnvelope[lo + 1];
  const t = (progress - y0) / (y1 - y0);
  return (x0 + t * (x1 - x0)) * TREE_BASE_HALF_WIDTH;
}

function isInsideTree(x, y) {
  if (y < TREE_TOP_Y + TREE_VERTICAL_MARGIN || y > TREE_TOP_Y + TREE_HEIGHT - TREE_VERTICAL_MARGIN) return false;
  return Math.abs(x) <= getTreeHalfWidthAt(y) - TREE_EDGE_MARGIN;
}

function getOrnamentBucketKey(x, y) {
  return `${Math.floor(x / ORNAMENT_BUCKET_SIZE)}:${Math.floor(y / ORNAMENT_BUCKET_SIZE)}`;
}

function hasRoomForOrnament(x, y) {
  const cellX = Math.floor(x / ORNAMENT_BUCKET_SIZE);
  const cellY = Math.floor(y / ORNAMENT_BUCKET_SIZE);
  const minimumDistanceSquared = ORNAMENT_MIN_DISTANCE ** 2;

  for (let offsetX = -1; offsetX <= 1; offsetX++) {
    for (let offsetY = -1; offsetY <= 1; offsetY++) {
      const bucket = ornamentBuckets.get(`${cellX + offsetX}:${cellY + offsetY}`);
      if (!bucket) continue;
      for (const ornament of bucket) {
        const distanceX = x - ornament.x;
        const distanceY = y - ornament.y;
        if (distanceX * distanceX + distanceY * distanceY < minimumDistanceSquared) return false;
      }
    }
  }
  return true;
}

function reserveOrnamentPosition(ornament) {
  const key = getOrnamentBucketKey(ornament.x, ornament.y);
  const bucket = ornamentBuckets.get(key) || [];
  bucket.push(ornament);
  ornamentBuckets.set(key, bucket);
}

function createSeededRandom(seedText) {
  let seed = 0;
  for (let index = 0; index < seedText.length; index++) {
    seed = (seed * 31 + seedText.charCodeAt(index)) >>> 0;
  }
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Sample the offscreen SVG canvas to check if a world coordinate is on green (not white bg or yellow star)
function isGreenPixel(worldX, worldY) {
  if (!treePixelCtx || !treeImage) return false;

  const imageAspect = treeImage.width / treeImage.height;
  const topY = TREE_STAR_TOP;
  const bottomY = TREE_FLOOR_BOTTOM;
  const areaHeight = bottomY - topY;
  let drawHeight = areaHeight;
  let drawWidth = drawHeight * imageAspect;
  const drawX = -drawWidth / 2;
  const drawY = topY;

  // Convert world coords to normalized image coords (0-1)
  const nx = (worldX - drawX) / drawWidth;
  const ny = (worldY - drawY) / drawHeight;

  // Must be within image bounds
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return false;

  const px = Math.round(nx * treeImage.width);
  const py = Math.round(ny * treeImage.height);

  const pixel = treePixelCtx.getImageData(px, py, 1, 1).data;
  const r = pixel[0];
  const g = pixel[1];
  const b = pixel[2];
  const a = pixel[3];

  // Must be opaque enough
  if (a < 128) return false;

  const targetColors = [
    [35, 72, 57],
    [112, 144, 115],
    [117, 146, 121],
    [114, 144, 118],
    [112, 144, 116],
    [111, 144, 115],
  ];
  const isTarget = (c, target, tol) => Math.abs(c[0] - target[0]) <= tol && Math.abs(c[1] - target[1]) <= tol && Math.abs(c[2] - target[2]) <= tol;
  if (targetColors.some((t) => isTarget([r, g, b], t, 12))) return true;

  // Green detection: green channel dominates red and blue, and is bright enough
  // This excludes white background, yellow star, brown trunk, and peach base
  return g > r + 25 && g > b + 25 && g > 80;
}

function findFreeTreeCoordinate(preferred, random) {
  if (preferred && isInsideTree(preferred.x, preferred.y) && isGreenPixel(preferred.x, preferred.y) && hasRoomForOrnament(preferred.x, preferred.y)) {
    return preferred;
  }

  for (let attempt = 0; attempt < 1200; attempt++) {
    const y = TREE_TOP_Y + TREE_VERTICAL_MARGIN + Math.sqrt(random()) * (TREE_HEIGHT - TREE_VERTICAL_MARGIN * 2);
    const halfWidth = getTreeHalfWidthAt(y) - TREE_EDGE_MARGIN;
    if (halfWidth <= 0) continue;
    const x = (random() * 2 - 1) * halfWidth;
    if (isGreenPixel(x, y) && hasRoomForOrnament(x, y)) return { x, y };
  }

  const rowCount = Math.floor((TREE_HEIGHT - TREE_VERTICAL_MARGIN * 2) / TREE_GRID_ROW_STEP) + 1;
  const startingRow = Math.floor(random() * rowCount);
  for (let rowOffset = 0; rowOffset < rowCount; rowOffset++) {
    const row = (startingRow + rowOffset) % rowCount;
    const y = TREE_TOP_Y + TREE_VERTICAL_MARGIN + row * TREE_GRID_ROW_STEP;
    const halfWidth = getTreeHalfWidthAt(y) - TREE_EDGE_MARGIN;
    if (halfWidth <= 0) continue;

    const rowShift = row % 2 ? ORNAMENT_MIN_DISTANCE / 2 : 0;
    const firstColumn = Math.ceil((-halfWidth - rowShift) / ORNAMENT_MIN_DISTANCE);
    const lastColumn = Math.floor((halfWidth - rowShift) / ORNAMENT_MIN_DISTANCE);
    const columnCount = lastColumn - firstColumn + 1;
    if (columnCount <= 0) continue;

    const startingColumn = Math.floor(random() * columnCount);
    for (let columnOffset = 0; columnOffset < columnCount; columnOffset++) {
      const column = firstColumn + ((startingColumn + columnOffset) % columnCount);
      const x = column * ORNAMENT_MIN_DISTANCE + rowShift;
      if (isGreenPixel(x, y) && hasRoomForOrnament(x, y)) return { x, y };
    }
  }
  return null;
}

function createInitialCamera() {
  const treeHalfWidth = TREE_BASE_HALF_WIDTH + 14;
  const zoom = Math.max(0.005, Math.min(
    0.16,
    height / (CAMERA_BOTTOM_LIMIT - CAMERA_TOP_LIMIT),
    (getSceneViewportWidth() - 48) / (treeHalfWidth * 2)
  ));
  return { x: getSceneCenterX(), y: -CAMERA_TOP_LIMIT * zoom, zoom };
}
let camera = createInitialCamera();
let cameraInteracted = false;
let isDragging = false;
let dragStart = { x: 0, y: 0 };
let cameraAnimationFrame = 0;

function constrainCamera() {
  const initialZoom = createInitialCamera().zoom;
  camera.zoom = Math.max(initialZoom, Math.min(camera.zoom, 5));

  const minCenterX = -TREE_BASE_HALF_WIDTH - 450;
  const maxCenterX = TREE_BASE_HALF_WIDTH + 450;
  const centerX = Math.max(minCenterX, Math.min(
    maxCenterX,
    (getSceneCenterX() - camera.x) / camera.zoom
  ));
  camera.x = getSceneCenterX() - centerX * camera.zoom;

  const halfVisibleHeight = height / (2 * camera.zoom);
  const minCenterY = CAMERA_TOP_LIMIT + halfVisibleHeight;
  const maxCenterY = CAMERA_BOTTOM_LIMIT - halfVisibleHeight;
  const centerY = minCenterY <= maxCenterY
    ? Math.max(minCenterY, Math.min(maxCenterY, (height / 2 - camera.y) / camera.zoom))
    : maxCenterY;
  camera.y = height / 2 - centerY * camera.zoom;
}

function cancelCameraAnimation() {
  if (!cameraAnimationFrame) return;
  cancelAnimationFrame(cameraAnimationFrame);
  cameraAnimationFrame = 0;
}

function focusOnOrnament(ornament) {
  if (width <= 640 && !ornamentPanel.classList.contains("collapsed")) {
    ornamentPanelToggle.click();
  }
  cancelCameraAnimation();

  const start = { x: camera.x, y: camera.y, zoom: camera.zoom };
  const targetZoom = Math.min(5, Math.max(camera.zoom, 1.5));
  const target = {
    x: getSceneCenterX() - ornament.x * targetZoom,
    y: (height + 40) / 2 - ornament.y * targetZoom,
    zoom: targetZoom
  };
  const startedAt = performance.now();
  const duration = 700;
  cameraInteracted = true;

  function animate(now) {
    const progress = Math.min(1, (now - startedAt) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    camera.x = start.x + (target.x - start.x) * eased;
    camera.y = start.y + (target.y - start.y) * eased;
    camera.zoom = start.zoom + (target.zoom - start.zoom) * eased;
    constrainCamera();
    draw();

    if (progress < 1) cameraAnimationFrame = requestAnimationFrame(animate);
    else cameraAnimationFrame = 0;
  }

  cameraAnimationFrame = requestAnimationFrame(animate);
}

ornamentPanelToggle.addEventListener("click", () => {
  cancelCameraAnimation();
  const previousCenter = getSceneCenterX();
  const isCollapsed = ornamentPanel.classList.toggle("collapsed");
  camera.x += getSceneCenterX() - previousCenter;
  constrainCamera();
  cameraInteracted = true;
  ornamentPanelToggle.setAttribute("aria-expanded", String(!isCollapsed));
  ornamentPanelToggle.setAttribute("aria-label", `${isCollapsed ? "Expand" : "Collapse"} ornament list`);
  ornamentPanelToggle.textContent = isCollapsed ? "‹" : "›";
  draw();
});

let ornaments = [];
let currentUser = null;
let selectedEmoji = "⭐";
let selectedColor = "#e63946";
let selectedHsv = hexToHsv(selectedColor);
let selectedShape = "bauble";
let selectedFinish = "normal";
let selectedPattern = "stripes-diagonal";
let selectedSecondColor = "#ffffff";
let useSecondColor = true;
let activeColorSlot = 1;
const selectedDecorations = new Set(["emoji"]);

function hexToHsv(hex) {
  const red = parseInt(hex.slice(1, 3), 16) / 255;
  const green = parseInt(hex.slice(3, 5), 16) / 255;
  const blue = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let hue = 0;

  if (delta !== 0) {
    if (max === red) hue = 60 * (((green - blue) / delta) % 6);
    else if (max === green) hue = 60 * ((blue - red) / delta + 2);
    else hue = 60 * ((red - green) / delta + 4);
  }

  return { h: (hue + 360) % 360, s: max === 0 ? 0 : delta / max, v: max };
}

function hsvToHex({ h, s, v }) {
  const chroma = v * s;
  const second = chroma * (1 - Math.abs((h / 60) % 2 - 1));
  const offset = v - chroma;
  let rgb;

  if (h < 60) rgb = [chroma, second, 0];
  else if (h < 120) rgb = [second, chroma, 0];
  else if (h < 180) rgb = [0, chroma, second];
  else if (h < 240) rgb = [0, second, chroma];
  else if (h < 300) rgb = [second, 0, chroma];
  else rgb = [chroma, 0, second];

  return `#${rgb.map((channel) => Math.round((channel + offset) * 255).toString(16).padStart(2, "0")).join("")}`;
}

// Basic profanity filter (expand this list as needed)
const BANNED_WORDS = ["fuck", "shit", "bitch", "cunt", "dick", "cock", "pussy", "nigg", "fag", "slut", "whore", "ass", "porn", "sex", "nazi", "rape"];
const MAX_NAME_LENGTH = 10;
const NAME_PATTERN = /^[A-Z0-9._]+$/;

function getOrnamentKey(name) {
  return name.replace(/\./g, "%2E");
}

function getOrnamentName(key) {
  return key.replace(/%2E/g, ".");
}

// 2. AUTHENTICATION (Enforces 1 ornament per user)
signInAnonymously(auth).catch(console.error);
onAuthStateChanged(auth, async (user) => {
  if (user) {
    currentUser = user;
    const userSnap = await get(ref(db, `users/${user.uid}`));
    if (userSnap.exists()) {
      const btn = document.getElementById("open-modal-btn");
      btn.disabled = true;
      btn.textContent = "✅ Ornament Added!";
    }
  }
});

// 3. LOAD ORNAMENTS IN REALTIME (Bandwidth-efficient)
function getOrnamentTimestamp(ornament) {
  return Number.isFinite(ornament.t) ? ornament.t : null;
}

function compareOrnamentsOldestFirst(first, second) {
  const firstTime = getOrnamentTimestamp(first);
  const secondTime = getOrnamentTimestamp(second);
  if (firstTime === null && secondTime !== null) return -1;
  if (firstTime !== null && secondTime === null) return 1;
  if (firstTime !== null && secondTime !== null && firstTime !== secondTime) {
    return firstTime - secondTime;
  }
  return first.name.localeCompare(second.name);
}

function updateOrnamentNumbers() {
  [...ornaments].sort(compareOrnamentsOldestFirst).forEach((ornament, index) => {
    ornament.number = index + 1;
  });
  renderOrnamentList();
}

function compareForOrnamentList(first, second, sortOrder) {
  if (sortOrder === "az") return first.name.localeCompare(second.name);
  if (sortOrder === "za") return second.name.localeCompare(first.name);

  const firstTime = getOrnamentTimestamp(first);
  const secondTime = getOrnamentTimestamp(second);
  if (firstTime === null && secondTime === null) return first.number - second.number;
  if (firstTime === null) return sortOrder === "oldest" ? -1 : 1;
  if (secondTime === null) return sortOrder === "oldest" ? 1 : -1;
  if (firstTime !== secondTime) {
    return sortOrder === "newest" ? secondTime - firstTime : firstTime - secondTime;
  }
  return first.number - second.number;
}

function renderOrnamentList() {
  ornamentCount.textContent = String(ornaments.length);
  ornamentList.textContent = "";

  const searchTerm = ornamentSearchInput.value.trim().toLocaleLowerCase();
  const visibleOrnaments = ornaments
    .filter((ornament) => {
      const searchableText = `${ornament.name} ${ornament.number} #${ornament.number} ${ornament.d || ""}`.toLocaleLowerCase();
      return searchableText.includes(searchTerm);
    })
    .sort((first, second) => compareForOrnamentList(first, second, ornamentSortSelect.value));

  if (ornaments.length === 0) ornamentListStatus.textContent = "No ornaments yet.";
  else if (visibleOrnaments.length === 0) ornamentListStatus.textContent = "No matching ornaments.";
  else ornamentListStatus.textContent = `Showing ${visibleOrnaments.length} of ${ornaments.length}`;

  for (const ornament of visibleOrnaments) {
    const item = document.createElement("li");
    const entry = document.createElement("button");
    entry.type = "button";
    entry.className = "ornament-list-entry";
    entry.setAttribute(
      "aria-label",
      `Focus on ornament #${ornament.number}, ${ornament.name}, added ${ornament.d || "date unavailable"}`
    );
    entry.addEventListener("click", () => focusOnOrnament(ornament));

    const number = document.createElement("span");
    number.className = "ornament-list-number";
    number.textContent = `#${ornament.number}`;
    const name = document.createElement("span");
    name.className = "ornament-list-name";
    name.textContent = ornament.name;
    const row = document.createElement("div");
    row.className = "ornament-list-row";
    row.appendChild(number);
    row.appendChild(name);
    const date = document.createElement("small");
    date.className = "ornament-list-date";
    date.textContent = `Added: ${ornament.d || "Date unavailable"}`;
    entry.appendChild(row);
    entry.appendChild(date);
    item.appendChild(entry);
    ornamentList.appendChild(item);
  }
}

ornamentSearchInput.addEventListener("input", renderOrnamentList);
ornamentSortSelect.addEventListener("change", renderOrnamentList);
renderOrnamentList();

// Countdown to Christmas (December 25)
function updateCountdown() {
  const now = new Date();
  let target = new Date(now.getFullYear(), 11, 25, 0, 0, 0);
  if (now >= target) target = new Date(now.getFullYear() + 1, 11, 25, 0, 0, 0);
  const diff = target - now;
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  const el = document.getElementById("christmas-countdown");
  if (el) el.textContent = `${days}d ${hours}h ${mins}m ${secs}s\nuntil Christmas`;
}
setInterval(updateCountdown, 1000);
updateCountdown();

onChildAdded(ref(db, "ornaments"), (snapshot) => {
  const data = snapshot.val();
  data.name = getOrnamentName(snapshot.key || "");
  const position = findFreeTreeCoordinate(
    { x: Number(data.x), y: Number(data.y) },
    createSeededRandom(data.name)
  );
  if (!position) {
    console.error("Could not place ornament without overlap.", data.name);
    return;
  }
  data.x = position.x;
  data.y = position.y;
  reserveOrnamentPosition(data);
  ornaments.push(data);
  updateOrnamentNumbers();
  requestAnimationFrame(draw);
});

function drawStarPath(context, outerRadius, innerRadius, points) {
  context.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
}

const ornamentPatternCache = new WeakMap();

function getOrnamentPattern(context, type, firstColor, secondColor) {
  let contextCache = ornamentPatternCache.get(context);
  if (!contextCache) {
    contextCache = new Map();
    ornamentPatternCache.set(context, contextCache);
  }

  const cacheKey = `${type}:${firstColor}:${secondColor}`;
  if (contextCache.has(cacheKey)) return contextCache.get(cacheKey);

  const size = type === "dots" ? 12 : 8;
  const tile = document.createElement("canvas");
  tile.width = size;
  tile.height = size;
  const tileContext = tile.getContext("2d");
  tileContext.fillStyle = firstColor;
  tileContext.fillRect(0, 0, size, size);
  tileContext.fillStyle = secondColor;

  if (type === "stripes-horizontal") {
    tileContext.fillRect(0, 0, size, size * 0.35);
  } else if (type === "stripes-vertical") {
    tileContext.fillRect(0, 0, size * 0.35, size);
  } else if (type === "stripes-diagonal" || type === "crosshatch") {
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        const diagonal = (x + y) % size < 3;
        const reverse = (x - y + size) % size < 2;
        if (diagonal || (type === "crosshatch" && reverse)) {
          tileContext.fillRect(x, y, 1, 1);
        }
      }
    }
  } else if (type === "dots") {
    tileContext.beginPath();
    tileContext.arc(size / 2, size / 2, size * 0.22, 0, Math.PI * 2);
    tileContext.fill();
  } else if (type === "checker") {
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if ((x < size / 2) === (y < size / 2)) tileContext.fillRect(x, y, 1, 1);
      }
    }
  }

  const pattern = context.createPattern(tile, "repeat");
  contextCache.set(cacheKey, pattern);
  return pattern;
}

function getOrnamentFill(context, ornament, radius) {
  const firstColor = ornament.c || "#e63946";
  const secondColor = ornament.c2 || firstColor;
  const pattern = ornament.p || "solid";

  if (pattern === "gradient-horizontal") {
    const gradient = context.createLinearGradient(-radius, 0, radius, 0);
    gradient.addColorStop(0, firstColor);
    gradient.addColorStop(1, secondColor);
    return gradient;
  }
  if (pattern === "gradient-vertical") {
    const gradient = context.createLinearGradient(0, -radius, 0, radius);
    gradient.addColorStop(0, firstColor);
    gradient.addColorStop(1, secondColor);
    return gradient;
  }
  if (pattern === "gradient-diagonal" || pattern === "gradient-reverse") {
    const direction = pattern === "gradient-diagonal" ? 1 : -1;
    const gradient = context.createLinearGradient(-radius, -radius * direction, radius, radius * direction);
    gradient.addColorStop(0, firstColor);
    gradient.addColorStop(1, secondColor);
    return gradient;
  }
  if (pattern === "gradient-radial") {
    const gradient = context.createRadialGradient(-radius * 0.3, -radius * 0.35, 0, 0, 0, radius * 1.4);
    gradient.addColorStop(0, firstColor);
    gradient.addColorStop(1, secondColor);
    return gradient;
  }
  if (pattern.startsWith("stripes-") || ["crosshatch", "dots", "checker"].includes(pattern)) {
    return getOrnamentPattern(context, pattern, firstColor, secondColor);
  }
  return firstColor;
}

function drawOrnamentShape(context, shape, radius, fillStyle) {
  context.fillStyle = fillStyle;
  context.strokeStyle = fillStyle;
  context.lineWidth = Math.max(2, radius * 0.16);

  switch (shape) {
    case "bauble":
      context.beginPath();
      context.arc(0, 0, radius * 0.88, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#ddd";
      context.fillRect(-radius * 0.2, -radius * 0.96, radius * 0.4, radius * 0.24);
      break;
    case "present":
      context.fillRect(-radius * 0.82, -radius * 0.7, radius * 1.64, radius * 1.4);
      context.fillStyle = "#ffd166";
      context.fillRect(-radius * 0.13, -radius * 0.7, radius * 0.26, radius * 1.4);
      context.fillRect(-radius * 0.82, -radius * 0.13, radius * 1.64, radius * 0.26);
      break;
    case "snowflake":
      context.lineCap = "round";
      for (let arm = 0; arm < 6; arm++) {
        context.save();
        context.rotate((arm * Math.PI) / 3);
        context.beginPath();
        context.moveTo(0, 0);
        context.lineTo(0, -radius);
        context.moveTo(0, -radius * 0.52);
        context.lineTo(-radius * 0.24, -radius * 0.72);
        context.moveTo(0, -radius * 0.52);
        context.lineTo(radius * 0.24, -radius * 0.72);
        context.stroke();
        context.restore();
      }
      break;
    case "star":
      drawStarPath(context, radius, radius * 0.46, 5);
      context.fill();
      break;
    case "square":
      context.fillRect(-radius * 0.82, -radius * 0.82, radius * 1.64, radius * 1.64);
      break;
    case "heart":
      context.beginPath();
      context.moveTo(0, radius * 0.85);
      context.bezierCurveTo(-radius * 1.2, radius * 0.2, -radius * 0.9, -radius * 0.8, -radius * 0.35, -radius * 0.8);
      context.bezierCurveTo(-radius * 0.1, -radius * 0.8, 0, -radius * 0.55, 0, -radius * 0.35);
      context.bezierCurveTo(0, -radius * 0.55, radius * 0.1, -radius * 0.8, radius * 0.35, -radius * 0.8);
      context.bezierCurveTo(radius * 0.9, -radius * 0.8, radius * 1.2, radius * 0.2, 0, radius * 0.85);
      context.fill();
      break;
    case "bell":
      context.beginPath();
      context.moveTo(-radius * 0.78, radius * 0.55);
      context.bezierCurveTo(-radius * 0.5, radius * 0.2, -radius * 0.68, -radius * 0.82, 0, -radius * 0.82);
      context.bezierCurveTo(radius * 0.68, -radius * 0.82, radius * 0.5, radius * 0.2, radius * 0.78, radius * 0.55);
      context.closePath();
      context.fill();
      context.fillRect(-radius * 0.85, radius * 0.48, radius * 1.7, radius * 0.18);
      context.beginPath();
      context.arc(0, radius * 0.76, radius * 0.16, 0, Math.PI * 2);
      context.fill();
      break;
    case "diamond":
      context.beginPath();
      context.moveTo(0, -radius);
      context.lineTo(radius * 0.8, 0);
      context.lineTo(0, radius);
      context.lineTo(-radius * 0.8, 0);
      context.closePath();
      context.fill();
      break;
    case "tree":
      context.beginPath();
      context.moveTo(0, -radius);
      context.lineTo(-radius * 0.9, radius * 0.75);
      context.lineTo(-radius * 0.42, radius * 0.55);
      context.lineTo(-radius * 0.65, radius * 0.95);
      context.lineTo(radius * 0.65, radius * 0.95);
      context.lineTo(radius * 0.42, radius * 0.55);
      context.lineTo(radius * 0.9, radius * 0.75);
      context.closePath();
      context.fill();
      break;
    case "hexagon":
      context.beginPath();
      for (let side = 0; side < 6; side++) {
        const angle = (side * Math.PI) / 3;
        const x = Math.cos(angle) * radius * 0.9;
        const y = Math.sin(angle) * radius * 0.9;
        if (side === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.closePath();
      context.fill();
      break;
    case "oval":
      context.beginPath();
      context.ellipse(0, 0, radius * 0.62, radius * 0.95, 0, 0, Math.PI * 2);
      context.fill();
      break;
    default:
      context.beginPath();
      context.arc(0, 0, radius * 0.88, 0, Math.PI * 2);
      context.fill();
  }
}

function drawOrnament(context, ornament, x, y, radius, showEmoji) {
  context.save();
  context.translate(x, y);

  context.save();
  context.strokeStyle = "#806531";
  context.lineWidth = Math.max(1, radius * 0.06);
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(-radius * 0.11, -radius * 0.82);
  context.lineTo(-radius * 0.11, -radius * 1.12);
  context.quadraticCurveTo(0, -radius * 1.35, radius * 0.11, -radius * 1.12);
  context.lineTo(radius * 0.11, -radius * 0.82);
  context.stroke();
  context.restore();

  drawOrnamentShape(context, ornament.s || "bauble", radius, getOrnamentFill(context, ornament, radius));

  context.save();
  context.fillStyle = "#d8bd76";
  context.strokeStyle = "#806531";
  context.lineWidth = Math.max(1, radius * 0.04);
  context.fillRect(-radius * 0.22, -radius * 0.96, radius * 0.44, radius * 0.2);
  context.strokeRect(-radius * 0.22, -radius * 0.96, radius * 0.44, radius * 0.2);
  context.restore();

  if (ornament.f === "shiny") {
    context.save();
    context.globalAlpha = 0.65;
    context.fillStyle = "#fff";
    context.beginPath();
    context.ellipse(-radius * 0.32, -radius * 0.4, radius * 0.23, radius * 0.12, -0.6, 0, Math.PI * 2);
    context.fill();
    context.restore();
  } else if (ornament.f === "glittery") {
    context.fillStyle = "rgba(255,255,255,0.9)";
    for (const [sparkleX, sparkleY] of [[-0.55, -0.35], [0.55, -0.45], [-0.4, 0.48], [0.48, 0.42]]) {
      context.save();
      context.translate(radius * sparkleX, radius * sparkleY);
      drawStarPath(context, radius * 0.14, radius * 0.045, 4);
      context.fill();
      context.restore();
    }
  }

  const decorations = String(ornament.a || "");
  if (decorations.includes("bow")) {
    context.save();
    context.fillStyle = "#ffd166";
    context.strokeStyle = "#8a4b08";
    context.lineWidth = Math.max(1, radius * 0.08);
    context.beginPath();
    context.ellipse(-radius * 0.35, -radius * 0.75, radius * 0.38, radius * 0.26, -0.5, 0, Math.PI * 2);
    context.ellipse(radius * 0.35, -radius * 0.75, radius * 0.38, radius * 0.26, 0.5, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.beginPath();
    context.arc(0, -radius * 0.72, radius * 0.18, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.beginPath();
    context.moveTo(-radius * 0.2, -radius * 0.92);
    context.lineTo(-radius * 0.3, -radius * 1.1);
    context.moveTo(radius * 0.2, -radius * 0.92);
    context.lineTo(radius * 0.3, -radius * 1.1);
    context.stroke();
    context.beginPath();
    context.moveTo(-radius * 0.15, -radius * 0.8);
    context.quadraticCurveTo(0, -radius * 0.95, radius * 0.15, -radius * 0.8);
    context.stroke();
    context.restore();
  }
  if (decorations.includes("snowglobe")) {
    context.save();
    const ornamentShape = ornament.s || "bauble";
    const baseTop = ornamentShape === "present" || ornamentShape === "star" ? radius * 0.73 : radius * 0.86;
    const smallHeight = radius * 0.08;
    const bigHeight = radius * 0.16;
    const smallWidth = radius * 0.6;
    const bigWidth = radius * 1.2;
    context.fillStyle = "#6b4226";
    context.strokeStyle = "#3d2412";
    context.lineWidth = Math.max(1, radius * 0.04);
    context.beginPath();
    context.rect(-smallWidth / 2, baseTop, smallWidth, smallHeight);
    context.fill();
    context.stroke();
    context.beginPath();
    context.rect(-bigWidth / 2, baseTop + smallHeight, bigWidth, bigHeight);
    context.fill();
    context.stroke();
    context.restore();
  }
  if (decorations.includes("sparkles")) {
    const sparklePositions = [[-0.75, -0.1], [0.72, -0.35], [0.55, 0.55], [-0.45, 0.35], [0, -0.5]];
    const sparkleColors = ["#fff4a8", "#fff", "#ffd166", "#a8d0ff", "#fff"];
    for (let i = 0; i < sparklePositions.length; i++) {
      const [sparkleX, sparkleY] = sparklePositions[i];
      context.fillStyle = sparkleColors[i % sparkleColors.length];
      context.save();
      context.translate(radius * sparkleX, radius * sparkleY);
      const sparkleSize = radius * (0.12 + (i % 2) * 0.06);
      drawStarPath(context, sparkleSize, sparkleSize * 0.3, 4);
      context.fill();
      context.restore();
    }
  }

  const hasEmojiDecoration = ornament.p == null || decorations.includes("emoji");
  if (showEmoji && hasEmojiDecoration && ornament.e) {
    let fontSize = radius * 1.1;
    context.font = `${fontSize}px "Noto Color Emoji", sans-serif`;
    const maxEmojiWidth = radius * 1.45;
    const textWidth = context.measureText(ornament.e).width;
    if (textWidth > maxEmojiWidth) {
      fontSize *= maxEmojiWidth / textWidth;
      context.font = `${fontSize}px "Noto Color Emoji", sans-serif`;
    }
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(ornament.e, 0, radius * 0.04, maxEmojiWidth);
  }
  context.restore();
}

// Draw the SVG image as the tree (fills same world area as original tree)
function drawTreeSVG() {
  if (!imageLoaded || !treeImage) return;

  const imageAspect = treeImage.width / treeImage.height;

  // Fill the same vertical area as the original tree (star top → floor bottom)
  const topY = TREE_STAR_TOP;
  const bottomY = TREE_FLOOR_BOTTOM;
  const areaHeight = bottomY - topY;

  // Scale to fill height, maintaining aspect ratio
  let drawHeight = areaHeight;
  let drawWidth = drawHeight * imageAspect;

  const drawX = -drawWidth / 2;
  const drawY = topY;

  ctx.drawImage(treeImage, drawX, drawY, drawWidth, drawHeight);
}

// White snow ground beneath the tree base
function drawSnowGround() {
  const baseY = (TREE_FLOOR_Y + TREE_FLOOR_BOTTOM) / 2;
  const bottomY = CAMERA_BOTTOM_LIMIT + 3000;
  const left = -80000;
  const right = 80000;
  const steps = 24;
  const step = (right - left) / steps;
  ctx.beginPath();
  ctx.moveTo(left, baseY);
  for (let i = 1; i <= steps; i++) {
    const x = left + i * step;
    const wave = Math.sin((i * 0.95) + Math.PI * 0.5) * 22;
    ctx.lineTo(x, baseY + wave);
  }
  ctx.lineTo(right, bottomY);
  ctx.lineTo(left, bottomY);
  ctx.closePath();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
}

// Tiny fixed stars in the night sky
function generateStars() {
  stars = [];
  const count = Math.floor((width * height) / 5000);
  for (let i = 0; i < count; i++) {
    stars.push({
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 1.4 + 0.3,
      a: Math.random() * 0.7 + 0.25
    });
  }
}

function drawStars() {
  for (const s of stars) {
    ctx.globalAlpha = s.a;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// 4. RENDER LOOP
function draw() {
  ctx.clearRect(0, 0, width, height);
  drawStars();
  ctx.save();
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  drawTreeSVG();
  drawSnowGround();

  // Draw Ornaments (Viewport culling for 60fps performance at 15,000 items)
  const viewLeft = -camera.x / camera.zoom - 50;
  const viewRight = (width - camera.x) / camera.zoom + 50;
  const viewTop = -camera.y / camera.zoom - 50;
  const viewBottom = (height - camera.y) / camera.zoom + 50;

  for (let i = 0; i < ornaments.length; i++) {
    const o = ornaments[i];
    if (o.x < viewLeft || o.x > viewRight || o.y < viewTop || o.y > viewBottom) continue;

    drawOrnament(ctx, o, o.x, o.y, ORNAMENT_RADIUS, camera.zoom > 0.25);
  }

  ctx.restore();
}

// 5. ZOOM, PAN & HOVER TOOLTIP
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  cancelCameraAnimation();
  const zoomFactor = e.deltaY < 0 ? 1.15 : 0.85;
  const initialCamera = createInitialCamera();
  const newZoom = Math.min(Math.max(camera.zoom * zoomFactor, initialCamera.zoom), 5);
  cameraInteracted = true;

  if (newZoom === initialCamera.zoom) {
    camera = initialCamera;
  } else {
    camera.x = e.clientX - (e.clientX - camera.x) * (newZoom / camera.zoom);
    camera.y = e.clientY - (e.clientY - camera.y) * (newZoom / camera.zoom);
    camera.zoom = newZoom;
    constrainCamera();
  }
  draw();
}, { passive: false });

canvas.addEventListener("mousedown", (e) => {
  cancelCameraAnimation();
  isDragging = true;
  cameraInteracted = true;
  dragStart = { x: e.clientX - camera.x, y: e.clientY - camera.y };
});
window.addEventListener("mouseup", () => (isDragging = false));

canvas.addEventListener("mousemove", (e) => {
  if (isDragging) {
    camera.x = e.clientX - dragStart.x;
    camera.y = e.clientY - dragStart.y;
    const requestedX = camera.x;
    const requestedY = camera.y;
    constrainCamera();
    if (camera.x !== requestedX) dragStart.x = e.clientX - camera.x;
    if (camera.y !== requestedY) dragStart.y = e.clientY - camera.y;
    draw();
    return;
  }

  // Convert screen mouse to world coordinates
  const worldX = (e.clientX - camera.x) / camera.zoom;
  const worldY = (e.clientY - camera.y) / camera.zoom;

  const tooltip = document.getElementById("tooltip");
  let hovered = null;

  for (let i = ornaments.length - 1; i >= 0; i--) {
    const o = ornaments[i];
    const dist = Math.hypot(worldX - o.x, worldY - o.y);
    if (dist <= ORNAMENT_RADIUS) {
      hovered = o;
      break;
    }
  }

  if (hovered) {
    tooltip.classList.remove("hidden");
    tooltip.style.left = e.clientX + 15 + "px";
    tooltip.style.top = e.clientY + 15 + "px";
    tooltip.innerHTML = `<strong>${hovered.name}</strong><br><small>Ornament #${hovered.number}</small><br><small>Added: ${hovered.d}</small>`;
  } else {
    tooltip.classList.add("hidden");
  }
});

// Touch support for mobile: pan (1 finger) + pinch zoom (2 fingers)
let touchState = { pinching: false, lastDist: 0, lastCenter: null };

canvas.addEventListener("touchstart", (e) => {
  if (e.target !== canvas) return;
  cancelCameraAnimation();
  cameraInteracted = true;
  if (e.touches.length === 1) {
    isDragging = true;
    dragStart = { x: e.touches[0].clientX - camera.x, y: e.touches[0].clientY - camera.y };
  } else if (e.touches.length === 2) {
    touchState.pinching = true;
    isDragging = false;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    touchState.lastDist = Math.hypot(dx, dy);
    touchState.lastCenter = {
      x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
      y: (e.touches[0].clientY + e.touches[1].clientY) / 2
    };
  }
}, { passive: false });

canvas.addEventListener("touchmove", (e) => {
  if (e.target !== canvas) return;
  e.preventDefault();
  if (touchState.pinching && e.touches.length === 2) {
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    if (touchState.lastDist > 0) {
      const zoomFactor = dist / touchState.lastDist;
      const initialCamera = createInitialCamera();
      const newZoom = Math.min(Math.max(camera.zoom * zoomFactor, initialCamera.zoom), 5);
      const center = touchState.lastCenter;
      camera.x = center.x - (center.x - camera.x) * (newZoom / camera.zoom);
      camera.y = center.y - (center.y - camera.y) * (newZoom / camera.zoom);
      camera.zoom = newZoom;
      constrainCamera();
      draw();
    }
    touchState.lastDist = dist;
    return;
  }
  if (isDragging && e.touches.length === 1) {
    camera.x = e.touches[0].clientX - dragStart.x;
    camera.y = e.touches[0].clientY - dragStart.y;
    constrainCamera();
    draw();
  }
}, { passive: false });

canvas.addEventListener("touchend", (e) => {
  if (e.touches.length < 2) touchState.pinching = false;
  if (e.touches.length === 0) isDragging = false;
  touchState.lastDist = 0;
  touchState.lastCenter = null;
});

canvas.addEventListener("touchcancel", () => {
  touchState.pinching = false;
  isDragging = false;
  touchState.lastDist = 0;
  touchState.lastCenter = null;
});

// Music setup
const bgMusic = document.getElementById("bg-music");
if (bgMusic) {
  bgMusic.volume = 0.08; // quiet ambient
  const playMusic = () => {
    bgMusic.play().catch(() => {});
    document.removeEventListener("click", playMusic);
    document.removeEventListener("touchstart", playMusic);
  };
  document.addEventListener("click", playMusic, { once: true });
  document.addEventListener("touchstart", playMusic, { once: true });
}

// Music button toggle
const musicBtn = document.getElementById("music-btn");
if (musicBtn && bgMusic) {
  let isMuted = false;
  musicBtn.addEventListener("click", () => {
    isMuted = !isMuted;
    bgMusic.muted = isMuted;
    musicBtn.setAttribute("aria-label", isMuted ? " unmute music" : " mute music");
    musicBtn.textContent = isMuted ? "🔇" : "🔊";
    if (!isMuted) bgMusic.currentTime = 0;
  });
  bgMusic.addEventListener("ended", () => (bgMusic.currentTime = 0));
}

// 6. MODAL & SUBMISSION LOGIC
const modal = document.getElementById("modal");
const errorMsg = document.getElementById("error-msg");
const nameInput = document.getElementById("name-input");
let nameCheckTimer;
let nameValidationVersion = 0;
const modalWindow = modal.querySelector(".modal-content");
const windowTitlebar = modal.querySelector(".window-titlebar");
let windowDrag = null;

document.getElementById("open-modal-btn").onclick = () => modal.classList.remove("hidden");
document.getElementById("cancel-btn").onclick = () => modal.classList.add("hidden");

windowTitlebar.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || event.target.closest("button")) return;

  const bounds = modalWindow.getBoundingClientRect();
  windowDrag = {
    pointerId: event.pointerId,
    offsetX: event.clientX - bounds.left,
    offsetY: event.clientY - bounds.top
  };
  modalWindow.style.position = "fixed";
  modalWindow.style.left = `${bounds.left}px`;
  modalWindow.style.top = `${bounds.top}px`;
  windowTitlebar.setPointerCapture(event.pointerId);
});

windowTitlebar.addEventListener("pointermove", (event) => {
  if (!windowDrag || event.pointerId !== windowDrag.pointerId) return;

  const bounds = modalWindow.getBoundingClientRect();
  const left = Math.max(0, Math.min(window.innerWidth - bounds.width, event.clientX - windowDrag.offsetX));
  const top = Math.max(40, Math.min(window.innerHeight - 36, event.clientY - windowDrag.offsetY));
  modalWindow.style.left = `${left}px`;
  modalWindow.style.top = `${top}px`;
});

windowTitlebar.addEventListener("pointerup", () => {
  windowDrag = null;
});
windowTitlebar.addEventListener("pointercancel", () => {
  windowDrag = null;
});

function validateNameInput() {
  clearTimeout(nameCheckTimer);
  const validationVersion = ++nameValidationVersion;
  const rawName = nameInput.value.trim().toUpperCase();

  errorMsg.textContent = "";
  if (!rawName) return;
  if (!NAME_PATTERN.test(rawName)) {
    errorMsg.textContent = "Use letters, numbers, underscores, and periods only.";
    return;
  }
  if (rawName.length > MAX_NAME_LENGTH) {
    errorMsg.textContent = `Name must be 1-${MAX_NAME_LENGTH} characters.`;
    return;
  }

  const stripped = rawName.replace(/[._]/g, "").toLowerCase();
  if (BANNED_WORDS.some((bad) => stripped.includes(bad))) {
    errorMsg.textContent = "That name is not allowed.";
    return;
  }
  if (!currentUser) return;

  nameCheckTimer = setTimeout(async () => {
    try {
      const existing = await get(ref(db, `ornaments/${getOrnamentKey(rawName)}`));
      if (validationVersion === nameValidationVersion && existing.exists()) {
        errorMsg.textContent = "Name already chosen.";
      }
    } catch (err) {
      console.error("Could not check name availability.", err);
      if (validationVersion === nameValidationVersion) {
        errorMsg.textContent = "Could not check the name. Try again.";
      }
    }
  }, 300);
}

nameInput.addEventListener("input", validateNameInput);

const colorArea = document.getElementById("color-saturation");
const hueInput = document.getElementById("ornament-hue");
const colorThumb = colorArea.querySelector(".color-thumb");
const ornamentPreview = document.getElementById("ornament-preview");
const ornamentPreviewContext = ornamentPreview.getContext("2d");
const colorPickerLabel = document.getElementById("color-picker-label");
const color1Button = document.getElementById("color-1-select");
const color2Button = document.getElementById("color-2-select");
const secondColorToggle = document.getElementById("second-color-toggle");
const patternSelect = document.getElementById("pattern-select");

function updateOrnamentPreview() {
  ornamentPreviewContext.clearRect(0, 0, ornamentPreview.width, ornamentPreview.height);
  drawOrnament(
    ornamentPreviewContext,
    {
      c: selectedColor,
      c2: useSecondColor ? selectedSecondColor : selectedColor,
      e: selectedEmoji,
      s: selectedShape,
      f: selectedFinish,
      p: selectedPattern,
      a: Array.from(selectedDecorations).join(",")
    },
    ornamentPreview.width / 2,
    ornamentPreview.height / 2,
    44,
    true
  );
  const decorations = Array.from(selectedDecorations).join(" and ");
  ornamentPreview.setAttribute(
    "aria-label",
    `Preview: ${selectedShape}, ${selectedFinish}, ${selectedPattern}${useSecondColor ? ", two colors" : ""}${decorations ? `, ${decorations}` : ""}`
  );
}

function updateColorPickerDisplay() {
  const activeColor = activeColorSlot === 1 ? selectedColor : selectedSecondColor;
  colorArea.style.setProperty("--picker-hue", selectedHsv.h);
  hueInput.style.setProperty("--picker-hue", selectedHsv.h);
  colorArea.setAttribute("aria-valuenow", Math.round(selectedHsv.s * 100));
  colorArea.setAttribute("aria-valuetext", `${activeColor.toUpperCase()}, brightness ${Math.round(selectedHsv.v * 100)}%`);
  colorThumb.style.left = `${selectedHsv.s * 100}%`;
  colorThumb.style.top = `${(1 - selectedHsv.v) * 100}%`;
  hueInput.value = Math.round(selectedHsv.h);
  document.getElementById("color-picker-label").textContent = `Choose Color ${activeColorSlot}`;
  document.getElementById("color-swatch").style.backgroundColor = activeColor;
  document.getElementById("color-value").textContent = activeColor.toUpperCase();
  document.getElementById("color-1-swatch").style.backgroundColor = selectedColor;
  document.getElementById("color-2-swatch").style.backgroundColor = selectedSecondColor;
  color1Button.setAttribute("aria-pressed", String(activeColorSlot === 1));
  color2Button.setAttribute("aria-pressed", String(activeColorSlot === 2));
  color2Button.disabled = !useSecondColor;
  secondColorToggle.checked = useSecondColor;
}

function updateSelectedColor() {
  const color = hsvToHex(selectedHsv);
  if (activeColorSlot === 1) selectedColor = color;
  else selectedSecondColor = color;
  updateColorPickerDisplay();
  updateOrnamentPreview();
}

function selectColorSlot(slot) {
  if (slot === 2 && !useSecondColor) return;
  activeColorSlot = slot;
  selectedHsv = hexToHsv(slot === 1 ? selectedColor : selectedSecondColor);
  updateColorPickerDisplay();
  updateOrnamentPreview();
}

color1Button.addEventListener("click", () => selectColorSlot(1));
color2Button.addEventListener("click", () => selectColorSlot(2));

function updateColorFromPointer(event) {
  const bounds = colorArea.getBoundingClientRect();
  selectedHsv.s = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
  selectedHsv.v = 1 - Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
  updateSelectedColor();
}

colorArea.addEventListener("pointerdown", (event) => {
  colorArea.setPointerCapture(event.pointerId);
  updateColorFromPointer(event);
});
colorArea.addEventListener("pointermove", (event) => {
  if (colorArea.hasPointerCapture(event.pointerId)) updateColorFromPointer(event);
});
colorArea.addEventListener("keydown", (event) => {
  const step = event.shiftKey ? 0.1 : 0.02;
  if (event.key === "ArrowLeft") selectedHsv.s -= step;
  else if (event.key === "ArrowRight") selectedHsv.s += step;
  else if (event.key === "ArrowUp") selectedHsv.v += step;
  else if (event.key === "ArrowDown") selectedHsv.v -= step;
  else return;

  event.preventDefault();
  selectedHsv.s = Math.max(0, Math.min(1, selectedHsv.s));
  selectedHsv.v = Math.max(0, Math.min(1, selectedHsv.v));
  updateSelectedColor();
});
hueInput.addEventListener("input", () => {
  selectedHsv.h = Number(hueInput.value);
  updateSelectedColor();
});
updateSelectedColor();

document.querySelector("emoji-picker").addEventListener("emoji-click", (e) => {
  selectedEmoji = e.detail.unicode;
  updateOrnamentPreview();
});

function updatePressedButtons(group, selectedButton) {
  group.querySelectorAll(".option-button").forEach((button) => {
    button.setAttribute("aria-pressed", String(button === selectedButton));
  });
}

const shapeOptions = document.getElementById("shape-options");
shapeOptions.addEventListener("click", (event) => {
  const button = event.target.closest("[data-shape]");
  if (!button) return;
  selectedShape = button.dataset.shape;
  updatePressedButtons(shapeOptions, button);
  updateOrnamentPreview();
});

const finishOptions = document.getElementById("finish-options");
finishOptions.addEventListener("click", (event) => {
  const button = event.target.closest("[data-finish]");
  if (!button) return;
  selectedFinish = button.dataset.finish;
  updatePressedButtons(finishOptions, button);
  updateOrnamentPreview();
});

patternSelect.addEventListener("change", () => {
  selectedPattern = patternSelect.value;
  if (selectedPattern !== "solid") {
    useSecondColor = true;
  }
  updateColorPickerDisplay();
  updateOrnamentPreview();
});

secondColorToggle.addEventListener("change", () => {
  useSecondColor = secondColorToggle.checked;
  if (useSecondColor && selectedPattern === "solid") {
    selectedPattern = "gradient-horizontal";
    patternSelect.value = selectedPattern;
  }
  if (!useSecondColor && selectedPattern !== "solid") {
    selectedPattern = "solid";
    patternSelect.value = selectedPattern;
  }
  if (!useSecondColor && activeColorSlot === 2) {
    activeColorSlot = 1;
    selectedHsv = hexToHsv(selectedColor);
  }
  updateColorPickerDisplay();
  updateOrnamentPreview();
});

document.querySelectorAll(".option-strip").forEach((strip) => {
  strip.addEventListener("wheel", (event) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    const maxScroll = strip.scrollWidth - strip.clientWidth;
    const nextScroll = Math.max(0, Math.min(maxScroll, strip.scrollLeft + event.deltaY));
    if (nextScroll === strip.scrollLeft) return;
    strip.scrollLeft = nextScroll;
    event.preventDefault();
  }, { passive: false });
});

const decorationOptions = document.getElementById("decoration-options");
decorationOptions.addEventListener("click", (event) => {
  const button = event.target.closest("[data-decoration]");
  if (!button) return;
  const decoration = button.dataset.decoration;
  if (selectedDecorations.has(decoration)) selectedDecorations.delete(decoration);
  else selectedDecorations.add(decoration);
  button.setAttribute("aria-pressed", String(selectedDecorations.has(decoration)));
  updateOrnamentPreview();
});

function getRandomTreeCoordinate() {
  return findFreeTreeCoordinate(null, Math.random);
}

document.getElementById("submit-btn").onclick = async () => {
  errorMsg.textContent = "";
  if (!currentUser) return (errorMsg.textContent = "Connecting... try again in a second.");

  const rawName = nameInput.value.trim().toUpperCase();

  if (!rawName) {
    return (errorMsg.textContent = "Enter a name.");
  }
  if (!NAME_PATTERN.test(rawName)) {
    return (errorMsg.textContent = "Use letters, numbers, underscores, and periods only.");
  }
  if (rawName.length > MAX_NAME_LENGTH) {
    return (errorMsg.textContent = `Name must be 1-${MAX_NAME_LENGTH} characters.`);
  }

  // Rule 2: Profanity check (strips separators so formatted variants are caught)
  const stripped = rawName.replace(/[._]/g, "").toLowerCase();
  if (BANNED_WORDS.some((bad) => stripped.includes(bad))) {
    return (errorMsg.textContent = "That name is not allowed.");
  }

  // Rule 3: Check if name is already taken
  const nameRef = ref(db, `ornaments/${getOrnamentKey(rawName)}`);
  let existing;
  try {
    existing = await get(nameRef);
  } catch (err) {
    console.error("Could not check name availability.", err);
    return (errorMsg.textContent = "Could not check the name. Try again.");
  }
  if (existing.exists()) {
    return (errorMsg.textContent = "Name already chosen.");
  }

  // Generate a random position
  const pos = getRandomTreeCoordinate();
  if (!pos) {
    return (errorMsg.textContent = "The tree is full right now. Please try again later.");
  }
  const dateStr = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  try {
    // Save ornament under its unique name (short keys save massive bandwidth!)
    await set(nameRef, {
      x: pos.x,
      y: pos.y,
      c: selectedColor,
      c2: useSecondColor ? selectedSecondColor : selectedColor,
      e: selectedEmoji,
      s: selectedShape,
      f: selectedFinish,
      p: selectedPattern,
      a: Array.from(selectedDecorations).join(","),
      d: dateStr,
      t: SERVER_TIMESTAMP,
      u: currentUser.uid
    });

    // Mark user as having placed an ornament
    await set(ref(db, `users/${currentUser.uid}`), rawName);

    modal.classList.add("hidden");
    const btn = document.getElementById("open-modal-btn");
    btn.disabled = true;
    btn.textContent = "✅ Ornament Added!";
  } catch (err) {
    console.error("Could not save ornament.", err);
    errorMsg.textContent = "Error saving. You may have already added one.";
  }
};

window.addEventListener("resize", () => {
  cancelCameraAnimation();
  const previousSceneCenter = getSceneCenterX();
  const previousHeight = height;
  resizeCanvas();
  if (cameraInteracted) {
    camera.x += getSceneCenterX() - previousSceneCenter;
    camera.y += (height - previousHeight) / 2;
    constrainCamera();
  } else {
    camera = createInitialCamera();
  }
  draw();
});

draw();
document.fonts.ready.then(() => {
  draw();
  updateOrnamentPreview();
});


