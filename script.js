
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";

import {
  getAuth,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

import {
  getDatabase,
  ref,
  set,
  get,
  push,
  update,
  onValue
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

// ======================================
// FIREBASE CONFIGURATION
// ======================================

const firebaseConfig = {
  apiKey: "AIzaSyAv7Eon51i_kPUzozt68E3Vl-9sWSPFI0w",
  authDomain: "enjoy-stevella-bingo.firebaseapp.com",
  databaseURL: "https://enjoy-stevella-bingo-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "enjoy-stevella-bingo",
  storageBucket: "enjoy-stevella-bingo.firebasestorage.app",
  messagingSenderId: "446783280374",
  appId: "1:446783280374:web:c9ad0b15417f0119a748d7"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

const ADMIN_UID = "BAQFVkveyjgSOAowwCfAicZTgY42";

const $ = id => document.getElementById(id);

// ======================================
// WINNING PATTERNS
// ======================================

const patterns = {
  topLine: "Top Line",
  middleLine: "Middle Line",
  bottomLine: "Bottom Line",
  anyOneLine: "Any One Line",
  twoLines: "Two Lines",
  fourCorners: "4 Corners",
  sixCorners: "6 Corners",
  fullHouse: "Full House"
};

// ======================================
// APP STATE
// ======================================

let currentUser = null;
let calledNumbers = [];
let playerTickets = [];
let currentPattern = "";
let currentRoundId = "";
let patternStarted = false;
let claimPending = false;
let latestClaimStatus = "";
let latestClaimRound = "";
let listeners = [];
let currentSettings = {};

let seenAnnouncementIds = new Set();
let announcementsInitialized = false;

let seenAdminClaimIds = new Set();
let adminClaimsInitialized = false;

let locallyCelebratedClaimIds = new Set();

let soundEnabled = false;
let audioContext = null;
let lastAnnouncedNumber = null;
let lastAnnouncedRound = "";
let playerGameListenerInitialized = false;

// ======================================
// GENERAL HELPERS
// ======================================

function show(id, visible) {
  if ($(id)) $(id).hidden = !visible;
}

function message(id, text) {
  if ($(id)) $(id).textContent = text;
}

function isAdmin() {
  return currentUser?.uid === ADMIN_UID;
}

function stopListeners() {
  listeners.forEach(stop => stop());
  listeners = [];
}

function listen(path, callback) {
  const stop = onValue(
    ref(db, path),
    callback,
    error => console.error(`Firebase error at ${path}:`, error)
  );

  listeners.push(stop);
}

function escapeText(value) {
  return String(value ?? "");
}

function playerPath(uid) {
  return `playerPrivate/${uid}`;
}

function playerPaymentPath(uid) {
  return `playerPaymentRequests/${uid}`;
}

function adminPaymentPath(uid) {
  return `adminPaymentRequests/${uid}`;
}

function playerClaimPath(uid, claimId) {
  return `playerClaims/${uid}/${claimId}`;
}

function adminClaimPath(uid, claimId) {
  return `claims/${uid}/${claimId}`;
}

function addFields(updates, path, data) {
  Object.entries(data).forEach(([field, value]) => {
    updates[`${path}/${field}`] = value;
  });
}

// ======================================
// PLAYER SOUND
// ======================================

function speak(text) {
  if (!isAdmin() && !soundEnabled) return;
  if (!("speechSynthesis" in window)) return;

  speechSynthesis.cancel();

  const speech = new SpeechSynthesisUtterance(text);
  speech.rate = 0.9;
  speech.pitch = 1;
  speech.volume = 1;

  const voices = speechSynthesis.getVoices();

  const femaleVoice = voices.find(voice =>
    /female|zira|samantha|susan|karen/i.test(voice.name)
  );

  if (femaleVoice) speech.voice = femaleVoice;

  speechSynthesis.speak(speech);
}

function playCelebrationSound() {
  if (!soundEnabled || !audioContext) return;

  if (audioContext.state === "suspended") {
    audioContext.resume().catch(() => {});
  }

  const notes = [523.25, 659.25, 783.99, 1046.5];

  notes.forEach((frequency, index) => {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = "sine";
    oscillator.frequency.value = frequency;

    gain.gain.setValueAtTime(
      0.0001,
      audioContext.currentTime + index * 0.16
    );

    gain.gain.exponentialRampToValueAtTime(
      0.2,
      audioContext.currentTime + index * 0.16 + 0.03
    );

    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      audioContext.currentTime + index * 0.16 + 0.3
    );

    oscillator.connect(gain);
    gain.connect(audioContext.destination);

    oscillator.start(audioContext.currentTime + index * 0.16);
    oscillator.stop(audioContext.currentTime + index * 0.16 + 0.32);
  });
}

async function enablePlayerSound() {
  try {
    const AudioContextClass =
      window.AudioContext || window.webkitAudioContext;

    if (AudioContextClass && !audioContext) {
      audioContext = new AudioContextClass();
    }

    if (audioContext && audioContext.state === "suspended") {
      await audioContext.resume();
    }

    soundEnabled = true;

    const button = $("playerSoundBtn");

    if (button) {
      button.textContent = "🔊 SOUND ENABLED";
      button.style.backgroundColor = "#16803c";
    }

    speak("Welcome to Enjoy Stevella Bingo. Good luck!");

  } catch (error) {
    console.error("Could not enable player sound:", error);
    alert("Could not enable sound. Please check your browser settings.");
  }
}

function createPlayerSoundButton() {
  if ($("playerSoundBtn") || !$("playerSection")) return;

  const button = document.createElement("button");

  button.id = "playerSoundBtn";
  button.textContent = "🔊 ENABLE SOUND";
  button.style.margin = "10px";
  button.style.padding = "12px 18px";
  button.style.backgroundColor = "#16803c";
  button.style.color = "#ffffff";
  button.style.fontWeight = "bold";
  button.style.border = "none";
  button.style.borderRadius = "8px";

  button.onclick = enablePlayerSound;

  $("playerSection").prepend(button);
}

// ======================================
// BINGO FIREWORKS
// ======================================

function addCelebrationStyles() {
  if ($("bingoCelebrationStyles")) return;

  const style = document.createElement("style");
  style.id = "bingoCelebrationStyles";

  style.textContent = `
    #bingoCelebrationOverlay {
      position: fixed;
      inset: 0;
      z-index: 999999;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      pointer-events: none;
      background: rgba(0, 0, 0, 0.58);
      animation: bingoOverlayFade 5s ease forwards;
    }

    #bingoCelebrationMessage {
      position: relative;
      z-index: 3;
      color: #fff;
      font-size: clamp(38px, 9vw, 82px);
      font-weight: 1000;
      text-align: center;
      padding: 20px;
      text-shadow:
        0 0 10px #ffdf00,
        0 0 22px #ff7b00,
        0 0 38px #ff008c;
      animation: bingoMessagePop 0.65s ease-out;
    }

    .bingo-firework {
      position: absolute;
      width: 8px;
      height: 8px;
      left: var(--x);
      top: var(--y);
      border-radius: 50%;
      background: var(--color);
      box-shadow: 0 0 12px 4px var(--color);
      animation: bingoFireworkBurst 1.5s ease-out forwards;
    }

    @keyframes bingoFireworkBurst {
      0% {
        opacity: 1;
        transform: translate(0, 0) scale(0.3);
      }
      100% {
        opacity: 0;
        transform: translate(var(--dx), var(--dy)) scale(1.2);
      }
    }

    @keyframes bingoMessagePop {
      0% {
        opacity: 0;
        transform: scale(0.3) rotate(-8deg);
      }
      70% {
        opacity: 1;
        transform: scale(1.12) rotate(2deg);
      }
      100% {
        opacity: 1;
        transform: scale(1) rotate(0);
      }
    }

    @keyframes bingoOverlayFade {
      0%, 75% { opacity: 1; }
      100% { opacity: 0; }
    }

    @media (max-width: 600px) {
      #bingoCelebrationMessage {
        font-size: 42px;
      }
    }
  `;

  document.head.appendChild(style);
}

let celebrationTimer = null;

function showBingoCelebration(playerName = "") {
  playCelebrationSound();
  addCelebrationStyles();

  const oldOverlay = $("bingoCelebrationOverlay");

  if (oldOverlay) oldOverlay.remove();

  if (celebrationTimer) {
    clearTimeout(celebrationTimer);
  }

  const overlay = document.createElement("div");
  overlay.id = "bingoCelebrationOverlay";

  const heading = document.createElement("div");
  heading.id = "bingoCelebrationMessage";
  heading.textContent = "🎆 BINGO! 🎆";

  if (playerName) {
    const name = document.createElement("div");

    name.textContent = `${playerName} called BINGO!`;
    name.style.fontSize = "clamp(18px, 4vw, 30px)";
    name.style.marginTop = "12px";
    name.style.textShadow = "0 0 12px #ffdf00";

    heading.appendChild(name);
  }

  overlay.appendChild(heading);

  const colors = [
    "#ff1744",
    "#ffea00",
    "#00e5ff",
    "#76ff03",
    "#e040fb",
    "#ff9100",
    "#ffffff"
  ];

  const burstPositions = [
    [15, 22],
    [50, 15],
    [85, 22],
    [20, 70],
    [80, 70],
    [50, 85]
  ];

  burstPositions.forEach(([x, y]) => {
    for (let i = 0; i < 10; i++) {
      const spark = document.createElement("span");

      spark.className = "bingo-firework";

      const angle = (Math.PI * 2 * i) / 10;
      const distance = 55 + Math.random() * 95;

      spark.style.setProperty("--x", `${x}%`);
      spark.style.setProperty("--y", `${y}%`);
      spark.style.setProperty("--dx", `${Math.cos(angle) * distance}px`);
      spark.style.setProperty("--dy", `${Math.sin(angle) * distance}px`);

      spark.style.setProperty(
        "--color",
        colors[Math.floor(Math.random() * colors.length)]
      );

      spark.style.animationDelay = `${Math.random() * 0.35}s`;

      overlay.appendChild(spark);
    }
  });

  document.body.appendChild(overlay);

  celebrationTimer = setTimeout(() => {
    overlay.remove();
    celebrationTimer = null;
  }, 5000);
}

// ======================================
// LOGIN
// ======================================

$("adminLoginBtn").onclick = () => {
  show("loginForm", true);
};

$("submitAdminLogin").onclick = async () => {
  try {
    await signInWithEmailAndPassword(
      auth,
      $("adminEmail").value.trim(),
      $("adminPassword").value
    );

    message("loginMessage", "");
  } catch (error) {
    message("loginMessage", "Login failed: " + error.message);
  }
};

$("playerLoginBtn").onclick = async () => {
  try {
    await signInAnonymously(auth);
  } catch (error) {
    message("loginMessage", "Player login failed: " + error.message);
  }
};

$("adminLogoutBtn").onclick = () => signOut(auth);
$("playerLogoutBtn").onclick = () => signOut(auth);

// ======================================
// AUTHENTICATION
// ======================================

onAuthStateChanged(auth, user => {
  stopListeners();

  currentUser = user;

  playerTickets = [];
  calledNumbers = [];
  currentPattern = "";
  currentRoundId = "";
  patternStarted = false;
  claimPending = false;
  latestClaimStatus = "";
  latestClaimRound = "";
  currentSettings = {};

  seenAnnouncementIds = new Set();
  announcementsInitialized = false;

  seenAdminClaimIds = new Set();
  adminClaimsInitialized = false;

  locallyCelebratedClaimIds = new Set();

  soundEnabled = false;
  lastAnnouncedNumber = null;
  lastAnnouncedRound = "";
  playerGameListenerInitialized = false;
  audioContext = null;

  show("loginSection", !user);
  show("adminSection", false);
  show("playerSection", false);

  if (!user) return;

  if (isAdmin()) {
    show("adminSection", true);
    startAdmin();
  } else {
    show("playerSection", true);
    startPlayer();
  }
});

// ======================================
// RANDOM 90-BALL TICKET GENERATOR
// ======================================

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }

  return array;
}

function generateTicket() {
  let selectedRows;

  do {
    selectedRows = [];

    for (let row = 0; row < 3; row++) {
      const columns = shuffle(
        Array.from({ length: 9 }, (_, i) => i)
      );

      selectedRows.push(columns.slice(0, 5));
    }
  } while (
    Array.from({ length: 9 }, (_, col) =>
      selectedRows.some(row => row.includes(col))
    ).some(present => !present)
  );

  const ticket = Array.from(
    { length: 3 },
    () => Array(9).fill(null)
  );

  for (let col = 0; col < 9; col++) {
    const rows = [0, 1, 2].filter(row =>
      selectedRows[row].includes(col)
    );

    const min = col === 0 ? 1 : col * 10;
    const max = col === 8 ? 90 : col * 10 + 9;

    const available = [];

    for (let n = min; n <= max; n++) {
      available.push(n);
    }

    shuffle(available);

    const numbers = available
      .slice(0, rows.length)
      .sort((a, b) => a - b);

    rows.sort((a, b) => a - b);

    rows.forEach((row, index) => {
      ticket[row][col] = numbers[index];
    });
  }

  return ticket;
}

function generateTickets(count) {
  return Array.from({ length: count }, () => generateTicket());
}

function normalizeTickets(data) {
  if (!data) return [];

  const tickets = Array.isArray(data)
    ? data
    : Object.keys(data)
        .sort((a, b) => Number(a) - Number(b))
        .map(key => data[key]);

  return tickets.map(ticket => {
    const rows = Array.isArray(ticket)
      ? ticket
      : Object.keys(ticket || {})
          .sort((a, b) => Number(a) - Number(b))
          .map(key => ticket[key]);

    return Array.from({ length: 3 }, (_, row) => {
      const cells = Array.isArray(rows[row])
        ? rows[row]
        : Object.keys(rows[row] || {})
            .sort((a, b) => Number(a) - Number(b))
            .map(key => rows[row][key]);

      return Array.from(
        { length: 9 },
        (_, col) => cells[col] ?? null
      );
    });
  });
}

// ======================================
// NUMBER BOARDS
// ======================================

function drawBoard(id) {
  if (!$(id)) return;

  const board = $(id);
  board.innerHTML = "";

  for (let n = 1; n <= 90; n++) {
    const cell = document.createElement("div");

    cell.className = "number-cell";
    cell.textContent = n;

    if (calledNumbers.includes(n)) {
      cell.classList.add("called");
    }

    board.appendChild(cell);
  }
}

// ======================================
// PLAYER TICKET DISPLAY
// ======================================

function displayTickets() {
  if (!$("playerTickets")) return;

  const container = $("playerTickets");
  container.innerHTML = "";

  playerTickets.forEach((ticket, index) => {
    const wrapper = document.createElement("div");
    wrapper.className = "ticket";

    const heading = document.createElement("h4");
    heading.textContent = `Ticket ${index + 1}`;

    wrapper.appendChild(heading);

    const grid = document.createElement("div");

    grid.className = "ticket-grid";
    grid.style.display = "grid";
    grid.style.gridTemplateColumns = "repeat(9, minmax(0, 1fr))";
    grid.style.gridTemplateRows = "repeat(3, minmax(35px, auto))";
    grid.style.gridAutoFlow = "row";
    grid.style.width = "100%";
    grid.style.gap = "4px";

    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 9; col++) {
        const number = ticket?.[row]?.[col] ?? null;

        const cell = document.createElement("div");

        cell.className = "ticket-cell";
        cell.textContent = number ?? "";

        if (number !== null && calledNumbers.includes(number)) {
          cell.classList.add("called");
        }

        grid.appendChild(cell);
      }
    }

    wrapper.appendChild(grid);
    container.appendChild(wrapper);
  });

  updateTicketSelector();
}

// ======================================
// TICKET SELECTOR AND BINGO BUTTON POSITION
// ======================================

function createTicketSelector() {
  const bingoButton = $("bingoBtn");
  const numberBoard = $("playerNumberBoard");

  if (!bingoButton || !numberBoard) return;

  // Reuse the existing label instead of creating duplicates.
  let label = $("ticketChoiceLabel");

  if (!label) {
    label = document.createElement("label");
    label.id = "ticketChoiceLabel";
    label.htmlFor = "ticketChoice";
    label.textContent = "Choose the ticket you are claiming with:";
  }

  // Reuse the existing ticket selector.
  let select = $("ticketChoice");

  if (!select) {
    select = document.createElement("select");
    select.id = "ticketChoice";
    select.disabled = true;
  }

  // Find the Called Numbers Board heading.
  const previous = numberBoard.previousElementSibling;

  const anchor =
    previous && previous.tagName === "H3"
      ? previous
      : numberBoard;

  const parent = anchor.parentNode;

  if (!parent) return;

  // Place everything above the Called Numbers Board heading.
  parent.insertBefore(label, anchor);
  parent.insertBefore(select, anchor);
  parent.insertBefore(bingoButton, anchor);

  const status = $("claimStatus");

  if (status) {
    parent.insertBefore(status, anchor);
  }
}

function updateTicketSelector() {
  createTicketSelector();

  const select = $("ticketChoice");

  if (!select) return;

  select.innerHTML = "";

  playerTickets.forEach((ticket, index) => {
    const option = document.createElement("option");

    option.value = index;
    option.textContent = `Ticket ${index + 1}`;

    select.appendChild(option);
  });

  select.disabled = playerTickets.length === 0;
}

// ======================================
// WINNING PATTERN CHECKER
// ======================================

function filledRow(ticket, row) {
  return ticket[row].filter(number => number !== null);
}

function checkPattern(ticket, pattern, numbers = calledNumbers) {
  if (!Array.isArray(ticket) || ticket.length !== 3) {
    return false;
  }

  const isCalled = number => numbers.includes(number);

  const allNumbers = ticket.flat().filter(n => n !== null);

  const lines = [0, 1, 2].map(row => {
    const rowNumbers = filledRow(ticket, row);

    return rowNumbers.length === 5 &&
      rowNumbers.every(isCalled);
  });

  const top = filledRow(ticket, 0);
  const bottom = filledRow(ticket, 2);

  const fourCorners = [
    top[0],
    top[top.length - 1],
    bottom[0],
    bottom[bottom.length - 1]
  ];

  const sixCorners = [];

  for (let row = 0; row < 3; row++) {
    const rowNumbers = filledRow(ticket, row);

    sixCorners.push(
      rowNumbers[0],
      rowNumbers[rowNumbers.length - 1]
    );
  }

  switch (pattern) {
    case "topLine":
      return lines[0];

    case "middleLine":
      return lines[1];

    case "bottomLine":
      return lines[2];

    case "anyOneLine":
      return lines.some(Boolean);

    case "twoLines":
      return lines.filter(Boolean).length >= 2;

    case "fourCorners":
      return fourCorners.every(isCalled);

    case "sixCorners":
      return sixCorners.every(isCalled);

    case "fullHouse":
      return allNumbers.length === 15 &&
        allNumbers.every(isCalled);

    default:
      return false;
  }
}

// ======================================
// GAME LISTENER
// ======================================

function listenToGame() {
  listen("game/current", snapshot => {
    const game = snapshot.val() || {};

    calledNumbers = game.calledNumbers || [];
    currentPattern = game.pattern || "";
    currentRoundId = game.roundId || "";
    patternStarted = game.patternStarted === true;

    if ($("currentNumber")) {
      $("currentNumber").textContent = game.currentNumber || "--";
    }

    if ($("playerCurrentNumber")) {
      $("playerCurrentNumber").textContent = game.currentNumber || "--";
    }

    message(
      "adminPatternStatus",
      patternStarted
        ? `Active pattern: ${patterns[currentPattern] || "Unknown"}`
        : "No pattern started."
    );

    message(
      "playerPattern",
      patternStarted
        ? `Winning pattern: ${patterns[currentPattern] || "Unknown"}`
        : "Waiting for the admin to start a pattern."
    );

    if (!isAdmin()) {
      const newRound = game.roundId || "";
      const newNumber = game.currentNumber ?? null;

      if (playerGameListenerInitialized) {
        if (newRound && newRound !== lastAnnouncedRound) {
          if (game.patternStarted === true) {
            speak(
              `${patterns[game.pattern] || "New pattern"}! ` +
              "Get your tickets ready!"
            );
          }

          lastAnnouncedRound = newRound;
          lastAnnouncedNumber = newNumber;

        } else if (
          newRound &&
          newNumber !== null &&
          newNumber !== lastAnnouncedNumber
        ) {
          speak(`Number ${newNumber}`);
          lastAnnouncedNumber = newNumber;
        }
      } else {
        lastAnnouncedRound = newRound;
        lastAnnouncedNumber = newNumber;
        playerGameListenerInitialized = true;
      }
    }

    drawBoard("adminNumberBoard");
    drawBoard("playerNumberBoard");

    displayTickets();
    updateBingoButton();
  });
}

// ======================================
// GAME SETTINGS
// ======================================

function listenToSettings() {
  listen("settings/current", snapshot => {
    currentSettings = snapshot.val() || {};

    if (isAdmin()) {
      if ($("prizeDescription")) {
        $("prizeDescription").value = currentSettings.prize || "";
      }

      if ($("ticketPrice")) {
        $("ticketPrice").value = currentSettings.ticketPrice ?? "";
      }

      if ($("maxPlayers")) {
        $("maxPlayers").value = currentSettings.maxPlayers ?? "";
      }

      if ($("paymentInstructions")) {
        $("paymentInstructions").value =
          currentSettings.paymentInstructions || "";
      }
    }

    if ($("gameDetails")) {
      $("gameDetails").textContent =
        `Prize: ${currentSettings.prize || "To be announced"} | ` +
        `Ticket price: $${currentSettings.ticketPrice || 0} SBD | ` +
        `${currentSettings.paymentInstructions || ""}`;
    }
  });
}

$("saveSettingsBtn").onclick = async () => {
  if (!isAdmin()) return;

  const ticketPrice = Number($("ticketPrice").value);
  const maxPlayers = Number($("maxPlayers").value);

  if (!Number.isFinite(ticketPrice) || ticketPrice < 0) {
    alert("Please enter a valid ticket price.");
    return;
  }

  if (!Number.isInteger(maxPlayers) || maxPlayers < 1) {
    alert("Please enter a valid maximum number of players.");
    return;
  }

  try {
    await set(ref(db, "settings/current"), {
      prize: $("prizeDescription").value.trim(),
      ticketPrice,
      maxPlayers,
      paymentInstructions: $("paymentInstructions").value.trim()
    });

    alert("Game settings saved.");
  } catch (error) {
    alert("Could not save settings: " + error.message);
  }
};

// ======================================
// START NEW GAME BUTTON
// ======================================

function createStartNewGameButton() {
  const anchor = $("startPatternBtn");

  if (!anchor || $("startNewGameBtn")) return;

  const button = document.createElement("button");

  button.id = "startNewGameBtn";
  button.textContent = "START NEW GAME";

  button.style.margin = "10px";
  button.style.backgroundColor = "#b42368";
  button.style.color = "#ffffff";

  button.onclick = startNewGame;

  anchor.insertAdjacentElement("afterend", button);
}

async function startNewGame() {
  if (!isAdmin()) return;

  if (!confirm(
    "Start a new game? Current player tickets, payment requests and claims will be cleared. Previous winner announcements will remain visible."
  )) return;

  try {
    const [
      gameSnap,
      playersSnap,
      requestsSnap,
      claimsSnap,
      announcementsSnap
    ] = await Promise.all([
      get(ref(db, "game/current")),
      get(ref(db, "players")),
      get(ref(db, "adminPaymentRequests")),
      get(ref(db, "claims")),
      get(ref(db, "announcements"))
    ]);

    const game = gameSnap.val() || {};
    const players = playersSnap.val() || {};
    const requests = requestsSnap.val() || {};
    const claims = claimsSnap.val() || {};
    const announcements = announcementsSnap.val() || {};

    const historyId = push(ref(db, "gameHistory")).key;

    const history = {
      savedAt: Date.now(),
      game,
      players,
      paymentRequests: requests,
      claims,
      announcements
    };

    await set(ref(db, `gameHistory/${historyId}`), history);

    const uids = new Set([
      ...Object.keys(players),
      ...Object.keys(requests),
      ...Object.keys(claims)
    ]);

    const updates = {};

    uids.forEach(uid => {
      updates[`playerPrivate/${uid}`] = null;
      updates[`players/${uid}`] = null;
      updates[`playerPaymentRequests/${uid}`] = null;
      updates[`adminPaymentRequests/${uid}`] = null;
      updates[`claims/${uid}`] = null;
      updates[`playerClaims/${uid}`] = null;
    });

    updates["game/current"] = {
      roundId: "",
      pattern: "",
      patternStarted: false,
      calledNumbers: [],
      currentNumber: null
    };

    await update(ref(db), updates);

    alert(
      "New game started! Previous game records have been saved. Players can now request new tickets."
    );

  } catch (error) {
    console.error("New game error:", error);

    alert(
      "Could not complete the new game: " + error.message +
      "\nPlease check the game before trying again."
    );
  }
}

// ======================================
// ADMIN STARTUP
// ======================================

function startAdmin() {
  createStartNewGameButton();

  listenToGame();
  listenToSettings();

  listen("adminPaymentRequests", snapshot => {
    displayPaymentRequests(snapshot.val() || {});
  });

  listen("players", snapshot => {
    displayPlayers(snapshot.val() || {});
  });

  listen("claims", snapshot => {
    const claimsData = snapshot.val() || {};

    displayClaims(claimsData);

    if (!adminClaimsInitialized) {
      Object.entries(claimsData).forEach(([uid, userClaims]) => {
        Object.keys(userClaims || {}).forEach(claimId => {
          seenAdminClaimIds.add(`${uid}/${claimId}`);
        });
      });

      adminClaimsInitialized = true;
      return;
    }

    Object.entries(claimsData).forEach(([uid, userClaims]) => {
      Object.entries(userClaims || {}).forEach(([claimId, claim]) => {
        const uniqueId = `${uid}/${claimId}`;

        if (seenAdminClaimIds.has(uniqueId)) return;

        seenAdminClaimIds.add(uniqueId);

        if (claim?.status === "Pending") {
          publishAnnouncement(
            `🎆 BINGO! ${claim.playerName || "A player"} has called BINGO! 🎆`,
            null,
            "bingo-claim",
            {
              uid,
              claimId,
              playerName: claim.playerName || "Player"
            }
          ).catch(error => {
            console.error("Could not publish BINGO celebration:", error);
          });
        }
      });
    });
  });

  listen("announcements", snapshot => {
    displayAnnouncements(
      snapshot.val() || {},
      "adminAnnouncements",
      "adminVerifiedWinners"
    );
  });
}

// ======================================
// START A NEW ROUND
// ======================================

$("startPatternBtn").onclick = async () => {
  if (!isAdmin()) return;

  const pattern = $("patternSelect").value;

  if (!patterns[pattern]) {
    alert("Please select a winning pattern.");
    return;
  }

  const roundId = push(ref(db, "game/rounds")).key;

  try {
    await set(ref(db, "game/current"), {
      roundId,
      pattern,
      patternStarted: true,
      calledNumbers: [],
      currentNumber: null,
      startedAt: Date.now()
    });

    speak(
      `${patterns[pattern]}! Get your tickets ready! ` +
      "The game is about to begin!"
    );
  } catch (error) {
    alert("Could not start the round: " + error.message);
  }
};

// ======================================
// CALL NEXT NUMBER
// ======================================

$("nextNumberBtn").onclick = async () => {
  if (!isAdmin()) return;

  try {
    const snapshot = await get(ref(db, "game/current"));
    const game = snapshot.val() || {};

    if (!game.patternStarted || !game.roundId) {
      alert("Please start a new pattern first.");
      return;
    }

    const alreadyCalled = game.calledNumbers || [];
    const available = [];

    for (let n = 1; n <= 90; n++) {
      if (!alreadyCalled.includes(n)) {
        available.push(n);
      }
    }

    if (available.length === 0) {
      alert("All 90 numbers have been called.");
      return;
    }

    const number =
      available[Math.floor(Math.random() * available.length)];

    await update(ref(db, "game/current"), {
      calledNumbers: [...alreadyCalled, number],
      currentNumber: number
    });

    speak(`Number ${number}`);

  } catch (error) {
    alert("Could not call the next number: " + error.message);
  }
};

$("testVoiceBtn").onclick = () => {
  if (!isAdmin()) return;

  speak("Welcome to Enjoy Stevella Bingo. Good luck everyone!");
};

// ======================================
// ADMIN PAYMENT REQUESTS
// ======================================

function displayPaymentRequests(data) {
  const container = $("paymentRequests");

  if (!container) return;

  container.innerHTML = "";

  Object.entries(data).forEach(([uid, request]) => {
    const item = document.createElement("div");
    const title = document.createElement("p");

    title.textContent =
      `${request.name || "Player"} — ` +
      `${request.ticketCount} ticket(s) — ` +
      `${request.status || "Unpaid"}`;

    const receipt = document.createElement("p");

    receipt.textContent = request.receiptSent
      ? "Player says receipt has been sent. Check Messenger."
      : "Waiting for receipt confirmation.";

    item.append(title, receipt);

    if (request.status !== "Paid") {
      const button = document.createElement("button");

      button.textContent = "CONFIRM PAYMENT";

      button.onclick = async () => {
        if (!isAdmin()) return;

        if (!confirm(`Have you checked ${request.name}'s payment?`)) {
          return;
        }

        try {
          const [playerSnapshot, requestSnapshot] =
            await Promise.all([
              get(ref(db, playerPath(uid))),
              get(ref(db, adminPaymentPath(uid)))
            ]);

          if (playerSnapshot.exists()) {
            alert("This player already has tickets.");
            return;
          }

          if (!requestSnapshot.exists()) {
            alert("Payment request could not be found.");
            return;
          }

          const latestRequest = requestSnapshot.val();
          const count = Number(latestRequest.ticketCount);

          if (!Number.isInteger(count) || count < 1 || count > 6) {
            alert("Invalid ticket request.");
            return;
          }

          const tickets = generateTickets(count);

          const playerData = {
            name: latestRequest.name,
            tickets,
            paid: true,
            createdAt: Date.now()
          };

          const rosterData = {
            name: latestRequest.name,
            ticketCount: count,
            paid: true,
            createdAt: Date.now()
          };

          const updates = {};

          updates[playerPath(uid)] = playerData;
          updates[`players/${uid}`] = rosterData;
          updates[`${adminPaymentPath(uid)}/status`] = "Paid";
          updates[`${playerPaymentPath(uid)}/status`] = "Paid";

          await update(ref(db), updates);

          alert(
            `${latestRequest.name}'s payment is confirmed. Tickets generated.`
          );

        } catch (error) {
          alert("Could not confirm payment: " + error.message);
        }
      };

      item.appendChild(button);
    }

    container.appendChild(item);
  });
}

// ======================================
// ADMIN PLAYER LIST
// ======================================

function displayPlayers(data) {
  const container = $("playersList");

  if (!container) return;

  container.innerHTML = "";

  Object.values(data).forEach(player => {
    const item = document.createElement("div");

    item.textContent =
      `${player.name || "Player"} — ` +
      `${player.ticketCount || 0} ticket(s) — ` +
      `${player.paid ? "Paid" : "Unpaid"}`;

    container.appendChild(item);
  });
}

// ======================================
// ADMIN BINGO CLAIMS
// ======================================

function displayClaims(data) {
  const container = $("claimsList");

  if (!container) return;

  container.innerHTML = "";

  Object.entries(data).forEach(([uid, userClaims]) => {
    Object.entries(userClaims || {}).forEach(([claimId, claim]) => {
      const item = document.createElement("div");
      const description = document.createElement("p");

      description.textContent =
        `${claim.playerName || "Player"} — ` +
        `Ticket ${Number(claim.ticketIndex) + 1} — ` +
        `${claim.status} — Round ${claim.roundId || "Unknown"}`;

      item.appendChild(description);

      if (claim.status === "Pending") {
        const approve = document.createElement("button");

        approve.textContent = "APPROVE";

        approve.onclick = async () => {
          if (!isAdmin()) return;

          try {
            const [playerSnapshot, gameSnapshot] =
              await Promise.all([
                get(ref(db, playerPath(uid))),
                get(ref(db, "game/current"))
              ]);

            const player = playerSnapshot.val();
            const game = gameSnapshot.val();

            const tickets = normalizeTickets(player?.tickets);
            const ticket = tickets[claim.ticketIndex];

            if (!player?.paid || !ticket) {
              alert("Player payment or ticket could not be verified.");
              return;
            }

            if (
              !game?.patternStarted ||
              !game.roundId ||
              claim.roundId !== game.roundId
            ) {
              alert("This claim belongs to an old or inactive round.");
              return;
            }

            if (!checkPattern(ticket, game.pattern, game.calledNumbers || [])) {
              alert("This ticket does not meet the winning pattern.");
              return;
            }

            if (!confirm(
              `Approve ${player.name}'s BINGO claim and publish their winning ticket?`
            )) return;

            const approvedAt = Date.now();
            const updates = {};

            updates[`${adminClaimPath(uid, claimId)}/status`] = "Approved";
            updates[`${adminClaimPath(uid, claimId)}/checkedAt`] = approvedAt;

            updates[`${playerClaimPath(uid, claimId)}/status`] = "Approved";
            updates[`${playerClaimPath(uid, claimId)}/checkedAt`] = approvedAt;

            updates["game/current/patternStarted"] = false;

            await update(ref(db), updates);

            await publishAnnouncement(
              `🏆 BINGO WINNER CONFIRMED! Congratulations to ${player.name}!`,
              {
                name: player.name || claim.playerName || "Player",
                pattern: patterns[game.pattern] || game.pattern,
                ticketNumber: Number(claim.ticketIndex) + 1,
                ticket,
                roundId: game.roundId,
                approvedAt
              },
              "winner"
            );

            alert("BINGO winner approved! The winning ticket is now public.");

          } catch (error) {
            alert("Could not approve claim: " + error.message);
          }
        };

        const reject = document.createElement("button");

        reject.textContent = "REJECT";

        reject.onclick = async () => {
          if (!isAdmin()) return;

          if (!confirm("Are you sure you want to reject this claim?")) {
            return;
          }

          try {
            const checkedAt = Date.now();
            const updates = {};

            updates[`${adminClaimPath(uid, claimId)}/status`] = "Rejected";
            updates[`${adminClaimPath(uid, claimId)}/checkedAt`] = checkedAt;

            updates[`${playerClaimPath(uid, claimId)}/status`] = "Rejected";
            updates[`${playerClaimPath(uid, claimId)}/checkedAt`] = checkedAt;

            await update(ref(db), updates);

            await publishAnnouncement(
              "A BINGO claim was checked and rejected. The game continues!"
            );

            alert("Claim rejected.");

          } catch (error) {
            alert("Could not reject claim: " + error.message);
          }
        };

        item.append(approve, reject);
      }

      container.appendChild(item);
    });
  });
}

// ======================================
// PUBLIC ANNOUNCEMENTS
// ======================================

async function publishAnnouncement(
  text,
  winner = null,
  type = "general",
  extra = {}
) {
  if (!isAdmin()) return;

  await push(ref(db, "announcements"), {
    message: text,
    winner,
    type,
    ...extra,
    time: Date.now()
  });
}

// ======================================
// PUBLIC WINNER VERIFICATION
// ======================================

function displayVerifiedWinners(data, containerId) {
  const container = $(containerId);

  if (!container) return;

  container.innerHTML = "";

  Object.values(data)
    .filter(entry => entry.winner && entry.winner.ticket)
    .sort((a, b) => (b.time || 0) - (a.time || 0))
    .forEach(entry => {
      const winner = entry.winner;

      const card = document.createElement("div");
      card.className = "winner-card";

      const heading = document.createElement("h3");
      heading.textContent = "🏆 BINGO WINNER APPROVED";

      const name = document.createElement("p");
      name.textContent = `Winner: ${winner.name}`;

      const pattern = document.createElement("p");
      pattern.textContent = `Winning pattern: ${winner.pattern}`;

      const ticketNumber = document.createElement("p");
      ticketNumber.textContent = `Winning ticket: ${winner.ticketNumber}`;

      const round = document.createElement("p");
      round.textContent = `Round: ${winner.roundId}`;

      const status = document.createElement("p");
      status.textContent = "STATUS: WINNER CONFIRMED";

      const grid = document.createElement("div");

      grid.className = "ticket-grid";
      grid.style.display = "grid";
      grid.style.gridTemplateColumns = "repeat(9, minmax(0, 1fr))";
      grid.style.gridTemplateRows = "repeat(3, minmax(32px, auto))";

      winner.ticket.forEach(row => {
        row.forEach(number => {
          const cell = document.createElement("div");

          cell.className = "ticket-cell";
          cell.textContent = number ?? "";

          grid.appendChild(cell);
        });
      });

      card.append(
        heading,
        name,
        pattern,
        ticketNumber,
        round,
        status,
        grid
      );

      container.appendChild(card);
    });
}

function displayAnnouncements(data, announcementId, winnerId) {
  const container = $(announcementId);

  if (container) {
    container.innerHTML = "";

    Object.values(data)
      .sort((a, b) => (b.time || 0) - (a.time || 0))
      .forEach(entry => {
        const item = document.createElement("div");

        item.textContent = escapeText(entry.message);

        container.appendChild(item);
      });
  }

  if (!announcementsInitialized) {
    Object.keys(data).forEach(id => {
      seenAnnouncementIds.add(id);
    });

    announcementsInitialized = true;

  } else {
    Object.entries(data).forEach(([id, entry]) => {
      if (seenAnnouncementIds.has(id)) return;

      seenAnnouncementIds.add(id);

      if (entry?.type === "bingo-claim") {
        const localKey = `${entry.uid}/${entry.claimId}`;

        if (!locallyCelebratedClaimIds.has(localKey)) {
          showBingoCelebration(entry.playerName || "");
        }
      }
    });
  }

  displayVerifiedWinners(data, winnerId);
}

// ======================================
// PLAYER STARTUP
// ======================================

function startPlayer() {
  createPlayerSoundButton();
  createTicketSelector();

  listenToGame();
  listenToSettings();

  listen(playerPath(currentUser.uid), snapshot => {
    const player = snapshot.val();

    playerTickets = normalizeTickets(player?.tickets);

    if (player?.name && $("playerName")) {
      $("playerName").value = player.name;
    }

    if (player?.paid) {
      message("paymentStatus", "Payment confirmed! Your tickets are ready.");
      show("receiptSentBtn", false);
    }

    displayTickets();
    updateBingoButton();
  });

  listen(playerPaymentPath(currentUser.uid), snapshot => {
    const request = snapshot.val();

    if (!request) {
      show("receiptSentBtn", false);
      return;
    }

    message(
      "paymentStatus",
      `Request received. Status: ${request.status || "Unpaid"}`
    );

    show(
      "receiptSentBtn",
      request.status !== "Paid" && !request.receiptSent
    );

    if (request.receiptSent && request.status !== "Paid") {
      message(
        "paymentStatus",
        "Receipt marked as sent. Please wait for admin confirmation."
      );
    }
  });

  listen("announcements", snapshot => {
    displayAnnouncements(
      snapshot.val() || {},
      "playerAnnouncements",
      "playerVerifiedWinners"
    );
  });

  listen(`playerClaims/${currentUser.uid}`, snapshot => {
    const claims = snapshot.val() || {};

    const entries = Object.values(claims);

    const latest = entries.sort(
      (a, b) => (b.time || 0) - (a.time || 0)
    )[0];

    if (!latest) {
      claimPending = false;
      latestClaimStatus = "";
      latestClaimRound = "";

      updateBingoButton();
      return;
    }

    latestClaimStatus = latest.status || "";
    latestClaimRound = latest.roundId || "";

    claimPending =
      latestClaimStatus === "Pending" &&
      latestClaimRound === currentRoundId;

    message("claimStatus", `Your BINGO claim: ${latestClaimStatus}`);

    updateBingoButton();
  });
}

// ======================================
// PLAYER REQUESTS TICKETS
// ======================================

$("requestTicketsBtn").onclick = async () => {
  if (!currentUser || isAdmin()) return;

  const name = $("playerName").value.trim();
  const count = Number($("ticketCount").value);

  if (!name) {
    alert("Please enter your name.");
    return;
  }

  if (!Number.isInteger(count) || count < 1 || count > 6) {
    alert("You can request between 1 and 6 tickets.");
    return;
  }

  try {
    const uid = currentUser.uid;

    const existingRequest = await get(
      ref(db, playerPaymentPath(uid))
    );

    if (existingRequest.exists()) {
      alert("You already have a request. Please contact the admin.");
      return;
    }

    const request = {
      name,
      ticketCount: count,
      status: "Unpaid",
      receiptSent: false,
      createdAt: Date.now()
    };

    const updates = {};

    addFields(updates, playerPaymentPath(uid), request);
    addFields(updates, adminPaymentPath(uid), request);

    await update(ref(db), updates);

    message(
      "paymentStatus",
      "Your request has been received. Please follow the payment instructions."
    );

    alert("Your ticket request was sent successfully!");

  } catch (error) {
    console.error("Ticket request error:", error);

    alert("Could not send request: " + error.message);
  }
};

// ======================================
// PLAYER RECEIPT BUTTON
// ======================================

$("receiptSentBtn").onclick = async () => {
  if (!currentUser || isAdmin()) return;

  try {
    const uid = currentUser.uid;

    const requestSnapshot = await get(
      ref(db, playerPaymentPath(uid))
    );

    const request = requestSnapshot.val();

    if (!request || request.status !== "Unpaid") {
      alert("There is no unpaid payment request to update.");
      return;
    }

    if (request.receiptSent === true) {
      message("paymentStatus", "Your receipt has already been marked as sent.");

      show("receiptSentBtn", false);
      return;
    }

    const updates = {};

    updates[`${playerPaymentPath(uid)}/receiptSent`] = true;
    updates[`${adminPaymentPath(uid)}/receiptSent`] = true;

    await update(ref(db), updates);

    message(
      "paymentStatus",
      "Thank you! Please wait while the admin checks your payment."
    );

    show("receiptSentBtn", false);

  } catch (error) {
    console.error("Receipt update error:", error);

    alert("Could not update receipt status: " + error.message);
  }
};

// ======================================
// PLAYER BINGO BUTTON
// ======================================

function updateBingoButton() {
  if (!$("bingoBtn")) return;

  const validRound = Boolean(currentRoundId && patternStarted);

  $("bingoBtn").disabled =
    playerTickets.length === 0 ||
    !validRound ||
    claimPending ||
    (
      latestClaimStatus === "Approved" &&
      latestClaimRound === currentRoundId
    );
}

$("bingoBtn").onclick = async () => {
  if (
    !currentUser ||
    isAdmin() ||
    !playerTickets.length ||
    !patternStarted ||
    !currentRoundId ||
    claimPending
  ) return;

  const ticketIndex = Number($("ticketChoice").value);
  const ticket = playerTickets[ticketIndex];

  if (!ticket) {
    alert("Please select one of your tickets.");
    return;
  }

  if (!checkPattern(ticket, currentPattern, calledNumbers)) {
    alert("Your ticket does not yet match the winning pattern.");
    return;
  }

  const playerName = $("playerName").value.trim() || "Player";
  const uid = currentUser.uid;

  const claimRef = push(ref(db, `claims/${uid}`));
  const claimId = claimRef.key;
  const uniqueId = `${uid}/${claimId}`;

  const claim = {
    playerName,
    ticketIndex,
    roundId: currentRoundId,
    status: "Pending",
    time: Date.now()
  };

  const updates = {};

  addFields(updates, adminClaimPath(uid, claimId), claim);
  addFields(updates, playerClaimPath(uid, claimId), claim);

  locallyCelebratedClaimIds.add(uniqueId);
  showBingoCelebration(playerName);

  claimPending = true;
  updateBingoButton();

  try {
    await update(ref(db), updates);

    latestClaimStatus = "Pending";
    latestClaimRound = currentRoundId;

    message(
      "claimStatus",
      "Your BINGO claim has been sent to the admin."
    );

    updateBingoButton();

  } catch (error) {
    console.error("BINGO claim error:", error);

    locallyCelebratedClaimIds.delete(uniqueId);

    const overlay = $("bingoCelebrationOverlay");

    if (overlay) overlay.remove();

    if (celebrationTimer) {
      clearTimeout(celebrationTimer);
      celebrationTimer = null;
    }

    claimPending = false;
    updateBingoButton();

    alert("Could not submit BINGO claim: " + error.message);
  }
};
