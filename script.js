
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
  onValue, runTransaction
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

let sessionEnded = false;
let currentUser = null;
let calledNumbers = [];
let playerTickets = [];
let currentPattern = "";
let currentRoundId = "";
let currentPatternId = "";
let currentNumber = null;
let patternStarted = false;
let claimPending = false;
let latestClaimStatus = "";
let latestClaimPattern = "";
let playerClaims = {};
let adminClaims = {};
let listeners = [];
let currentSettings = {};
let latestBingoNumber = null;

let seenAnnouncementIds = new Set();
let announcementsInitialized = false;
let seenAdminClaimIds = new Set();
let locallyCelebratedClaimIds = new Set();

let soundEnabled = false;
let audioContext = null;
let lastAnnouncedNumber = null;
let lastAnnouncedPattern = "";
let playerGameListenerInitialized = false;
let celebrationTimer = null;
let celebrationUntil = 0;
let adminBusy = false;
let submittingClaim = false;

// ======================================
// GENERAL HELPERS
// ======================================

function show(id, visible) {
  const node = $(id);
  if (!node) return;
  node.hidden = !visible;
  if (!visible) node.style.setProperty("display", "none", "important");
  else node.style.removeProperty("display");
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
    error => console.error("Firebase error:", path, error)
  );

  listeners.push(stop);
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

function element(tag, text = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function makeButton(text, action) {
  const button = element("button", text);
  button.type = "button";
  button.onclick = action;
  return button;
}

function patternIdOf(game) {
  return game.patternId || game.roundId || "";
}

function hasPendingClaims(data, game) {
  return Object.values(data || {}).some(claims =>
    Object.values(claims || {}).some(claim =>
      claim.status === "Pending" &&
      claim.roundId === game.roundId &&
      (claim.patternId || claim.roundId) === patternIdOf(game)
    )
  );
}

// ======================================
// FEMALE CALLER VOICE
// ======================================

function getFemaleVoice() {
  if (!("speechSynthesis" in window)) return null;

  const voices = speechSynthesis.getVoices();

  return voices.find(voice =>
    /^en/i.test(voice.lang) &&
    /zira|samantha|susan|karen|female|jenny|aria|libby|sonia/i.test(voice.name)
  ) || voices.find(voice =>
    /female|zira|samantha|karen/i.test(voice.name)
  ) || null;
}

function speak(text, excited = false) {
  if (!isAdmin() && !soundEnabled) return;
  if (!("speechSynthesis" in window)) return;

  if (!excited && Date.now() < celebrationUntil) return;

  speechSynthesis.cancel();

  const speech = new SpeechSynthesisUtterance(text);

  speech.lang = "en-US";
  speech.volume = 1;
  speech.rate = excited ? 0.85 : 0.9;
  speech.pitch = excited ? 1.5 : 1;

  const femaleVoice = getFemaleVoice();

  if (femaleVoice) {
    speech.voice = femaleVoice;
  }

  speechSynthesis.speak(speech);
}

function speakBingo() {
  speak("BINGO!", true);
}

// ======================================
// CELEBRATION SOUND
// ======================================

function playCelebrationSound() {
  if (!audioContext) return;

  if (audioContext.state === "suspended") {
    audioContext.resume().catch(() => {});
  }

  const notes = [
    523.25,
    659.25,
    783.99,
    1046.5
  ];

  notes.forEach((frequency, index) => {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    const start = audioContext.currentTime + index * 0.18;

    oscillator.type = "sine";
    oscillator.frequency.value = frequency;

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);

    oscillator.connect(gain);
    gain.connect(audioContext.destination);

    oscillator.start(start);
    oscillator.stop(start + 0.36);
  });
}

async function enablePlayerSound() {
  try {
    const AudioContextClass =
      window.AudioContext || window.webkitAudioContext;

    if (AudioContextClass && !audioContext) {
      audioContext = new AudioContextClass();
    }

    if (audioContext?.state === "suspended") {
      await audioContext.resume();
    }

    soundEnabled = true;

    if ($("playerSoundBtn")) {
      $("playerSoundBtn").textContent = "🔊 SOUND ENABLED";
    }

    speak("Welcome to Enjoy Stevella Bingo. Good luck!");

  } catch (error) {
    alert("Please check your browser sound settings.");
  }
}

function createPlayerSoundButton() {
  if (!$("playerSection")) return;

  let button = $("playerSoundBtn");

  if (!button) {
    button = makeButton("🔊 ENABLE SOUND", enablePlayerSound);

    button.id = "playerSoundBtn";
    button.style.margin = "10px";
    button.style.padding = "12px 18px";
    button.style.backgroundColor = "#16803c";
    button.style.color = "white";
    button.style.fontWeight = "bold";

    $("playerSection").prepend(button);
  }

  button.textContent = soundEnabled
    ? "🔊 SOUND ENABLED"
    : "🔊 ENABLE SOUND";
}

// ======================================
// FIREWORKS STYLES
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
      background: rgba(0,0,0,0.60);
      animation: bingoFade 5s forwards;
    }

    #bingoCelebrationMessage {
      position: relative;
      z-index: 3;
      color: white;
      font-size: clamp(38px, 9vw, 82px);
      font-weight: 1000;
      text-align: center;
      padding: 20px;
      text-shadow:
        0 0 10px gold,
        0 0 22px orange,
        0 0 38px #ff008c;
      animation: bingoPop 0.65s ease-out;
    }

    .bingo-firework {
      position: absolute;
      width: 9px;
      height: 9px;
      left: var(--x);
      top: var(--y);
      border-radius: 50%;
      background: var(--color);
      box-shadow: 0 0 14px 4px var(--color);
      animation: bingoBurst 1.5s ease-out forwards;
    }

    .bingo-claim-highlight {
      background: #ffdf00 !important;
      color: #111 !important;
      border: 3px solid #ff5722 !important;
      font-weight: bold !important;
      box-shadow: 0 0 12px #ffb300;
    }

    .admin-claim-card {
      border: 2px solid #e94b9b;
      border-radius: 12px;
      padding: 14px;
      margin: 14px 0;
      background: #fff7fb;
    }

    @keyframes bingoBurst {
      from {
        opacity: 1;
        transform: translate(0,0) scale(0.3);
      }
      to {
        opacity: 0;
        transform: translate(var(--dx),var(--dy)) scale(1.2);
      }
    }

    @keyframes bingoPop {
      from {
        opacity: 0;
        transform: scale(0.3);
      }
      to {
        opacity: 1;
        transform: scale(1);
      }
    }

    @keyframes bingoFade {
      0%,75% { opacity: 1; }
      100% { opacity: 0; }
    }
  `;

  document.head.appendChild(style);
}

addCelebrationStyles();

// ======================================
// BINGO FIREWORKS AND LOUD FEMALE VOICE
// ======================================

let celebrationGroup = new Map();
let celebrationGroupKey = "";
function showBingoCelebration(
  playerName = "",
  bingoNumber = null,
  pattern = "",
  claimantId = ""
) {
  const groupKey = JSON.stringify([currentRoundId,currentPatternId,pattern,bingoNumber]);
  if (celebrationGroupKey !== groupKey) { celebrationGroup.clear(); celebrationGroupKey = groupKey; }
  celebrationGroup.set(claimantId || playerName, playerName || "A player");
  const names = [...celebrationGroup.values()];
  celebrationUntil = Date.now() + 2500;

  speakBingo();
  playCelebrationSound();

  latestBingoNumber = bingoNumber;

  drawBoard("adminNumberBoard");
  drawBoard("playerNumberBoard");

  $("bingoCelebrationOverlay")?.remove();

  if (celebrationTimer) {
    clearTimeout(celebrationTimer);
  }

  const overlay = element("div");
  overlay.id = "bingoCelebrationOverlay";

  const heading = element("div", "🎆 BINGO! 🎆");
  heading.id = "bingoCelebrationMessage";

  const name = element(
    "div",
    names.length === 1 ? `${names[0]} called BINGO!` : `${names.length} players called BINGO!`
  );

  name.style.fontSize = "clamp(18px, 4vw, 30px)";
  name.style.marginTop = "12px";

  heading.appendChild(name);
  if (names.length > 1) {
    const list = element("div");
    list.style.cssText = "font-size:clamp(16px,4vw,28px);max-height:38vh;overflow:auto;pointer-events:auto;overflow-wrap:anywhere";
    names.forEach(n => list.append(element("div",n)));
    heading.appendChild(list);
  }

  if (bingoNumber !== null) {
    const number = element(
      "div",
      `BINGO NUMBER: ${bingoNumber}`
    );

    number.style.fontSize = "clamp(28px, 6vw, 48px)";
    number.style.color = "#ffdf00";

    heading.appendChild(number);
  }

  if (pattern) {
    const patternText = element(
      "div",
      patterns[pattern] || pattern
    );

    patternText.style.fontSize = "24px";
    heading.appendChild(patternText);
  }

  const pendingText = element(
    "div",
    "Waiting for admin verification"
  );

  pendingText.style.fontSize = "16px";
  heading.appendChild(pendingText);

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

  const positions = [
    [15,22],
    [50,15],
    [85,22],
    [20,70],
    [80,70],
    [50,85]
  ];

  positions.forEach(([x,y]) => {
    for (let i = 0; i < 16; i++) {
      const spark = element("span");

      spark.className = "bingo-firework";

      const angle = Math.PI * 2 * i / 16;
      const distance = 60 + Math.random() * 120;

      spark.style.setProperty("--x", `${x}%`);
      spark.style.setProperty("--y", `${y}%`);

      spark.style.setProperty(
        "--dx",
        `${Math.cos(angle) * distance}px`
      );

      spark.style.setProperty(
        "--dy",
        `${Math.sin(angle) * distance}px`
      );

      spark.style.setProperty(
        "--color",
        colors[Math.floor(Math.random() * colors.length)]
      );

      spark.style.animationDelay =
        `${Math.random() * 0.8}s`;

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

$("adminLoginBtn").onclick = async () => {
  await auth.authStateReady();
  if (auth.currentUser && auth.currentUser.uid !== ADMIN_UID) {
    message("loginMessage", "Your player account is saved in this browser. To use Admin Login, open this website in a separate browser profile or private window.");
    show("loginForm", false);
    return;
  }
  show("loginForm", true);
};

$("submitAdminLogin").onclick = async () => {
  try {
    await auth.authStateReady();
    if (auth.currentUser && auth.currentUser.uid !== ADMIN_UID) {
      throw Error("Use a separate browser profile or private window for Admin Login to preserve your player account.");
    }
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
    await auth.authStateReady();
    if (auth.currentUser) {
      if (auth.currentUser.uid === ADMIN_UID) throw Error("Log out of the admin account first.");
      sessionStorage.removeItem("bingoPlayerExited");
      renderAuthScreen(auth.currentUser);
    } else {
      sessionStorage.removeItem("bingoPlayerExited");
      await signInAnonymously(auth);
    }
    message("loginMessage", "");
  } catch (error) {
    message("loginMessage", error.message);
  }
};

$("adminLogoutBtn").onclick = () => signOut(auth);
$("playerLogoutBtn").onclick = (event) => {
  event.preventDefault();
  if (!auth.currentUser || auth.currentUser.uid === ADMIN_UID) return;
  sessionStorage.setItem("bingoPlayerExited", "1");
  show("playerSection", false);
  show("adminSection", false);
  show("loginSection", true);
  renderAuthScreen(null);
  show("loginForm", false);
  message("loginMessage", "You have exited the game. Select Player Login to return to your saved account. Keep this browser data to retain your balance.");
};

// ======================================
// AUTHENTICATION
// ======================================

function renderAuthScreen(user) {
  stopListeners();
  financeCurrentRequest = null;
  financePlayerAccount = null;
  liveSpeechGeneration++;
  liveSpeechQueue = [];
  liveSpeechPlaying = false;

  currentUser = user;
  sessionEnded = false;
  playerTickets = [];
  calledNumbers = [];
  currentPattern = "";
  currentRoundId = "";
  currentPatternId = "";
  currentNumber = null;
  patternStarted = false;
  claimPending = false;
  latestClaimStatus = "";
  latestClaimPattern = "";
  latestBingoNumber = null;
  playerClaims = {};
  adminClaims = {};
  currentSettings = {};

  seenAnnouncementIds = new Set();
  announcementsInitialized = false;
  seenAdminClaimIds = new Set();
  locallyCelebratedClaimIds = new Set();
  celebrationGroup.clear(); celebrationGroupKey = "";

  soundEnabled = false;
  lastAnnouncedNumber = null;
  lastAnnouncedPattern = "";
  playerGameListenerInitialized = false;
  celebrationUntil = 0;
  submittingClaim = false;
  adminBusy = false;

  $("bingoCelebrationOverlay")?.remove();

  if ("speechSynthesis" in window) {
    speechSynthesis.cancel();
  }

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
}

onAuthStateChanged(auth, user => {
  if (user && user.uid !== ADMIN_UID && sessionStorage.getItem("bingoPlayerExited") === "1") {
    renderAuthScreen(null);
  } else {
    renderAuthScreen(user);
  }
});

// ======================================
// RANDOM 90 BALL TICKET GENERATOR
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
        Array.from({length:9}, (_,i) => i)
      );

      selectedRows.push(columns.slice(0,5));
    }

  } while (
    Array.from({length:9}, (_,col) =>
      selectedRows.some(row => row.includes(col))
    ).some(present => !present)
  );

  const ticket = Array.from(
    {length:3},
    () => Array(9).fill(null)
  );

  for (let col = 0; col < 9; col++) {
    const rows = [0,1,2].filter(row =>
      selectedRows[row].includes(col)
    );

    const min = col === 0 ? 1 : col * 10;
    const max = col === 8 ? 90 : col * 10 + 9;

    const available = [];

    for (let n = min; n <= max; n++) {
      available.push(n);
    }

    const numbers = shuffle(available)
      .slice(0,rows.length)
      .sort((a,b) => a-b);

    rows.forEach((row,index) => {
      ticket[row][col] = numbers[index];
    });
  }

  return ticket;
}

function generateTickets(count) {
  return Array.from(
    {length:count},
    () => generateTicket()
  );
}

function normalizeTicket(ticket) {
  return Array.from({length:3}, (_,row) =>
    Array.from({length:9}, (_,col) => {
      const value = ticket?.[row]?.[col];

      return Number.isInteger(value) &&
        value >= 1 && value <= 90
        ? value
        : null;
    })
  );
}

function normalizeTickets(data) {
  if (!data) return [];

  return Object.keys(data)
    .sort((a,b) => Number(a)-Number(b))
    .map(key => normalizeTicket(data[key]));
}

// ======================================
// NUMBER BOARDS
// ======================================

function drawBoard(id) {
  const board = $(id);

  if (!board) return;

  board.innerHTML = "";

  for (let n = 1; n <= 90; n++) {
    const cell = element("div", String(n));

    cell.className = "number-cell";

    if (calledNumbers.includes(n)) {
      cell.classList.add("called");
    }

    if (
      n === latestBingoNumber &&
      calledNumbers.includes(n)
    ) {
      cell.classList.add("bingo-claim-highlight");
    }

    board.appendChild(cell);
  }
}

// ======================================
// EXACT TICKET GRID
// ======================================

function createTicketGrid(ticket, numbers = []) {
  const grid = element("div");

  grid.className = "ticket-grid";
  grid.style.display = "grid";
  grid.style.gridTemplateColumns =
    "repeat(9,minmax(0,1fr))";

  grid.style.gridTemplateRows =
    "repeat(3,minmax(35px,auto))";

  grid.style.gap = "4px";
  grid.style.width = "100%";

  const normalized = normalizeTicket(ticket);

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 9; col++) {
      const number = normalized[row][col];

      const cell = element(
        "div",
        number === null ? "" : String(number)
      );

      cell.className = "ticket-cell";

      if (
        number !== null &&
        numbers.includes(number)
      ) {
        cell.classList.add("called");
      }

      grid.appendChild(cell);
    }
  }

  return grid;
}

function displayTickets() {
  const container = $("playerTickets");

  if (!container) return;

  container.innerHTML = "";

  playerTickets.forEach((ticket,index) => {
    const wrapper = element("div");

    wrapper.className = "ticket";

    wrapper.appendChild(
      element("h4", `Ticket ${index+1}`)
    );

    wrapper.appendChild(
      createTicketGrid(ticket,calledNumbers)
    );

    container.appendChild(wrapper);
  });

  updateTicketSelector();
}

// ======================================
// BINGO BUTTON ABOVE NUMBER BOARD
// ======================================

function createTicketSelector() {
  const bingoButton = $("bingoBtn");
  const numberBoard = $("playerNumberBoard");

  if (!bingoButton || !numberBoard) return;

  let label = $("ticketChoiceLabel");

  if (!label) {
    label = element(
      "label",
      "Choose the ticket you are claiming with:"
    );

    label.id = "ticketChoiceLabel";
    label.htmlFor = "ticketChoice";
  }

  let select = $("ticketChoice");

  if (!select) {
    select = element("select");
    select.id = "ticketChoice";
  }

  const previous = numberBoard.previousElementSibling;

  const anchor =
    previous?.tagName === "H3"
      ? previous
      : numberBoard;

  const parent = anchor.parentNode;

  if (!parent) return;

  parent.insertBefore(label,anchor);
  parent.insertBefore(select,anchor);
  parent.insertBefore(bingoButton,anchor);

  if ($("claimStatus")) {
    parent.insertBefore($("claimStatus"),anchor);
  }
}

function updateTicketSelector() {
  createTicketSelector();

  const select = $("ticketChoice");

  if (!select) return;

  const oldValue = select.value;

  select.innerHTML = "";

  playerTickets.forEach((ticket,index) => {
    const option = element(
      "option",
      `Ticket ${index+1}`
    );

    option.value = index;

    select.appendChild(option);
  });

  if (
    oldValue !== "" &&
    Number(oldValue) < playerTickets.length
  ) {
    select.value = oldValue;
  }

  select.disabled = playerTickets.length === 0;
}

// ======================================
// WINNING PATTERN CHECKER
// ======================================

function filledRow(ticket,row) {
  return ticket[row].filter(n => n !== null);
}

function checkPattern(ticket,pattern,numbers = calledNumbers) {
  ticket = normalizeTicket(ticket);

  if (
    !ticket.every(row =>
      row.filter(n => n !== null).length === 5
    )
  ) return false;

  const isCalled = n => numbers.includes(n);

  const rows = [0,1,2].map(row =>
    filledRow(ticket,row)
  );

  const lines = rows.map(row =>
    row.every(isCalled)
  );

  const fourCorners = [
    rows[0][0],
    rows[0][4],
    rows[2][0],
    rows[2][4]
  ];

  const sixCorners = rows.flatMap(row =>
    [row[0],row[4]]
  );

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
      return rows.flat().every(isCalled);

    default:
      return false;
  }
}

// ======================================
// GAME LISTENER
// ======================================

function listenToGame() {
  listen("game/current",snapshot => {
    const game = snapshot.val() || {};

    const newPatternId = patternIdOf(game);
    if (currentRoundId !== (game.roundId || "") || currentPatternId !== newPatternId || currentNumber !== (game.currentNumber ?? null)) { celebrationGroup.clear(); celebrationGroupKey = ""; }

    if (
      currentRoundId !== (game.roundId || "") ||
      currentPatternId !== newPatternId
    ) {
      latestBingoNumber = null;
    }

    calledNumbers = game.calledNumbers || [];
    currentPattern = game.pattern || "";
    currentRoundId = game.roundId || "";
    currentPatternId = newPatternId;
    currentNumber = game.currentNumber ?? null;
    sessionEnded = game.sessionEnded === true;
    patternStarted = !sessionEnded && game.patternStarted === true;
    for(const id of ["startPatternBtn","nextNumberBtn","endDayBtn","receiptSentBtn"]) if($(id)) $(id).disabled=sessionEnded;
    if(isAdmin() && sessionEnded) renderPrizeSettings();
    if(isAdmin() && $("prizeMode") && !sessionEnded && !currentRoundId && !currentSettings.prizesFinalized) { for(const id of ["prizeMode","prizeTerms","ticketPrice","ticketPriceAUD","maxPlayers","paymentInstructions","saveSettingsBtn","finalizePrizes",...Object.keys(patterns).flatMap(k=>["enablePrize_"+k,"prize_"+k])]) $(id).disabled=false; }

    message(
      "currentNumber",
      currentNumber ?? "--"
    );

    message(
      "playerCurrentNumber",
      currentNumber ?? "--"
    );

    message(
      "adminPatternStatus",
      patternStarted
        ? `Active pattern: ${patterns[currentPattern]} — ${game.prize||""}`
        : "Select the next winning pattern."
    );

    message(
      "playerPattern",
      patternStarted
        ? `Winning pattern: ${patterns[currentPattern]} — ${game.prize||""}`
        : "Waiting for the next winning pattern."
    );

    if (!isAdmin()) {
      if (playerGameListenerInitialized) {
        if (
          patternStarted &&
          newPatternId !== lastAnnouncedPattern
        ) {
          speak(
            `${patterns[currentPattern]}! ` +
            "Get your tickets ready! Go!"
          );

        } else if (
          patternStarted &&
          currentNumber !== null &&
          currentNumber !== lastAnnouncedNumber
        ) {
          speak(`Number ${currentNumber}`);
        }
      }

      lastAnnouncedPattern = newPatternId;
      lastAnnouncedNumber = currentNumber;
      playerGameListenerInitialized = true;
    }

    drawBoard("adminNumberBoard");
    drawBoard("playerNumberBoard");

    if (!isAdmin()) { renderPrizeSettings(); refreshTicketSalesButton(); }
    displayTickets();
    refreshClaimStatus();
    updateBingoButton();
  });
}

// ======================================
// GAME SETTINGS
// ======================================

function installPrizeControls() {
  if ($("prizeMode")) return;
  const panel = element("div");
  const mode = element("select"); mode.id = "prizeMode";
  for (const [value,label] of [["fixed","Fixed prizes"],["later","Prizes announced after payments"]]) {
    const option = element("option",label); option.value=value; mode.append(option);
  }
  panel.append(element("h3","Prize mode"),mode);
  const terms=element("textarea"); terms.id="prizeTerms"; terms.placeholder="Prize calculation terms, disclosed before payment"; panel.append(terms);
  const hint=element("p","For fixed prizes, fill only the prize boxes you want; empty boxes are ignored. For prizes announced after payments: tick the patterns you want, then save the patterns and prize terms first. After confirming payments, enter the final prizes and press CLOSE SALES & ANNOUNCE FINAL PRIZES directly. Unpublished prize amounts are not saved."); panel.append(hint);
  for (const [key,label] of Object.entries(patterns)) {
    const row=element("div"), check=element("input"), prize=element("input"), caption=element("label",label);
    check.type="checkbox"; check.id="enablePrize_"+key; caption.htmlFor=check.id;
    prize.id="prize_"+key; prize.placeholder="Cash or product prize";
    const choice = element("label");
    Object.assign(choice.style,{display:"flex",alignItems:"center",gap:"10px",cursor:"pointer",margin:"8px 0"});
    for (const [prop,val] of Object.entries({display:"inline-block",appearance:"auto",visibility:"visible",opacity:"1",width:"22px",height:"22px",margin:"0",position:"static",flex:"0 0 22px"})) check.style.setProperty(prop,val,"important");
    choice.append(check,element("span",label));
    check.addEventListener("change",()=>{if(mode.value==="fixed"&&!check.checked)prize.value="";});
    row.append(choice,prize); for(const c of ["SBD","AUD"]){const n=element("input");n.id="cash_"+key+c;n.type="number";n.min="0";n.step="0.01";n.placeholder="Cash prize "+c+" (0 for product)";row.append(n);} panel.append(row);
    prize.addEventListener("input",()=>{if(!check.disabled){if(mode.value==="fixed")check.checked=!!prize.value.trim();else if(prize.value.trim())check.checked=true;}});
  }
  $("prizeDescription").hidden=true; $("prizeDescription").style.display="none";
  $("prizeDescription").required=false; $("prizeDescription").disabled=true;
  $("prizeDescription").before(panel);
  const finalize=makeButton("CLOSE SALES & ANNOUNCE FINAL PRIZES",()=>savePrizeSettings(true)); finalize.id="finalizePrizes";
  $("saveSettingsBtn").after(finalize);
  $("saveSettingsBtn").textContent="SAVE GAME SETTINGS";
}
function renderPrizeSettings() {
  const cfg=currentSettings;
  const selected=cfg.patternPrizes||{};
  const locked=sessionEnded || !!sessionEnded || currentRoundId || cfg.prizesFinalized===true;
  if(isAdmin()) {
    installPrizeControls();
    $("prizeMode").value=cfg.prizeMode||"fixed";
    $("prizeTerms").value=cfg.prizeTerms||"";
    for(const key of Object.keys(patterns)) {
      $("enablePrize_"+key).checked=Object.hasOwn(selected,key);
      $("prize_"+key).value=cfg.prizeMode==="later"&&!cfg.prizesFinalized ? "" : (selected[key]||"");
      for(const c of ["SBD","AUD"]){const n=$("cash_"+key+c);n.value=cfg.cashPrizes?.[key]?.[c]!=null?cfg.cashPrizes[key][c]/100:"";n.disabled=locked;}
      $("enablePrize_"+key).disabled=locked;
      $("prize_"+key).disabled=locked;
    }
    for(const id of ["prizeMode","prizeTerms","ticketPrice","ticketPriceAUD","maxPlayers","paymentInstructions","saveSettingsBtn","finalizePrizes"]) $(id).disabled=locked;
    $("ticketPrice").value=cfg.ticketPrice??"";
    $("ticketPriceAUD").value=cfg.ticketPriceAUD??"";
    $("maxPlayers").value=cfg.maxPlayers??"";
    $("paymentInstructions").value=cfg.paymentInstructions||"";
    for(const option of $("patternSelect").options) option.disabled=!Object.hasOwn(selected,option.value);
    const first=Object.keys(selected)[0]; if(first && !Object.hasOwn(selected,$("patternSelect").value)) $("patternSelect").value=first;
  }
  const details = $("gameDetails");
  if (!details) return;
  details.replaceChildren();
  const summary = element("div");
  Object.assign(summary.style, {background:"#fff7fb", border:"1px solid #e8bfd5", borderRadius:"12px", padding:"14px", marginBottom:"16px", overflowWrap:"anywhere"});
  summary.append(element("h3", "🏆 Today's Bingo Prizes"));
  const pending = cfg.prizeMode === "later" && !cfg.prizesFinalized;
  const entries = Object.entries(patterns).filter(([key]) => Object.hasOwn(selected,key));
  if (!entries.length) summary.append(element("p", cfg.prize || "Prizes to be announced."));
  for (const [key,label] of entries) {
    const row = element("div");
    Object.assign(row.style,{display:"flex",justifyContent:"space-between",gap:"12px",padding:"10px 0",borderBottom:"1px solid #ead7e2"});
    const value = element("strong", pending ? "To be announced" : (selected[key] || "To be announced") + (cfg.cashPrizes?.[key] ? ` | SBD $${(cfg.cashPrizes[key].SBD/100).toFixed(2)} / AUD $${(cfg.cashPrizes[key].AUD/100).toFixed(2)}` : ""));
    value.style.textAlign = "right";
    row.append(element("span",label),value);
    summary.append(row);
  }
  if (pending) summary.append(element("p","Prizes will be announced after ticket sales close and before the game starts."));
  if (cfg.prizeTerms) summary.append(element("p", "Prize terms: " + cfg.prizeTerms));
  if (sessionEnded) summary.prepend(element("h2","Today’s bingo session has ended. Thank you for playing! See you next time. ❤️"));
  if (cfg.ticketPriceAUD != null) summary.append(element("p", `Kiribati ticket price: AUD $${Number(cfg.ticketPriceAUD).toFixed(2)}`));
  if (cfg.ticketPrice != null) summary.append(element("p", `Ticket price: $${cfg.ticketPrice} SBD`));
  if (cfg.paymentInstructions) {
    const instructions = element("p", "Payment instructions: " + cfg.paymentInstructions);
    instructions.style.whiteSpace = "pre-wrap";
    summary.append(instructions);
  }
  if (cfg.prizesFinalized) summary.append(element("p","Ticket sales closed. Prizes finalized."));
  const salesStatus = element("p", sessionEnded || currentRoundId || cfg.prizesFinalized
    ? "Ticket requests: CLOSED"
    : Object.keys(selected).length
      ? "Ticket requests: OPEN"
      : "Ticket requests: Waiting for admin to save new game settings.");
  salesStatus.style.fontWeight = "bold";
  summary.append(salesStatus);
  details.append(summary);
}
function refreshTicketSalesButton(){
  if(isAdmin() || !$("requestTicketsBtn")) return;
  const open = !sessionEnded && !currentRoundId && !currentSettings.prizesFinalized && Object.keys(currentSettings.patternPrizes || {}).length > 0;
  $("requestTicketsBtn").disabled = !open;
  updatePaymentTotal();
  $("requestTicketsBtn").textContent = open ? "REQUEST TICKETS" : "TICKET REQUESTS CLOSED";
}
function listenToSettings(){listen("settings/current",snapshot=>{currentSettings=snapshot.val()||{};renderPrizeSettings();refreshTicketSalesButton();});}
async function savePrizeSettings(finalize=false){
  if(!isAdmin()||adminBusy)return;
  adminBusy=true;
  try{
    const [gs,ss,rs]=await Promise.all([get(ref(db,"game/current")),get(ref(db,"settings/current")),get(ref(db,"adminPaymentRequests"))]);
    const old=ss.val()||{}, requests=Object.values(rs.val()||{});
    if(gs.val()?.sessionEnded||gs.val()?.roundId||old.prizesFinalized)throw Error("Prizes are locked until a new game.");
    const prizeMode=$("prizeMode").value, prizeTerms=$("prizeTerms").value.trim();
    const ticketPriceAUD=Number($("ticketPriceAUD").value);
    if(!$("ticketPriceAUD").value.trim() || !Number.isFinite(ticketPriceAUD) || ticketPriceAUD<0 || !$("ticketPrice").value.trim()) throw Error("Enter both ticket prices.");
    const ticketPrice=Number($("ticketPrice").value), maxPlayers=Number($("maxPlayers").value);
    const paymentInstructions=$("paymentInstructions").value.trim(), patternPrizes={};
    for (const key of Object.keys(patterns)) {
      const value = $("prize_"+key).value.trim();
      if (prizeMode === "fixed" ? !!value : $("enablePrize_"+key).checked) {
        patternPrizes[key] = value;
      }
    }
    if(!Object.keys(patternPrizes).length)throw Error(prizeMode === "fixed" ? "Enter at least one prize. Other boxes may be empty." : "Select at least one winning pattern.");
    if(!Number.isFinite(ticketPrice)||ticketPrice<0||!Number.isInteger(maxPlayers)||maxPlayers<1)throw Error("Enter valid ticket price and maximum players.");
    if(prizeMode==="later"&&!prizeTerms)throw Error("Enter prize calculation terms before accepting payments.");
    if(finalize&&prizeMode==="later"&&Object.values(patternPrizes).some(v=>!v))throw Error("Enter a final prize for every selected winning pattern.");
    if(requests.length){
      if(old.prizeMode!==prizeMode||old.prizeTerms!==prizeTerms||old.ticketPrice!==ticketPrice||old.ticketPriceAUD!==ticketPriceAUD||old.maxPlayers!==maxPlayers||old.paymentInstructions!==paymentInstructions||Object.keys(old.patternPrizes||{}).sort().join()!==Object.keys(patternPrizes).sort().join())throw Error("Ticket terms cannot change after requests arrive.");
      if(prizeMode==="fixed"&&Object.keys(patternPrizes).some(k=>patternPrizes[k]!==old.patternPrizes[k]))throw Error("Fixed prizes cannot change after requests arrive.");
    }
    if(finalize&&requests.some(r=>r.status!=="Paid"))throw Error("Resolve unpaid requests before closing sales.");
    if(finalize&&!confirm("Close ticket sales and publish final prizes?"))return;
    const cashPrizes={}; for(const key of Object.keys(patternPrizes)){cashPrizes[key]={};for(const c of ["SBD","AUD"]){const v=$("cash_"+key+c).value; if(!v.trim() && (finalize||prizeMode==="fixed"))throw Error("Enter cash amount for both currencies, zero for product prizes.");cashPrizes[key][c]=moneyCents(v||0);}}
    if(requests.length&&prizeMode==="fixed"&&JSON.stringify(old.cashPrizes)!==JSON.stringify(cashPrizes))throw Error("Cash prizes locked after requests.");
    await set(ref(db,"settings/current"),{cashPrizes,financeGameId:old.financeGameId||push(ref(db,"gameHistory")).key,prizeMode,prizeTerms,ticketPrice,ticketPriceAUD,maxPlayers,paymentInstructions,patternPrizes:prizeMode==="later"&&!finalize?Object.fromEntries(Object.keys(patternPrizes).map(k=>[k,"To be announced"])):patternPrizes,prizesFinalized:finalize,prize:prizeMode==="later"&&!finalize?"To be announced":Object.entries(patternPrizes).map(([k,v])=>patterns[k]+": "+v).join(" | ")});
    alert(finalize?"Final prizes announced. Ticket sales closed.":prizeMode==="later"?"Game settings saved. After payments are confirmed, enter the final prizes and press CLOSE SALES & ANNOUNCE FINAL PRIZES directly.":"Game settings saved.");
  }catch(e){alert(e.message);}finally{adminBusy=false;}
}
$("saveSettingsBtn").type="button";
$("saveSettingsBtn").onclick=(event)=>{event.preventDefault(); return savePrizeSettings(false);};

// ======================================
// START NEW GAME
// ======================================

function createStartNewGameButton() {
  if ($("startNewGameBtn")) return;

  const anchor = $("startPatternBtn");

  if (!anchor) return;

  const button = makeButton(
    "START NEW GAME",
    startNewGame
  );

  button.id = "startNewGameBtn";
  button.style.margin = "10px";
  button.style.backgroundColor = "#b42368";
  button.style.color = "white";

  anchor.insertAdjacentElement("afterend",button);
  const end=makeButton("END GAME FOR TODAY",endDay); end.id="endDayBtn"; end.style.cssText="background:#b91c1c;color:white;margin:10px"; button.after(end);
}

async function startNewGame() {
  if (!isAdmin() || adminBusy) return;

  if (!confirm(
    "Start a completely new game? Existing tickets, " +
    "called numbers, requests and claims will be cleared."
  )) return;

  adminBusy = true;

  try {
    const paths = [
      "game/current",
      "players",
      "adminPaymentRequests",
      "claims",
      "announcements"
    ];

    const snapshots = await Promise.all(
      paths.map(path => get(ref(db,path)))
    );

    const [
      game,
      players,
      requests,
      claims,
      announcements
    ] = snapshots.map(snapshot =>
      snapshot.val() || {}
    );

    if(game.patternStarted || hasPendingClaims(claims,game) || Object.values(requests).some(x=>x.status!=="Paid")) throw Error("Finish game and resolve requests before reset.");
    const historyId =
      push(ref(db,"gameHistory")).key;

    const updates = {};

    updates[`gameHistory/${historyId}`] = {
      savedAt: Date.now(),
      settings: currentSettings,
      game,
      players,
      paymentRequests: requests,
      claims,
      announcements
    };

    const uids = new Set([
      ...Object.keys(players),
      ...Object.keys(requests),
      ...Object.keys(claims)
    ]);

    uids.forEach(uid => {
      updates[playerPath(uid)] = null;
      updates[`players/${uid}`] = null;
      updates[playerPaymentPath(uid)] = null;
      updates[adminPaymentPath(uid)] = null;
      updates[`claims/${uid}`] = null;
      updates[`playerClaims/${uid}`] = null;
    });
    updates["settings/current"] = null;
    updates["announcements"] = null;
    updates["playerReady"] = null;
    updates["bingoIntents"] = null;
    updates["game/current"] = {
      roundId: "",
      patternId: "",
      pattern: "",
      patternStarted: false,
      calledNumbers: [],
      currentNumber: null
    };

    await update(ref(db),updates);

    latestBingoNumber = null;

    alert(
      "New game created! Previous records saved. Save the new game settings to open ticket requests."
    );

  } catch (error) {
    alert("Could not start new game: " + error.message);

  } finally {
    adminBusy = false;
  }
}

// ======================================
// ADMIN STARTUP
// ======================================

function startAdmin() {
  createStartNewGameButton();

  listenToGame();
  listenToSettings();

  listen("adminPaymentRequests",snapshot => {
    displayPaymentRequests(snapshot.val() || {});
  });

  listen("players",snapshot => {
    displayPlayers(snapshot.val() || {});
  });

  listen("claims",snapshot => {
    adminClaims = snapshot.val() || {};

    displayClaims(adminClaims);

    Object.entries(adminClaims).forEach(
      ([uid,userClaims]) => {
        Object.entries(userClaims || {}).forEach(
          ([claimId,claim]) => {
            const uniqueId = `${uid}/${claimId}`;

            if (seenAdminClaimIds.has(uniqueId)) return;

            seenAdminClaimIds.add(uniqueId);

            if (claim.status === "Pending") {
              broadcastBingo(uid,claimId,claim)
                .catch(error => {
                  seenAdminClaimIds.delete(uniqueId);
                  console.error(error);
                });
            }
          }
        );
      }
    );
  });

  listen("announcements",snapshot => {
    displayAnnouncements(
      snapshot.val() || {},
      "adminAnnouncements",
      "adminVerifiedWinners"
    );
  });
}

// ======================================
// BROADCAST BINGO TO ALL SCREENS
// ======================================

async function broadcastBingo(uid,claimId,claim) {
  if (!isAdmin()) return;

  const gameSnapshot = await get(
    ref(db,"game/current")
  );

  const game = gameSnapshot.val() || {};

  if (
    claim.roundId !== game.roundId ||
    (claim.patternId || claim.roundId) !== patternIdOf(game)
  ) return;

  const player = (await get(ref(db,playerPath(uid)))).val();
  const ticket = normalizeTickets(player?.tickets)[Number(claim.ticketIndex)];
  if (!player?.paid || !ticket) return;
  const announcementPath =
    `announcements/bingo-${claimId}`;

  const existing = await get(
    ref(db,announcementPath)
  );

  if (existing.exists()) return;

  await set(ref(db,announcementPath),{
    type: "bingo-claim",
    ticket,
    ticketNumber: Number(claim.ticketIndex)+1,
    calledNumbers: claim.calledNumbers || [],
    message:
      `🎆 BINGO! ${claim.playerName || "Player"} ` +
      `called BINGO on number ${claim.currentNumber ?? "--"}!`,
    uid,
    claimId,
    playerName: player.name || "Player",
    currentNumber: claim.currentNumber ?? null,
    pattern: claim.pattern || game.pattern,
    roundId: claim.roundId,
    patternId: claim.patternId || claim.roundId,
    time: Date.now()
  });
}

// ======================================
// START NEXT WINNING PATTERN
// KEEP EXISTING TICKETS AND NUMBERS
// ======================================

$("startPatternBtn").onclick = async () => {
  if (!isAdmin() || adminBusy) return;

  const pattern = $("patternSelect").value;

  if (!patterns[pattern]) {
    alert("Please select a winning pattern.");
    return;
  }

  adminBusy = true;

  try {
    const [gameSnapshot,claimsSnapshot] =
      await Promise.all([
        get(ref(db,"game/current")),
        get(ref(db,"claims"))
      ]);

    const game = gameSnapshot.val() || {};

    const cfg=(await get(ref(db,"settings/current"))).val()||{};
    if(game.sessionEnded) throw Error("Session ended. Start a new game first.");
    if(!cfg.prizesFinalized || !cfg.patternPrizes?.[pattern]) { alert("Finalize prizes first and select an enabled pattern."); return; }
    if (game.patternStarted) {
      alert(
        "The current pattern is still active. " +
        "Finish it before starting another pattern."
      );
      return;
    }

    if (
      hasPendingClaims(
        claimsSnapshot.val(),
        game
      )
    ) {
      alert("Please check all pending BINGO claims first.");
      return;
    }

    const roundId =
      game.roundId ||
      push(ref(db,"game/rounds")).key;

    const patternId =
      push(ref(db,"game/patterns")).key;

    await update(ref(db,"game/current"),{
      roundId,
      patternId,
      pattern,
      patternStarted: true,
      prize: cfg.patternPrizes[pattern],
      calledNumbers: game.calledNumbers || [],
      currentNumber: game.currentNumber ?? null,
      startedAt: Date.now()
    });

    latestBingoNumber = null;
    celebrationUntil = 0;

    speak(
      `${patterns[pattern]}! ` +
      "Get your tickets ready! Go!"
    );

  } catch (error) {
    alert("Could not start pattern: " + error.message);

  } finally {
    adminBusy = false;
  }
};

// ======================================
// CALL NEXT NUMBER
// ======================================

$("nextNumberBtn").onclick = async () => {
  if (!isAdmin() || adminBusy) return;

  adminBusy = true;

  try {
    const [snapshot,claimsSnapshot,intentsSnapshot] =
      await Promise.all([
        get(ref(db,"game/current")),
        get(ref(db,"claims")),
        get(ref(db,"bingoIntents"))
      ]);

    const game = snapshot.val() || {};

    if (!game.patternStarted || !game.roundId) {
      alert("Please start a winning pattern first.");
      return;
    }

    if (
      hasPendingClaims(
        claimsSnapshot.val(),
        game
      )
    ) {
      alert(
        "BINGO has been claimed! " +
        "Please approve or reject the claim first."
      );
      return;
    }

    if (hasApprovedClaims(claimsSnapshot.val(),game) || game.waitingForContinue || intentsSnapshot.exists()) {
      alert("Game paused for BINGO verification or CONTINUE.");
      return;
    }
    const alreadyCalled = game.calledNumbers || [];

    const available = Array.from(
      {length:90},
      (_,i) => i+1
    ).filter(n => !alreadyCalled.includes(n));

    if (!available.length) {
      alert("All 90 numbers have been called.");
      return;
    }

    const number =
      available[Math.floor(Math.random()*available.length)];

    await update(ref(db,"game/current"),{
      calledNumbers: [...alreadyCalled,number],
      currentNumber: number
    });

    celebrationUntil = 0;

    speak(`Number ${number}`);

  } catch (error) {
    alert("Could not call number: " + error.message);

  } finally {
    adminBusy = false;
  }
};

// ======================================
// TEST VOICE
// ======================================

$("testVoiceBtn").onclick = async () => {
  if (!isAdmin()) return;

  await enablePlayerSound();

  celebrationUntil = 0;

  speak("Welcome to Enjoy Stevella Bingo!");
};

// ======================================
// ADMIN PAYMENT REQUESTS
// ======================================

function displayPaymentRequests(data) {
  const container = $("paymentRequests");

  if (!container) return;

  container.innerHTML = "";

  Object.entries(data).forEach(([uid,request]) => {
    const item = element("div");

    item.appendChild(
      element(
        "p",
        `${request.name || "Player"} — ` +
        `${request.ticketCount} ticket(s) — ` +
        (request.currency ? `${request.currency} $${Number(request.totalAmount).toFixed(2)} — ` : "") +
        `${request.status || "Unpaid"}`
      )
    );

    item.appendChild(
      element(
        "p",
        request.receiptSent
          ? "Receipt sent. Check Messenger."
          : "Waiting for receipt confirmation."
      )
    );

    if (request.status !== "Paid") {
      const button = makeButton(
        "CONFIRM PAYMENT / APPROVE TICKETS",
        async () => {
          if (!isAdmin() || adminBusy) return;

          if (!confirm(
            `Review payment and approve tickets for ${request.name}?`
          )) return;

          adminBusy = true;
          button.disabled = true;

          try {
            const [
              playerSnapshot,
              requestSnapshot,
              gameSnapshot,
              rosterSnapshot
            ] = await Promise.all([
              get(ref(db,playerPath(uid))),
              get(ref(db,adminPaymentPath(uid))),
              get(ref(db,"game/current")),
              get(ref(db,"players"))
            ]);

            const latestRequest = requestSnapshot.val();
            const game = gameSnapshot.val() || {};

            if (game.sessionEnded || game.roundId || currentSettings.prizesFinalized) {
              alert("Ticket sales are closed for this game.");
              return;
            }

            if (
              !latestRequest ||
              latestRequest.status === "Paid"
            ) {
              alert("No unpaid request found.");
              return;
            }

            if (playerSnapshot.exists()) {
              alert("This player already has tickets.");
              return;
            }

            const count = Number(latestRequest.ticketCount);

            if (
              !Number.isInteger(count) ||
              count < 1 ||
              count > 6
            ) {
              alert("Invalid ticket request.");
              return;
            }

            const roster = rosterSnapshot.val() || {};
            const limit = Number(currentSettings.maxPlayers);

            if (
              limit > 0 &&
              Object.keys(roster).length >= limit
            ) {
              alert("Maximum number of players reached.");
              return;
            }

            const tickets = generateTickets(count);

            const updates = {};

            updates[playerPath(uid)] = {
              name: latestRequest.name,
              tickets,
              paid: true,
              createdAt: Date.now()
            };

            updates[`players/${uid}`] = {
              name: latestRequest.name,
              ticketCount: count,
              paid: true,
              createdAt: Date.now()
            };

            updates[
              `${adminPaymentPath(uid)}/status`
            ] = "Paid";

            updates[
              `${playerPaymentPath(uid)}/status`
            ] = "Paid";

            const accountSnapshot=await get(ref(db,`financeAccounts/${uid}`));
            const due=moneyCents(latestRequest.totalAmount);
            const shortfall=Math.max(0,due-financeBalance(accountSnapshot.val(),latestRequest.currency));
            let paymentReference="";
            if(shortfall){
              if(!latestRequest.receiptSent) throw Error("Wait for the player's receipt confirmation.");
              paymentReference=(prompt(`Verify external payment of ${financeMoney(latestRequest.currency,shortfall)}. Enter the actual receipt reference (Cancel if not received).`)||"").trim().toLowerCase();
              if(!paymentReference)return;
              if(paymentReference.length>150)throw Error("Reference too long.");
            }
            await financeCommit(root => {
              const req=root.adminPaymentRequests?.[uid];
              if(!req || req.status!=="Unpaid" || root.playerPrivate?.[uid] || root.game?.current?.roundId || root.game?.current?.sessionEnded || root.settings?.current?.prizesFinalized) throw Error("Request changed or sales closed.");
              if(Object.keys(root.players||{}).length>=root.settings.current.maxPlayers) throw Error("Player limit reached.");
              const cents=moneyCents(req.totalAmount);
              const account=financeAccount(root,uid,req.name);
              if(req.createdAt!==latestRequest.createdAt || req.name!==latestRequest.name || req.ticketCount!==count || req.currency!==latestRequest.currency || cents!==due || req.unitPrice!==latestRequest.unitPrice)throw Error("Request changed. Review again.");
              const missing=Math.max(0,cents-financeBalance(account,req.currency));
              if(missing!==shortfall)throw Error("Balance changed. Review payment again.");
              const gameId=root.settings.current.financeGameId;
              if(!gameId)throw Error("Save game settings again before approving tickets.");
              const gameNumber=financeGameNumber(root,gameId);
              if(missing){
                if(!req.receiptSent || !paymentReference)throw Error("Receipt verification required.");
                financeCheckReference(root,req.currency,paymentReference);
                financeEntry(account,"payment_"+req.createdAt,{kind:"deposit",currency:req.currency,cents:missing,reference:paymentReference,game:gameId,gameNumber,time:Date.now()});
              }
              financeEntry(account,"sale_"+req.createdAt,{kind:"sale",currency:req.currency,cents:-cents,tickets:count,unitPrice:req.unitPrice,game:gameId,gameNumber,time:Date.now()});
              for(const [path,value] of Object.entries(updates)) financeSet(root,path,value);
            });

            alert(
              `${latestRequest.name}'s payment confirmed. ` +
              "Tickets generated."
            );

          } catch (error) {
            alert("Could not confirm payment: " + error.message);

          } finally {
            adminBusy = false;
            button.disabled = false;
          }
        }
      );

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
    container.appendChild(
      element(
        "div",
        `${player.name || "Player"} — ` +
        `${player.ticketCount || 0} ticket(s) — ` +
        `${player.paid ? "Paid" : "Unpaid"}`
      )
    );
  });
}

// ======================================
// ADMIN CLAIMS WITH EXACT PLAYER TICKET
// ======================================

function displayClaims(data) {
  const container = $("claimsList");

  if (!container) return;

  container.innerHTML = "";

  const entries = [];

  Object.entries(data).forEach(([uid,claims]) => {
    Object.entries(claims || {}).forEach(
      ([claimId,claim]) => {
        entries.push({uid,claimId,claim});
      }
    );
  });

  entries.sort((a,b) =>
    Number(b.claim.status === "Pending") -
    Number(a.claim.status === "Pending") ||
    (b.claim.time || 0) - (a.claim.time || 0)
  );

  entries.forEach(({uid,claimId,claim}) => {
    const item = element("div");

    item.className = "admin-claim-card";

    item.appendChild(
      element(
        "h3",
        `🎱 ${claim.playerName || "Player"}`
      )
    );

    item.appendChild(
      element(
        "p",
        `Ticket ${Number(claim.ticketIndex)+1}`
      )
    );

    item.appendChild(
      element(
        "p",
        `Pattern: ${patterns[claim.pattern] || claim.pattern || "Unknown"}`
      )
    );

    item.appendChild(
      element(
        "p",
        `BINGO number: ${claim.currentNumber ?? "--"}`
      )
    );

    item.appendChild(
      element("p",`Status: ${claim.status}`)
    );

    if (claim.time) {
      item.appendChild(
        element(
          "p",
          `Claimed: ${new Date(claim.time).toLocaleString()}`
        )
      );
    }

    if (claim.ticket) {
      item.appendChild(
        element("h4","Exact claimed ticket")
      );

      item.appendChild(
        createTicketGrid(
          claim.ticket,
          claim.calledNumbers || []
        )
      );

      item.appendChild(
        element(
          "p",
          "Called numbers at claim: " +
          (claim.calledNumbers || []).join(", ")
        )
      );

      const valid = checkPattern(
        claim.ticket,
        claim.pattern,
        claim.calledNumbers || []
      );

      const result = element(
        "p",
        valid
          ? "Pattern matches the submitted numbers. Awaiting verification."
          : "Pattern does not match the submitted numbers."
      );

      result.style.fontWeight = "bold";
      result.style.color = valid ? "green" : "red";

      item.appendChild(result);

    } else {
      item.appendChild(
        element(
          "p",
          "Older claim: no saved ticket snapshot."
        )
      );
    }

    if (claim.status === "Pending" && patternStarted && claim.patternId === currentPatternId) {
      const approve = makeButton(
        "APPROVE",
        () => approveClaim(uid,claimId)
      );

      approve.style.backgroundColor = "#16803c";
      approve.style.color = "white";

      const reject = makeButton(
        "REJECT",
        () => rejectClaim(uid,claimId)
      );

      reject.style.backgroundColor = "#c62828";
      reject.style.color = "white";

      item.append(approve,reject);
    }

    container.appendChild(item);
  });
}

// ======================================
// APPROVE BINGO CLAIM
// ======================================

async function approveClaim(uid,claimId) {
  if (!isAdmin() || adminBusy) return;

  adminBusy = true;

  try {
    const [
      playerSnapshot,
      gameSnapshot,
      claimSnapshot
    ] = await Promise.all([
      get(ref(db,playerPath(uid))),
      get(ref(db,"game/current")),
      get(ref(db,adminClaimPath(uid,claimId)))
    ]);

    const player = playerSnapshot.val();
    const game = gameSnapshot.val() || {};
    const claim = claimSnapshot.val();

    if (!claim || claim.status !== "Pending") {
      alert("This claim has already been checked.");
      return;
    }

    const tickets = normalizeTickets(player?.tickets);
    const ticket = tickets[Number(claim.ticketIndex)];

    if (!player?.paid || !ticket) {
      alert("Player payment or ticket cannot be verified.");
      return;
    }

    if (
      !game.patternStarted ||
      claim.roundId !== game.roundId ||
      claim.patternId !== patternIdOf(game) ||
      claim.pattern !== game.pattern
    ) {
      alert("This claim belongs to an old or inactive pattern.");
      return;
    }

    if (!claim.ticket || !Array.isArray(claim.calledNumbers)) {
      alert("This claim has no complete verification record.");
      return;
    }

    const submittedTicket = normalizeTicket(claim.ticket);

    if (
      JSON.stringify(ticket) !==
      JSON.stringify(submittedTicket)
    ) {
      alert("The claimed ticket does not match the original ticket.");
      return;
    }

    const claimNumbers = claim.calledNumbers;
    const officialNumbers = game.calledNumbers || [];

    const correctHistory =
      claimNumbers.length <= officialNumbers.length &&
      claimNumbers.every(
        (number,index) => number === officialNumbers[index]
      );

    if (
      !correctHistory ||
      claim.currentNumber !==
        claimNumbers[claimNumbers.length-1]
    ) {
      alert("The claim's called-number record cannot be verified.");
      return;
    }

    if (
      !checkPattern(
        ticket,
        claim.pattern,
        claimNumbers
      )
    ) {
      alert("This ticket did not match the pattern when BINGO was claimed.");
      return;
    }

    if (!confirm(
      `Approve ${player.name}'s BINGO claim?`
    )) return;

    const approvedAt = Date.now();

    const updates = {};

    updates[
      `${adminClaimPath(uid,claimId)}/status`
    ] = "Approved";

    updates[
      `${adminClaimPath(uid,claimId)}/checkedAt`
    ] = approvedAt;

    updates[
      `${playerClaimPath(uid,claimId)}/status`
    ] = "Approved";

    updates[
      `${playerClaimPath(uid,claimId)}/checkedAt`
    ] = approvedAt;

    // Finish only this pattern.
    // Keep all tickets and called numbers.

    // Keep the pattern open for other simultaneous claims.
    updates["game/current/waitingForContinue"] = null;

    const announcementId =
      push(ref(db,"announcements")).key;

    updates[`announcements/${announcementId}`] = {
      type: "winner",
      uid, claimId,
      message:
        `🏆 WINNER CONFIRMED! ${player.name} — ` +
        `${patterns[claim.pattern]}`,
      winner: {
        name: player.name,
        pattern: patterns[claim.pattern],
        prize: game.prize || "",
        ticketNumber: Number(claim.ticketIndex)+1,
        ticket,
        calledNumbers: claimNumbers,
        currentNumber: claim.currentNumber,
        roundId: game.roundId,
        patternId: claim.patternId,
        approvedAt
      },
      time: approvedAt
    };

    await update(ref(db),updates);

    alert(
      "BINGO winner approved! " +
      "Check all other claims, then press FINISH WINNING PATTERN."
    );

  } catch (error) {
    alert("Could not approve claim: " + error.message);

  } finally {
    adminBusy = false;
  }
}

// ======================================
// REJECT BINGO CLAIM
// ======================================

async function rejectClaim(uid,claimId) {
  if (!isAdmin() || adminBusy) return;

  if (!confirm("Reject this BINGO claim?")) return;

  adminBusy = true;

  try {
    const snapshot = await get(
      ref(db,adminClaimPath(uid,claimId))
    );

    const claim = snapshot.val();
    const game = (await get(ref(db,"game/current"))).val() || {};
    if (claim?.status !== "Pending" || claim.patternId !== patternIdOf(game) || !game.patternStarted) {
      alert("This claim has already been checked.");
      return;
    }

    const checkedAt = Date.now();
    const updates = {};

    updates[
      `${adminClaimPath(uid,claimId)}/status`
    ] = "Rejected";

    updates[
      `${adminClaimPath(uid,claimId)}/checkedAt`
    ] = checkedAt;

    updates[
      `${playerClaimPath(uid,claimId)}/status`
    ] = "Rejected";

    updates[
      `${playerClaimPath(uid,claimId)}/checkedAt`
    ] = checkedAt;

    const announcementId =
      push(ref(db,"announcements")).key;

    updates[`announcements/${announcementId}`] = {
      type: "wrong-bingo",
      uid, claimId, roundId: claim.roundId, patternId: claim.patternId,
      message: "WRONG BINGO",
      time: checkedAt
    };

    updates["game/current/waitingForContinue"] = {uid,claimId,roundId:claim.roundId,patternId:claim.patternId};
    await update(ref(db),updates);

  } catch (error) {
    alert("Could not reject claim: " + error.message);

  } finally {
    adminBusy = false;
  }
}

// ======================================
// PUBLIC VERIFIED WINNERS
// ======================================

function displayVerifiedWinners(data,containerId) {
  const container = $(containerId);

  if (!container) return;

  container.innerHTML = "";

  Object.values(data)
    .filter(entry => entry.winner?.ticket)
    .sort((a,b) => (b.time || 0)-(a.time || 0))
    .forEach(entry => {
      const winner = entry.winner;

      const card = element("div");
      card.className = "winner-card";

      card.append(
        element("h3","🏆 BINGO WINNER APPROVED"),
        element("p",`Winner: ${winner.name}`),
        element("p",`Winning pattern: ${winner.pattern}`),
        element("p",`Prize: ${winner.prize||"Not recorded"}`),
        element("p",`Winning ticket: ${winner.ticketNumber}`),
        element("p",`BINGO number: ${winner.currentNumber ?? "--"}`),
        element("p","STATUS: WINNER CONFIRMED"),
        createTicketGrid(
          winner.ticket,
          winner.calledNumbers || []
        )
      );

      container.appendChild(card);
    });
}

// ======================================
// PUBLIC ANNOUNCEMENTS AND FIREWORKS
// ======================================

function displayAnnouncements(
  data,
  announcementId,
  winnerId
) {
  const container = $(announcementId);

  if (container) {
    container.innerHTML = "";

    Object.values(data)
      .sort((a,b) => (b.time || 0)-(a.time || 0))
      .forEach(entry => {
        container.appendChild(
          element("div",String(entry.message || ""))
        );
      });
  }

  const entries = Object.entries(data)
    .sort((a,b) => (a[1].time || 0)-(b[1].time || 0));

  if (!announcementsInitialized) {
    entries.forEach(([id]) => {
      seenAnnouncementIds.add(id);
    });

    announcementsInitialized = true;

  } else {
    entries.forEach(([id,entry]) => {
      if (seenAnnouncementIds.has(id)) return;

      seenAnnouncementIds.add(id);

      if (entry.type !== "bingo-claim") return;

      if (
        entry.roundId !== currentRoundId ||
        entry.patternId !== currentPatternId
      ) return;

      const localKey =
        `${entry.uid}/${entry.claimId}`;

      latestBingoNumber = entry.currentNumber ?? null;

      drawBoard("adminNumberBoard");
      drawBoard("playerNumberBoard");

      if (!locallyCelebratedClaimIds.has(localKey)) {
        locallyCelebratedClaimIds.add(localKey);

        showBingoCelebration(
          entry.playerName,
          entry.currentNumber ?? null,
          entry.pattern, entry.uid
        );
      }
    });
  }

  displayVerifiedWinners(data,winnerId);
}

// ======================================
// PLAYER STARTUP
// ======================================

function startPlayer() {
  createPlayerSoundButton();
  createTicketSelector();

  listenToGame();
  listenToSettings();

  listen(playerPath(currentUser.uid),snapshot => {
    const player = snapshot.val();

    playerTickets = player?.paid
      ? normalizeTickets(player.tickets)
      : [];

    if (player?.name && $("playerName")) {
      $("playerName").value = player.name;
    }

    if (player?.paid) {
      message(
        "paymentStatus",
        "Payment confirmed! Your tickets are ready."
      );

      show("receiptSentBtn",false);
    }

    displayTickets();
    updateBingoButton();
  });

  listen(
    playerPaymentPath(currentUser.uid),
    snapshot => {
      const request = snapshot.val();

      if (!request) {
        financeCurrentRequest=null;
        show("receiptSentBtn",false);

        message(
          "paymentStatus",
          "Check the ticket sales status above before requesting tickets."
        );

        return;
      }

      financeCurrentRequest=request;
      refreshFinancePayment();
    }
  );

  listen("announcements",snapshot => {
    displayAnnouncements(
      snapshot.val() || {},
      "playerAnnouncements",
      "playerVerifiedWinners"
    );
  });

  listen(
    `playerClaims/${currentUser.uid}`,
    snapshot => {
      playerClaims = snapshot.val() || {};

      refreshClaimStatus();
      updateBingoButton();
    }
  );
}

// ======================================
// PLAYER CLAIM STATUS
// ======================================

function refreshClaimStatus() {
  const entries = Object.values(playerClaims)
    .filter(claim =>
      claim.roundId === currentRoundId &&
      (claim.patternId || claim.roundId) === currentPatternId
    )
    .sort((a,b) => (b.time || 0)-(a.time || 0));

  const latest = entries[0];

  latestClaimStatus = latest?.status || "";
  latestClaimPattern = latest?.patternId || "";

  claimPending = entries.some(
    claim => claim.status === "Pending"
  );

  message(
    "claimStatus",
    latest
      ? `Your BINGO claim: ${latest.status}`
      : ""
  );
}

// ======================================
// PLAYER REQUESTS TICKETS
// ======================================

$("requestTicketsBtn").type = "button";
$("requestTicketsBtn").onclick = async (event) => {
  event.preventDefault();
  if (!currentUser || isAdmin()) return;

  const name = $("playerName").value.trim();
  const count = Number($("ticketCount").value);

  if (!name) {
    alert("Please enter your name.");
    return;
  }

  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 6
  ) {
    alert("You can request between 1 and 6 tickets.");
    return;
  }

  const button = $("requestTicketsBtn");
  button.disabled = true;

  try {
    const uid = currentUser.uid;

    const [requestSnapshot,gameSnapshot,settingsSnapshot] =
      await Promise.all([
        get(ref(db,playerPaymentPath(uid))),
        get(ref(db,"game/current")),
        get(ref(db,"settings/current"))
      ]);

    const settings = settingsSnapshot.val() || {};
    if (gameSnapshot.val()?.sessionEnded || gameSnapshot.val()?.roundId || settings.prizesFinalized) {
      alert("Ticket sales are closed for this game.");
      return;
    }
    if (!Object.keys(settings.patternPrizes || {}).length) {
      alert("New game preparation: please wait for the admin to save the ticket terms and prizes.");
      return;
    }

    if (requestSnapshot.exists()) {
      alert("You already have a request. Please contact the admin.");
      return;
    }

    const currency=$("ticketCurrency").value;
    const unitPrice=currency==="AUD"?settings.ticketPriceAUD:settings.ticketPrice;
    if(typeof unitPrice!=="number" || !Number.isFinite(unitPrice) || unitPrice<0) throw Error("Price unavailable.");
    const request = {
      currency, unitPrice, totalAmount: Math.round(unitPrice*count*100)/100,
      name,
      ticketCount: count,
      status: "Unpaid",
      receiptSent: false,
      createdAt: Date.now()
    };

    const updates = {};

    addFields(
      updates,
      playerPaymentPath(uid),
      request
    );

    addFields(
      updates,
      adminPaymentPath(uid),
      request
    );

    await update(ref(db),updates);

    message(
      "paymentStatus",
      "Ticket request received. Check the payment instructions below."
    );

    alert("Your ticket request was sent successfully!");

  } catch (error) {
    alert("Could not send request: " + error.message);

  } finally {
    refreshTicketSalesButton();
  }
};

// ======================================
// PLAYER RECEIPT BUTTON
// ======================================

$("receiptSentBtn").type = "button";
$("receiptSentBtn").onclick = async (event) => {
  event.preventDefault();
  if (!currentUser || isAdmin()) return;

  try {
    const uid = currentUser.uid;

    const snapshot = await get(
      ref(db,playerPaymentPath(uid))
    );

    const request = snapshot.val();
    if ((await get(ref(db,"game/current"))).val()?.sessionEnded) throw Error("Session ended. Contact admin about payment.");

    if (!request || request.status !== "Unpaid") {
      alert("There is no unpaid payment request.");
      return;
    }

    if (request.receiptSent) {
      show("receiptSentBtn",false);
      return;
    }

    const updates = {};

    updates[
      `${playerPaymentPath(uid)}/receiptSent`
    ] = true;

    updates[
      `${adminPaymentPath(uid)}/receiptSent`
    ] = true;

    await update(ref(db),updates);

    message(
      "paymentStatus",
      "Thank you! Please wait for admin confirmation."
    );

    show("receiptSentBtn",false);

  } catch (error) {
    alert("Could not update receipt: " + error.message);
  }
};

// ======================================
// PLAYER BINGO BUTTON
// ======================================

function updateBingoButton() {
  const button = $("bingoBtn");

  if (!button) return;

  button.disabled =
    playerTickets.length === 0 ||
    !currentRoundId ||
    !currentPatternId ||
    !patternStarted ||
    claimPending ||
    submittingClaim ||
    (
      latestClaimStatus === "Approved" &&
      latestClaimPattern === currentPatternId
    );
}

// ======================================
// SUBMIT EXACT BINGO TICKET
// ======================================

$("bingoBtn").onclick = async () => {
  if (
    !currentUser ||
    isAdmin() ||
    !playerTickets.length ||
    !patternStarted ||
    claimPending ||
    submittingClaim
  ) return;

  const ticketIndex = Number($("ticketChoice").value);
  const ticket = playerTickets[ticketIndex];

  if (!ticket) {
    alert("Please select one of your tickets.");
    return;
  }

  // Save the numbers visible when the player
  // presses BINGO.

  const claimNumbers = [...calledNumbers];
  const claimNumber = currentNumber;
  const claimPattern = currentPattern;
  const claimRoundId = currentRoundId;
  const claimPatternId = currentPatternId;

  if (
    !checkPattern(
      ticket,
      claimPattern,
      claimNumbers
    )
  ) {
    alert("Your ticket does not yet match the winning pattern.");
    return;
  }

  submittingClaim = true;
  updateBingoButton();

  let uniqueId = "";

  try {
    const uid = currentUser.uid;

    const [gameSnapshot,playerSnapshot] =
      await Promise.all([
        get(ref(db,"game/current")),
        get(ref(db,playerPath(uid)))
      ]);

    const game = gameSnapshot.val() || {};
    const player = playerSnapshot.val();

    if (
      !game.patternStarted ||
      game.roundId !== claimRoundId ||
      patternIdOf(game) !== claimPatternId
    ) {
      alert("The winning pattern has changed.");
      return;
    }

    if (!player?.paid) {
      alert("Your payment has not been confirmed.");
      return;
    }

    const originalTicket =
      normalizeTickets(player.tickets)[ticketIndex];

    if (
      !originalTicket ||
      JSON.stringify(originalTicket) !==
      JSON.stringify(normalizeTicket(ticket))
    ) {
      alert("Your ticket could not be verified.");
      return;
    }

    const claimId =
      push(ref(db,`claims/${uid}`)).key;

    uniqueId = `${uid}/${claimId}`;

    const claim = {
      playerName: player.name || "Player",
      ticketIndex,
      ticket: normalizeTicket(ticket),
      roundId: claimRoundId,
      patternId: claimPatternId,
      pattern: claimPattern,
      calledNumbers: claimNumbers,
      currentNumber: claimNumber,
      status: "Pending",
      time: Date.now()
    };

    const updates = {};

    addFields(
      updates,
      adminClaimPath(uid,claimId),
      claim
    );

    addFields(
      updates,
      playerClaimPath(uid,claimId),
      claim
    );

    locallyCelebratedClaimIds.add(uniqueId);

    await update(ref(db),updates);

    claimPending = true;

    showBingoCelebration(
      claim.playerName,
      claim.currentNumber,
      claim.pattern, uid
    );

    message(
      "claimStatus",
      "🎆 Your BINGO claim has been sent to the admin!"
    );

  } catch (error) {
    if (uniqueId) {
      locallyCelebratedClaimIds.delete(uniqueId);
    }

    alert("Could not submit BINGO claim: " + error.message);

  } finally {
    submittingClaim = false;
    refreshClaimStatus();
    updateBingoButton();
  }
};
// ======================================
// COMPLETE LIVE SOUND UPDATE
// ENJOY STEVELLA BINGO
// ======================================

let liveSpeechQueue = [];
let liveSpeechPlaying = false;
let liveSpeechGeneration = 0;

// Clear sounds when switching accounts.

onAuthStateChanged(auth, () => {
  liveSpeechGeneration++;
  liveSpeechQueue = [];
  liveSpeechPlaying = false;

  if ("speechSynthesis" in window) {
    speechSynthesis.cancel();
  }
});

// ======================================
// PLAY VOICE ANNOUNCEMENTS IN ORDER
// ======================================

function playNextLiveSpeech() {
  if (liveSpeechPlaying) return;
  if (!liveSpeechQueue.length) return;
  if (!("speechSynthesis" in window)) return;

  const item = liveSpeechQueue.shift();
  const generation = liveSpeechGeneration;

  liveSpeechPlaying = true;

  const speech = new SpeechSynthesisUtterance(
    item.text
  );

  speech.lang = "en-US";
  speech.volume = 1;
  speech.rate = item.excited ? 0.85 : 0.9;
  speech.pitch = item.excited ? 1.5 : 1;

  const femaleVoice = getFemaleVoice();

  if (femaleVoice) {
    speech.voice = femaleVoice;
  }

  let finished = false;

  function finishSpeech() {
    if (finished) return;
    finished = true;

    if (generation !== liveSpeechGeneration) {
      return;
    }

    liveSpeechPlaying = false;
    playNextLiveSpeech();
  }

  speech.onend = finishSpeech;
  speech.onerror = finishSpeech;

  speechSynthesis.speak(speech);
}

// ======================================
// REPLACE OLD SPEECH SYSTEM
// ======================================

speak = function(text, excited = false) {
  if (!isAdmin() && !soundEnabled) return;

  if (!("speechSynthesis" in window)) return;

  liveSpeechQueue.push({
    text: String(text),
    excited: excited
  });

  playNextLiveSpeech();
};

// ======================================
// ENABLE SOUND ON EVERY DEVICE
// ======================================

enablePlayerSound = async function() {
  try {
    const AudioContextClass =
      window.AudioContext ||
      window.webkitAudioContext;

    if (AudioContextClass && !audioContext) {
      audioContext = new AudioContextClass();
    }

    soundEnabled = true;

    if (audioContext?.state === "suspended") {
      audioContext.resume().catch(console.error);
    }

    if ($("playerSoundBtn")) {
      $("playerSoundBtn").textContent =
        "🔊 SOUND ENABLED";

      $("playerSoundBtn").style.backgroundColor =
        "#16803c";
    }

    speak(
      "Welcome to Enjoy Stevella Bingo. " +
      "Your sound is now enabled. Good luck!"
    );

  } catch (error) {
    console.error(error);

    alert(
      "Please check your device sound settings."
    );
  }
};

// ======================================
// BINGO CELEBRATION SOUND
// ======================================

playCelebrationSound = function() {
  if (!isAdmin() && !soundEnabled) return;

  const AudioContextClass =
    window.AudioContext ||
    window.webkitAudioContext;

  if (!AudioContextClass) return;

  if (!audioContext) {
    audioContext = new AudioContextClass();
  }

  function playNotes() {
    const notes = [
      523.25,
      659.25,
      783.99,
      1046.50,
      783.99,
      1046.50,
      1318.51
    ];

    notes.forEach((frequency, index) => {
      const oscillator =
        audioContext.createOscillator();

      const gain =
        audioContext.createGain();

      const start =
        audioContext.currentTime +
        index * 0.16;

      oscillator.type = "sine";
      oscillator.frequency.value = frequency;

      gain.gain.setValueAtTime(
        0.0001,
        start
      );

      gain.gain.exponentialRampToValueAtTime(
        0.20,
        start + 0.03
      );

      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        start + 0.45
      );

      oscillator.connect(gain);

      gain.connect(
        audioContext.destination
      );

      oscillator.start(start);
      oscillator.stop(start + 0.46);
    });
  }

  if (audioContext.state === "suspended") {
    audioContext.resume()
      .then(playNotes)
      .catch(console.error);
  } else {
    playNotes();
  }
};

// ======================================
// LOUD BINGO VOICE
// ======================================

speakBingo = function() {
  speak("BINGO!", true);
};

// ======================================
// PUBLIC SOUND ANNOUNCEMENTS
// ======================================

const originalDisplayAnnouncements =
  displayAnnouncements;

displayAnnouncements = function(
  data,
  announcementId,
  winnerId
) {
  const wasInitialized =
    announcementsInitialized;

  const previouslySeen =
    new Set(seenAnnouncementIds);

  originalDisplayAnnouncements(
    data,
    announcementId,
    winnerId
  );

  if (!wasInitialized) return;

  const entries = Object.entries(data || {})
    .sort(
      (a, b) =>
        (a[1].time || 0) -
        (b[1].time || 0)
    );

  entries.forEach(([id, entry]) => {
    if (previouslySeen.has(id)) return;

    // Winner approved.

    if (entry.type === "winner") {
      const winnerName =
        entry.winner?.name || "Our player";

      const winningPattern =
        entry.winner?.pattern || "";

      speak(
        "Congratulations! " +
        winnerName +
        " is our confirmed bingo winner! " +
        winningPattern +
        "! Well done!",
        true
      );

      playCelebrationSound();

      return;
    }

    // Bingo rejected.

    if (
      entry.type === "general" &&
      /rejected/i.test(entry.message || "")
    ) {
      speak(
        "Bingo claim rejected. " +
        "Please get your tickets ready. " +
        "The game will continue."
      );

      return;
    }

    // Shared voice announcements.

    if (entry.type === "live-sound") {
      speak(
        entry.voiceText || entry.message || "",
        entry.excited === true
      );

      if (entry.celebration === true) {
        playCelebrationSound();
      }
    }
  });
};

// ======================================
// BROADCAST SOUND TO ALL PLAYERS
// ======================================

async function broadcastLiveSound(
  text,
  excited = false,
  celebration = false
) {
  if (!isAdmin()) return;

  const announcementRef =
    push(ref(db, "announcements"));

  await set(announcementRef, {
    type: "live-sound",
    message: text,
    voiceText: text,
    excited: excited,
    celebration: celebration,
    time: Date.now()
  });
}

// ======================================
// TEST VOICE ON ALL DEVICES
// ======================================

if ($("testVoiceBtn")) {
  $("testVoiceBtn").onclick =
    async function() {

      if (!isAdmin()) return;

      try {
        const AudioContextClass =
          window.AudioContext ||
          window.webkitAudioContext;

        if (
          AudioContextClass &&
          !audioContext
        ) {
          audioContext =
            new AudioContextClass();
        }

        soundEnabled = true;

        if (
          audioContext?.state === "suspended"
        ) {
          await audioContext.resume();
        }

        await broadcastLiveSound(
          "Welcome to Enjoy Stevella Bingo! " +
          "This is your live bingo caller. " +
          "Get your tickets ready. " +
          "Good luck everyone!",
          false,
          false
        );

      } catch (error) {
        alert(
          "Sound test failed: " +
          error.message
        );
      }
    };
}

// ======================================
// ADMIN SOUND ACTIVATION
// ======================================

document.addEventListener(
  "click",
  function() {
    if (!isAdmin()) return;

    const AudioContextClass =
      window.AudioContext ||
      window.webkitAudioContext;

    if (
      AudioContextClass &&
      !audioContext
    ) {
      audioContext =
        new AudioContextClass();
    }

    if (
      audioContext?.state === "suspended"
    ) {
      audioContext.resume()
        .catch(console.error);
    }
  }
);

// ======================================
// END OF LIVE SOUND UPDATE
// ======================================
// ======================================
// PUBLIC WINNING TICKET DISPLAY UPDATE
// ======================================

displayVerifiedWinners = function(data, containerId) {

  const container = $(containerId);

  if (!container) return;

  // Move approved winners above the number board.

  if (containerId === "playerVerifiedWinners") {

    const board = $("playerNumberBoard");

    if (board) {

      const heading = container.previousElementSibling;

      const anchor = board.previousElementSibling;

      if (heading?.tagName === "H3" &&
          anchor?.tagName === "H3") {

        heading.textContent = "🏆 Approved Winning Tickets";

        board.parentNode.insertBefore(heading, anchor);

        board.parentNode.insertBefore(container, anchor);

      }
    }
  }

  container.innerHTML = "";

  const winners = Object.values(data || {})

    .filter(entry =>
      entry.type === "winner" &&
      entry.winner?.ticket
    )

    .sort((a, b) =>
      (b.time || 0) - (a.time || 0)
    );

  if (!winners.length) {

    container.appendChild(
      element("p", "No approved winners yet.")
    );

    return;
  }

  winners.forEach(entry => {

    const winner = entry.winner;

    const numbers = Object.values(
      winner.calledNumbers || {}
    ).map(Number);

    const card = element("div");

    card.className = "winner-card";

    card.style.backgroundColor = "#f0fff4";
    card.style.border = "3px solid #16803c";
    card.style.borderRadius = "14px";
    card.style.padding = "12px";
    card.style.margin = "15px 0";
    card.style.color = "#174b29";

    const title = element(
      "h3",
      "🏆 BINGO WINNER CONFIRMED"
    );

    title.style.color = "#16803c";
    title.style.textAlign = "center";

    card.appendChild(title);

    card.appendChild(
      element("p", `Winner: ${winner.name}`)
    );

    card.appendChild(
      element("p", `Winning pattern: ${winner.pattern}`)
    );

    card.appendChild(
      element("p", `Winning ticket: ${winner.ticketNumber}`)
    );

    card.appendChild(
      element("p", `BINGO number: ${winner.currentNumber ?? "--"}`)
    );

    card.appendChild(
      element("h4", "Exact Approved Winning Ticket")
    );

    const grid = createTicketGrid(
      winner.ticket,
      numbers
    );

    grid.querySelectorAll(".ticket-cell")

      .forEach(cell => {

        const value = Number(cell.textContent);

        cell.style.textAlign = "center";
        cell.style.fontWeight = "bold";
        cell.style.borderRadius = "5px";
        cell.style.padding = "8px 0";
        cell.style.border = "1px solid #cccccc";

        if (!cell.textContent.trim()) {

          cell.style.backgroundColor = "#eeeeee";
          cell.style.color = "#eeeeee";

        } else if (
          value === Number(winner.currentNumber) &&
          numbers.includes(value)
        ) {

          cell.style.backgroundColor = "#ffdf00";
          cell.style.color = "#111111";
          cell.style.border = "2px solid #ff9800";

        } else if (numbers.includes(value)) {

          cell.style.backgroundColor = "#16803c";
          cell.style.color = "#ffffff";

        } else {

          cell.style.backgroundColor = "#ffffff";
          cell.style.color = "#333333";

        }

      });

    card.appendChild(grid);

    const legend = element(
      "p",
      "🟩 Called numbers | 🟨 BINGO number"
    );

    legend.style.fontSize = "13px";

    card.appendChild(legend);

    const details = element("details");

    details.appendChild(
      element("summary", "View all called numbers at BINGO")
    );

    details.appendChild(
      element("p", numbers.join(", "))
    );

    card.appendChild(details);

    const patternKey = Object.keys(patterns)

      .find(key =>
        patterns[key] === winner.pattern
      );

    const valid = checkPattern(
      winner.ticket,
      patternKey,
      numbers
    );

    const verification = element(
      "p",
      valid
        ? "✅ Winning pattern verified successfully"
        : "⚠️ Winning pattern could not be verified"
    );

    verification.style.fontWeight = "bold";
    verification.style.color = valid
      ? "#16803c"
      : "#b42318";

    card.appendChild(verification);

    card.appendChild(
      element("p", "Approved by the admin")
    );

    if (winner.approvedAt) {

      card.appendChild(
        element(
          "p",
          "Approved: " +
          new Date(winner.approvedAt).toLocaleString()
        )
      );

    }

    container.appendChild(card);

  });

};

// ======================================
// END OF WINNING TICKET DISPLAY UPDATE
// ======================================
// ======================================
// PLAYER READY AND BINGO BUTTON UPDATE
// ======================================

let playerIsReady = false;
let readyStatusLoaded = false;
let readySubmitting = false;
let adminReadyStatuses = {};
let adminReadyPlayers = {};

// Preserve original functions

const originalUpdateBingoButton = updateBingoButton;
const originalBingoClick = $("bingoBtn").onclick;
const originalStartPlayer = startPlayer;
const originalStartAdmin = startAdmin;
const originalDisplayPlayers = displayPlayers;

// ======================================
// UPDATE SHARED READY / BINGO BUTTON
// ======================================

updateBingoButton = function() {

  const button = $("bingoBtn");

  if (!button) return;

  if (!playerTickets.length) {
    button.hidden = true;
    button.disabled = true;
    return;
  }

  button.hidden = false;

  if (!playerIsReady) {

    button.textContent = "I'M READY";

    button.style.setProperty(
      "background",
      "#16a34a",
      "important"
    );

    button.style.color = "#ffffff";

    button.disabled =
      !readyStatusLoaded || readySubmitting;

  } else {

    button.textContent = "BINGO!";

    button.style.setProperty(
      "background",
      "#dc2626",
      "important"
    );

    button.style.color = "#ffffff";

    originalUpdateBingoButton();
  }
};

// ======================================
// SHARED BUTTON CLICK
// ======================================

$("bingoBtn").onclick = async function(event) {

  if (
    !currentUser ||
    isAdmin() ||
    !playerTickets.length ||
    !readyStatusLoaded ||
    readySubmitting
  ) return;

  if (!playerIsReady) {

    readySubmitting = true;
    updateBingoButton();

    try {

      await set(
        ref(
          db,
          `playerReady/${currentUser.uid}`
        ),
        true
      );

      playerIsReady = true;

      message(
        "claimStatus",
        "You are ready! Waiting for the game."
      );

    } catch (error) {

      alert(
        "Could not send READY status: " +
        error.message
      );

    } finally {

      readySubmitting = false;
      updateBingoButton();

    }

    return;
  }

  // Original BINGO claim function

  if (!patternStarted) return;

  await originalBingoClick.call(this,event);
};

// ======================================
// PLAYER READY STATUS LISTENER
// ======================================

startPlayer = function() {

  playerIsReady = false;
  readyStatusLoaded = false;
  readySubmitting = false;

  originalStartPlayer();

  listen(
    `playerReady/${currentUser.uid}`,
    snapshot => {

      playerIsReady =
        snapshot.val() === true;

      readyStatusLoaded = true;

      updateBingoButton();

    }
  );
};

// ======================================
// ADMIN READY STATUS DISPLAY
// ======================================

function displayReadyPlayers() {

  const container = $("playersList");

  if (!container) return;

  container.innerHTML = "";

  const paidPlayers = Object.entries(
    adminReadyPlayers
  ).filter(([uid,player]) => player.paid);

  const readyCount = paidPlayers.filter(
    ([uid,player]) =>
      adminReadyStatuses[uid] === true
  ).length;

  const summary = document.createElement("div");

  summary.textContent =
    `${readyCount} / ${paidPlayers.length} PLAYERS READY`;

  summary.style.fontWeight = "bold";
  summary.style.fontSize = "18px";
  summary.style.padding = "12px";
  summary.style.marginBottom = "10px";
  summary.style.borderRadius = "8px";
  summary.style.background = "#dcfce7";
  summary.style.color = "#166534";

  container.appendChild(summary);

  Object.entries(adminReadyPlayers).forEach(
    ([uid,player]) => {

      const row = document.createElement("div");

      row.style.padding = "12px";
      row.style.marginBottom = "8px";
      row.style.border = "1px solid #dddddd";
      row.style.borderRadius = "8px";

      const name = document.createElement("strong");

      name.textContent =
        player.name || "Player";

      row.appendChild(name);

      const details = document.createElement("p");

      details.textContent =
        `${player.ticketCount || 0} ticket(s) — ` +
        `${player.paid ? "Paid" : "Unpaid"}`;

      row.appendChild(details);

      const status = document.createElement("strong");

      if (!player.paid) {

        status.textContent = "WAITING FOR PAYMENT";
        status.style.color = "#777777";

      } else if (
        adminReadyStatuses[uid] === true
      ) {

        status.textContent = "🟢 READY";
        status.style.color = "#16a34a";

      } else {

        status.textContent = "🔴 NOT READY";
        status.style.color = "#dc2626";

      }

      row.appendChild(status);
      container.appendChild(row);

    }
  );
}

// ======================================
// UPDATE ADMIN PLAYER LIST
// ======================================

displayPlayers = function(data) {

  adminReadyPlayers = data || {};

  displayReadyPlayers();

};

// ======================================
// ADMIN LIVE READY LISTENER
// ======================================

startAdmin = function() {

  adminReadyStatuses = {};
  adminReadyPlayers = {};

  originalStartAdmin();

  listen("playerReady", snapshot => {

    adminReadyStatuses =
      snapshot.val() || {};

    displayReadyPlayers();

  });
};

// ======================================
// END OF READY AND BINGO BUTTON UPDATE
// ======================================
// AUTOMATIC READY BUTTON RESET FIX

const previousReadyButtonUpdate = updateBingoButton;

updateBingoButton = function() {

  const button = $("bingoBtn");

  if (!button) return;

  if (playerTickets.length === 0) {

    playerIsReady = false;
    readySubmitting = false;

    button.hidden = true;
    button.disabled = true;

    button.style.setProperty(
      "display", "none", "important"
    );

    return;
  }

  button.hidden = false;

  button.style.setProperty(
    "display", "block", "important"
  );

  previousReadyButtonUpdate();

};

// END OF AUTOMATIC READY BUTTON RESET FIX
// ======================================
// COMPACT ADMIN PLAYER READINESS PANEL
// ======================================

let readinessListOpen = false;
let readinessFilter = "waiting";

displayReadyPlayers = function() {

  const container = $("playersList");

  if (!container) return;

  container.innerHTML = "";

  const players = Object.entries(
    adminReadyPlayers || {}
  ).filter(([uid, player]) => player.paid);

  const readyPlayers = players.filter(
    ([uid]) => adminReadyStatuses[uid] === true
  );

  const waitingPlayers = players.filter(
    ([uid]) => adminReadyStatuses[uid] !== true
  );

  const total = players.length;
  const ready = readyPlayers.length;
  const waiting = waitingPlayers.length;

  const percentage = total
    ? Math.round((ready / total) * 100)
    : 0;

  // READINESS SUMMARY

  const summary = document.createElement("div");

  summary.style.cssText = `
    background: #ffffff;
    border: 1px solid #dddddd;
    border-radius: 12px;
    padding: 15px;
    margin-bottom: 12px;
  `;

  summary.innerHTML = `
    <h3>Player Readiness</h3>

    <div style="
      display:grid;
      grid-template-columns:repeat(3,1fr);
      gap:8px;
      text-align:center;
    ">

      <div>
        <small>Paid Players</small>
        <h2>${total}</h2>
      </div>

      <div>
        <small>Ready</small>
        <h2 style="color:#16a34a">
          ${ready}
        </h2>
      </div>

      <div>
        <small>Not Ready</small>
        <h2 style="color:#dc2626">
          ${waiting}
        </h2>
      </div>

    </div>

    <div style="
      background:#e5e7eb;
      height:14px;
      border-radius:20px;
      overflow:hidden;
    ">

      <div style="
        background:#16a34a;
        width:${percentage}%;
        height:100%;
        border-radius:20px;
      "></div>

    </div>

    <p style="text-align:center">
      ${percentage}% of players are ready
    </p>
  `;

  container.appendChild(summary);

  // VIEW OR HIDE PLAYER LIST

  const toggleButton = makeButton(
    readinessListOpen
      ? "HIDE PLAYERS ▲"
      : "VIEW PLAYERS ▼",
    () => {
      readinessListOpen = !readinessListOpen;
      displayReadyPlayers();
    }
  );

  toggleButton.style.width = "100%";

  container.appendChild(toggleButton);

  if (!readinessListOpen) return;

  // FILTER PLAYER STATUS

  const filter = document.createElement("select");

  filter.innerHTML = `
    <option value="waiting">
      Not Ready (${waiting})
    </option>

    <option value="ready">
      Ready (${ready})
    </option>

    <option value="all">
      All Players (${total})
    </option>
  `;

  filter.value = readinessFilter;

  filter.style.width = "100%";
  filter.style.margin = "10px 0";

  filter.onchange = () => {
    readinessFilter = filter.value;
    displayReadyPlayers();
  };

  container.appendChild(filter);

  // SCROLLABLE PLAYER LIST

  const list = document.createElement("div");

  list.style.cssText = `
    max-height:300px;
    overflow-y:auto;
    border:1px solid #dddddd;
    border-radius:10px;
    padding:8px;
  `;

  const selectedPlayers =
    readinessFilter === "ready"
      ? readyPlayers
      : readinessFilter === "waiting"
        ? waitingPlayers
        : players;

  if (!selectedPlayers.length) {

    const empty = document.createElement("p");

    empty.textContent =
      "No players in this category.";

    empty.style.textAlign = "center";

    list.appendChild(empty);
  }

  selectedPlayers.forEach(([uid, player]) => {

    const isReady =
      adminReadyStatuses[uid] === true;

    const row = document.createElement("div");

    row.style.cssText = `
      display:flex;
      justify-content:space-between;
      align-items:center;
      gap:10px;
      padding:12px 6px;
      border-bottom:1px solid #eeeeee;
    `;

    const info = document.createElement("div");

    const name = document.createElement("strong");

    name.textContent = player.name || "Player";

    const tickets = document.createElement("div");

    tickets.textContent =
      `${player.ticketCount || 0} ticket(s) — Paid`;

    tickets.style.fontSize = "12px";
    tickets.style.color = "#777777";

    info.append(name, tickets);

    const status = document.createElement("strong");

    status.textContent = isReady
      ? "🟢 READY"
      : "🔴 NOT READY";

    status.style.color = isReady
      ? "#16a34a"
      : "#dc2626";

    status.style.fontSize = "12px";

    row.append(info, status);

    list.appendChild(row);

  });

  container.appendChild(list);

};

// ======================================
// END OF COMPACT READINESS PANEL
// ======================================
// Unified BINGO-first, public verification and results update.
let liveIntents = {}, liveGame = {}, liveAnnouncements = {}, selectionBusy = false;
const readyClickFinal = $("bingoBtn").onclick;
const readyUpdateFinal = updateBingoButton;
const selectorFinal = updateTicketSelector;
const adminStartFinal = startAdmin;
const playerStartFinal = startPlayer;
const claimsDisplayFinal = displayClaims;
const announcementDisplayFinal = displayAnnouncements;
function activePublicClaims() {
  const entries = Object.values(liveAnnouncements);
  return entries.filter(e => e.type === "bingo-claim" && e.ticket && liveGame.patternStarted && e.roundId === liveGame.roundId && e.patternId === patternIdOf(liveGame) && !entries.some(r => (r.type === "wrong-bingo" || r.type === "winner") && r.uid === e.uid && r.claimId === e.claimId));
}
function hideOldSelector() {
  for (const id of ["ticketChoice","ticketChoiceLabel"]) $(id)?.style.setProperty("display","none","important");
}
updateTicketSelector = function(){selectorFinal();hideOldSelector();};
updateBingoButton = function(){
  readyUpdateFinal();hideOldSelector();
  if (!isAdmin()) renderSelection();
  if(playerIsReady && (selectionBusy || !!liveIntents[currentUser?.uid])) $("bingoBtn").disabled=true;
};
function resultOverlay(title, detail, color) {
  $("gameResultOverlay")?.remove();
  const box=element("div");box.id="gameResultOverlay";
  box.style.cssText=`position:fixed;inset:0;z-index:1000000;background:${color};color:white;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:20px;pointer-events:none`;
  const h=element("h1",title);h.style.cssText="font-size:clamp(30px,8vw,75px);color:#ffdf00";
  const d=element("div",detail);d.style.cssText="font-size:clamp(20px,5vw,42px);font-weight:bold;white-space:pre-line";
  box.append(h,d);document.body.append(box);setTimeout(()=>box.remove(),5500);
}
displayAnnouncements=function(data,id,winnerId){
  const initialized=announcementsInitialized, seen=new Set(seenAnnouncementIds);
  announcementDisplayFinal(data,id,winnerId);
  if(initialized) for(const [key,e] of Object.entries(data||{})){
    if(seen.has(key))continue;
    if(e.type==="wrong-bingo") {resultOverlay("❌ WRONG BINGO","Please wait for the caller.","#b91c1c");speak("Wrong bingo. Please wait for the caller.",true);}
    if(e.type==="continue-game") {resultOverlay("CONTINUE!","Get your tickets ready!","#16803c");speak("Continue playing!",true);}
    if(e.type==="winner") resultOverlay("🎉 CONGRATULATIONS! 🎉",`🏆 ${e.winner?.name || "Bingo winner"}\n${e.winner?.pattern || ""}\nTicket ${e.winner?.ticketNumber || ""}`,"#14532d");
  }
};
function renderPublicClaims(){
  const board=$(isAdmin()?"adminNumberBoard":"playerNumberBoard");
  if(!board)return;
  let panel=$("publicClaimPanel");
  if(!panel){panel=element("div");panel.id="publicClaimPanel";panel.style.cssText="background:#fff8e7;color:#352333;border:2px solid #eab308;border-radius:12px;padding:12px;margin:12px 0";}
  if(panel.parentNode!==board.parentNode || panel.nextSibling!==board)board.before(panel);
  const entries=Object.values(liveAnnouncements||{});
  const claims=new Map();
  for(const e of entries){if(e.type==="bingo-claim"&&e.ticket)claims.set(`${e.uid}/${e.claimId}`,{...e,status:"Pending"});}
  for(const e of entries){
    const key=`${e.uid}/${e.claimId}`;
    if(e.type==="winner"&&e.winner?.ticket){const w=e.winner;claims.set(key,{...claims.get(key),playerName:w.name,ticket:w.ticket,ticketNumber:w.ticketNumber,calledNumbers:w.calledNumbers,currentNumber:w.currentNumber,pattern:w.pattern,status:"Approved",time:e.time});}
    if(e.type==="wrong-bingo"&&claims.has(key))claims.get(key).status="Rejected";
  }
  panel.replaceChildren();panel.hidden=!claims.size;panel.style.display=claims.size?"block":"none";
  if(!claims.size)return;
  panel.append(element("h2","All claimed BINGO tickets"));
  for(const e of [...claims.values()].sort((a,b)=>(b.time||0)-(a.time||0))){
    const card=element("div");card.style.cssText="border:1px solid #d6b98a;border-radius:10px;padding:10px;margin:10px 0";
    card.append(element("h3",`${e.playerName||"Player"} — Ticket ${e.ticketNumber}`),element("p",`${patterns[e.pattern]||e.pattern||""} — BINGO number ${e.currentNumber??"--"}`));
    const grid=createTicketGrid(e.ticket,Object.values(e.calledNumbers||{}));
    for(const cell of grid.children){if(cell.textContent && Number(cell.textContent)===e.currentNumber){cell.style.background="#ffdf00";cell.style.color="#333";}else if(cell.classList.contains("called")){cell.style.background="#16803c";cell.style.color="white";}}
    const status=element("strong",e.status==="Approved"?"APPROVED — WINNER CONFIRMED":e.status==="Rejected"?"REJECTED — WRONG BINGO":"PENDING — Awaiting admin verification");
    status.style.color=e.status==="Approved"?"#16803c":e.status==="Rejected"?"#b91c1c":"#854d0e";
    card.append(grid,element("p","Called numbers: green · BINGO number: yellow"),status);panel.append(card);
  }
}
function renderSelection(){
  const intent=liveIntents[currentUser?.uid];
  if(!intent || !playerTickets.length){$("bingoSelectionPanel")?.remove();return;}
  if($("bingoSelectionPanel")?.dataset.claimId === intent.claimId)return;
  $("bingoSelectionPanel")?.remove();
  const panel=element("div");panel.id="bingoSelectionPanel";panel.dataset.claimId=intent.claimId;panel.style.cssText="padding:15px;border:2px solid #dc2626;border-radius:12px;background:#fff0f6";
  panel.append(element("h2","Which ticket are you claiming?"));
  const select=element("select");const placeholder=element("option","Select ticket");placeholder.value="";placeholder.disabled=true;placeholder.selected=true;select.append(placeholder);
  playerTickets.forEach((t,i)=>{const option=element("option",`Ticket ${i+1}`);option.value=String(i);select.append(option);});panel.append(select);
  const submit=makeButton("CONFIRM BINGO CLAIM",async()=>{
    if(selectionBusy)return;
    if(select.value===""){alert("Please select your claimed ticket.");return;}
    selectionBusy=true;submit.disabled=true;
    try{
      const uid=currentUser.uid;
      const [gs,ps,ins]=await Promise.all([get(ref(db,"game/current")),get(ref(db,playerPath(uid))),get(ref(db,`bingoIntents/${uid}`))]);
      const game=gs.val()||{}, player=ps.val(), saved=ins.val();
      if(!saved||saved.claimId!==intent.claimId||!game.patternStarted||game.roundId!==intent.roundId||patternIdOf(game)!==intent.patternId||game.currentNumber!==intent.currentNumber||!player?.paid)throw Error("Game or selection changed.");
      const ticketIndex=Number(select.value),ticket=normalizeTickets(player.tickets)[ticketIndex];if(!ticket)throw Error("Ticket not found.");
      const claim={playerName:player.name,ticketIndex,ticket,roundId:intent.roundId,patternId:intent.patternId,pattern:intent.pattern,calledNumbers:Object.values(game.calledNumbers||{}),currentNumber:intent.currentNumber,status:"Pending",time:Date.now()};
      const changes={};addFields(changes,adminClaimPath(uid,intent.claimId),claim);addFields(changes,playerClaimPath(uid,intent.claimId),claim);changes[`bingoIntents/${uid}`]=null;
      await update(ref(db),changes);message("claimStatus","Claim sent. Waiting for admin verification.");
    }catch(e){alert(e.message);}finally{selectionBusy=false;submit.disabled=false;updateBingoButton();}
  });
  submit.style.background="#16803c";
  panel.append(submit,makeButton("CANCEL",async()=>{if(selectionBusy)return;try{await set(ref(db,`bingoIntents/${currentUser.uid}`),null);}catch(e){alert(e.message);}}));
  $("bingoBtn").after(panel);
}
$("bingoBtn").onclick=async function(event){
  if(!playerIsReady)return readyClickFinal.call(this,event);
  if(!currentUser||isAdmin()||!patternStarted||!currentNumber||selectionBusy||claimPending||liveIntents[currentUser.uid]|| (latestClaimStatus === "Approved" && latestClaimPattern === currentPatternId))return;
  const intent={claimId:push(ref(db,`claims/${currentUser.uid}`)).key,roundId:currentRoundId,patternId:currentPatternId,pattern:currentPattern,currentNumber,time:Date.now()};
  selectionBusy=true;updateBingoButton();
  try{const player=(await get(ref(db,playerPath(currentUser.uid)))).val();if(!player?.paid)return;intent.playerName=player.name;await set(ref(db,`bingoIntents/${currentUser.uid}`),intent);}catch(e){alert(e.message);}finally{selectionBusy=false;updateBingoButton();}
};
async function continueGameFinal(){
  if(!isAdmin()||adminBusy)return;adminBusy=true;
  try{const [g,c,i]=await Promise.all([get(ref(db,"game/current")),get(ref(db,"claims")),get(ref(db,"bingoIntents"))]);const game=g.val()||{};if(!game.waitingForContinue||!game.patternStarted)return;if(hasApprovedClaims(c.val(),game)){alert("A winner is approved. Finish the winning pattern instead.");return;}if(i.exists()||hasPendingClaims(c.val(),game)){alert("Check all pending claims first.");return;}await update(ref(db),{"game/current/waitingForContinue":null,[`announcements/${push(ref(db,"announcements")).key}`]:{type:"continue-game",message:"CONTINUE!",roundId:game.roundId,patternId:patternIdOf(game),time:Date.now()}});}catch(e){alert(e.message);}finally{adminBusy=false;}
}
displayClaims=function(data){
  claimsDisplayFinal(data);
  if(liveGame.patternStarted && hasApprovedClaims(data,liveGame)) {
    const finish=makeButton("FINISH WINNING PATTERN",finishWinningPattern);
    finish.style.cssText="background:#16803c;color:white;width:100%;font-weight:bold";
    $("claimsList").prepend(finish);
    return;
  }
  const pause=liveGame.waitingForContinue;if(!pause||!liveGame.patternStarted)return;
  const entries=Object.entries(data||{}).flatMap(([uid,claims])=>Object.entries(claims||{}).map(([claimId,claim])=>({uid,claimId,claim}))).sort((a,b)=>Number(b.claim.status==="Pending")-Number(a.claim.status==="Pending")||(b.claim.time||0)-(a.claim.time||0));
  const index=entries.findIndex(e=>e.uid===pause.uid&&e.claimId===pause.claimId);
  const card=$("claimsList").querySelectorAll(".admin-claim-card")[index]||$("claimsList");const button=makeButton("CONTINUE",continueGameFinal);button.style.cssText="background:#16803c;color:white;width:100%;font-weight:bold";card.append(button);
};
function refreshFinal(){renderPublicClaims();if(isAdmin()){displayClaims(adminClaims);}else{renderSelection();updateBingoButton();}}
function startFinalListeners(){
  liveGame={};liveIntents={};liveAnnouncements={};selectionBusy=false;$("bingoSelectionPanel")?.remove();$("publicClaimPanel")?.remove();
  listen("game/current",s=>{liveGame=s.val()||{};refreshFinal();});
  listen("announcements",s=>{liveAnnouncements=s.val()||{};refreshFinal();});
  listen("bingoIntents",s=>{
    liveIntents=s.val()||{};
    for(const [uid,intent] of Object.entries(liveIntents)){const key=`${uid}/${intent.claimId}`;if(!locallyCelebratedClaimIds.has(key)){locallyCelebratedClaimIds.add(key);showBingoCelebration(intent.playerName,intent.currentNumber,intent.pattern,uid);}}
    if(isAdmin()){$("adminSelectionNotice")?.remove();if(Object.keys(liveIntents).length){const notice=element("div","🎆 BINGO! Waiting for ticket selection.");notice.id="adminSelectionNotice";for(const [uid,intent] of Object.entries(liveIntents))notice.append(element("p",intent.playerName),makeButton("CANCEL SELECTION",async()=>{if(confirm("Cancel this selection?"))await set(ref(db,`bingoIntents/${uid}`),null);}));$("claimsList").before(notice);}}
    refreshFinal();
  });
}
startAdmin=function(){adminStartFinal();startFinalListeners();};
startPlayer=function(){playerStartFinal();startFinalListeners();};

// Keep the old pre-claim selector hidden even during screen initialization.
const bingoFirstStyle = document.createElement("style");
bingoFirstStyle.textContent = "#ticketChoice,#ticketChoiceLabel{display:none!important}";
document.head.appendChild(bingoFirstStyle);
// Dual currency and end-of-day controls
const audInput=element("input"); audInput.id="ticketPriceAUD"; audInput.type="number"; audInput.min="0"; audInput.step="0.01"; audInput.placeholder="Ticket price (AUD)"; $("ticketPrice").step="0.01"; $("ticketPrice").after(audInput);
const currencySelect=element("select"); currencySelect.id="ticketCurrency"; currencySelect.setAttribute("aria-label","Payment currency");
for(const [value,label] of [["SBD","Solomon Islands (SBD)"],["AUD","Kiribati (AUD)"]]) {const o=element("option",label);o.value=value;currencySelect.append(o);}
const totalLabel=element("p"); totalLabel.id="paymentTotal"; $("ticketCount").after(currencySelect,totalLabel);
function updatePaymentTotal(){const currency=$("ticketCurrency")?.value;const price=currency==="AUD"?currentSettings.ticketPriceAUD:currentSettings.ticketPrice;const count=Number($("ticketCount").value);message("paymentTotal",typeof price==="number"&&Number.isInteger(count)&&count>=1&&count<=6?`Total: ${currency} $${(price*count).toFixed(2)}`:"Select currency and wait for ticket price.");}
currencySelect.onchange=updatePaymentTotal; $("ticketCount").addEventListener("input",updatePaymentTotal);
async function endDay(){
 if(!isAdmin()||adminBusy)return;
 if(!confirm("End today's bingo session? Ticket sales will close. Existing records will remain."))return;
 adminBusy=true;
 try{const [g,c,i,p]=await Promise.all(["game/current","claims","bingoIntents","adminPaymentRequests"].map(path=>get(ref(db,path))));const game=g.val()||{};
 if(game.patternStarted||hasPendingClaims(c.val(),game)||i.exists())throw Error("Finish the active pattern and resolve claims first.");
 if(Object.values(p.val()||{}).some(x=>x.status!=="Paid"))throw Error("Resolve outstanding payment requests first.");
 await update(ref(db,"game/current"),{sessionEnded:true,patternStarted:false,endedAt:Date.now()});
 }catch(e){alert(e.message);}finally{adminBusy=false;}
}
const updateBingoBeforeEnd=updateBingoButton;updateBingoButton=function(){updateBingoBeforeEnd();if(sessionEnded&&$("bingoBtn"))$("bingoBtn").disabled=true;};
// Multiple winners: keep calling paused until the admin finishes the pattern.
function hasApprovedClaims(data,game) {
  return Object.values(data||{}).some(group=>Object.values(group||{}).some(c=>c.status==="Approved" && c.roundId===game.roundId && c.patternId===patternIdOf(game)));
}
async function finishWinningPattern(){
  if(!isAdmin()||adminBusy)return;
  if(!confirm("Have all players had time to claim on this number? Finish this pattern?"))return;
  adminBusy=true;
  try {
    const [g,c,i]=await Promise.all(["game/current","claims","bingoIntents"].map(path=>get(ref(db,path))));
    const game=g.val()||{};
    if(!game.patternStarted||!hasApprovedClaims(c.val(),game))throw Error("Approve a winner first.");
    if(i.exists()||hasPendingClaims(c.val(),game))throw Error("Wait for all ticket selections and check every pending claim first.");
    await financeCommit(root=>{
      const g=root.game.current;
      if(g.patternId!==game.patternId || !g.patternStarted || Object.keys(root.bingoIntents||{}).length || hasPendingClaims(root.claims,g)) throw Error("Claims changed. Review again.");
      const winners=Object.keys(root.claims||{}).filter(uid=>Object.values(root.claims[uid]).some(x=>x.status==="Approved"&&x.roundId===g.roundId&&x.patternId===g.patternId)).sort();
      if(!winners.length) throw Error("No winners.");
      const prize=root.settings.current.cashPrizes?.[g.pattern];
      if(!prize) throw Error("Set explicit cash prize amounts (zero for product prizes) before play.");
      for(const [index,uid] of winners.entries()){
        const req=root.adminPaymentRequests?.[uid]; if(!req || !["SBD","AUD"].includes(req.currency)) throw Error("Winner currency missing.");
        const total=prize[req.currency]; if(!Number.isSafeInteger(total)||total<0)throw Error("Invalid prize.");
        const share=Math.floor(total/winners.length)+(index<total%winners.length?1:0);
        financeEntry(financeAccount(root,uid,req.name),"prize_"+g.patternId,{kind:"prize",currency:req.currency,cents:share,game:root.settings.current.financeGameId||g.roundId,gameNumber:financeGameNumber(root,root.settings.current.financeGameId||g.roundId),time:Date.now(),pattern:g.pattern});
      }
      g.patternStarted=false; delete g.waitingForContinue;
    });
    alert("Winning pattern finished. You may select the next pattern.");
  }catch(e){alert(e.message);}finally{adminBusy=false;}
}
// Persistent finance — amounts in integer cents. Admin-only ledger writes.
function moneyCents(v){const n=Number(v);const c=Math.round(n*100);if(!Number.isFinite(n)||n<0||!Number.isSafeInteger(c)||Math.abs(n*100-c)>0.00001)throw Error("Enter a valid amount with at most two decimals.");return c;}
function financeSet(root,path,value){const parts=path.split("/");let obj=root;for(const k of parts.slice(0,-1))obj=obj[k]|| (obj[k]={});if(value===null)delete obj[parts.at(-1)];else obj[parts.at(-1)]=value;}
function financeAccount(root,uid,name){root.financeAccounts??={};const a=root.financeAccounts[uid]??={name,entries:{}};a.entries??={};return a;}
function financeBalance(a,c){return Object.values(a?.entries||{}).filter(x=>x.currency===c).reduce((n,x)=>n+x.cents,0);}
function financeEntry(a,id,e){if(a.entries[id])throw Error("Already recorded.");a.entries[id]=e;}
async function financeCommit(fn){if(!isAdmin())throw Error("Admin only.");let failure;await get(ref(db));const result=await runTransaction(ref(db),root=>{try{if(!root)return;fn(root);failure=null;return root;}catch(e){failure=e;return;}},{applyLocally:false});if(!result.committed)throw failure||Error("Transaction not committed. Retry after refreshing.");}
let financeCurrentRequest=null, financePlayerAccount=null;
function refreshFinancePayment(){
 const r=financeCurrentRequest;if(!r||r.status==="Paid")return;
 if(financePlayerAccount===null){message("paymentStatus","Checking available balance…");show("receiptSentBtn",false);return;}
 const due=Math.max(0,moneyCents(r.totalAmount)-financeBalance(financePlayerAccount,r.currency));
 message("paymentStatus",due===0?"Your balance covers the tickets. No payment needed. Waiting for admin approval.":r.receiptSent?"Receipt sent. Waiting for admin verification.":`Please send ${financeMoney(r.currency,due)} and send your receipt to admin, then mark receipt sent.`);
 show("receiptSentBtn",due>0&&!r.receiptSent);
}
function financeGameNumber(root,id){root.financeGameNumbers??={};if(!root.financeGameNumbers[id]){root.financeGameNumbers[id]=Math.max(0,...Object.values(root.financeGameNumbers).filter(Number.isSafeInteger))+1;}return root.financeGameNumbers[id];}
function financeCheckReference(root,c,reference){const key=reference.trim().toLowerCase();for(const a of Object.values(root.financeAccounts||{}))for(const e of Object.values(a.entries||{}))if(e.currency===c&&e.reference?.trim().toLowerCase()===key)throw Error("Reference already used.");for(const group of Object.values(root.financeDeposits||{}))for(const d of Object.values(group))if(d.status==="Confirmed"&&d.currency===c&&d.reference.trim().toLowerCase()===key)throw Error("Reference already used.");}
function financeField(type,placeholder){const n=element("input");n.type=type;n.placeholder=placeholder;if(type==="number"){n.min="0.01";n.step="0.01";}return n;}
function financeCurrency(){const n=element("select");for(const c of ["SBD","AUD"]){const o=element("option",c);o.value=c;n.append(o);}return n;}
function financeMoney(c,n){return c+" $"+(n/100).toFixed(2);}
function financeAction(label,fn){return makeButton(label,async()=>{try{await fn();}catch(e){alert(e.message);}});}
function financePanel(id,parent){$(id)?.remove();const p=element("section");p.id=id;p.style.cssText="border:1px solid #aaa;padding:12px;margin-top:20px;border-radius:10px";$(parent).append(p);return p;}
function startFinancePlayer(){financePlayerAccount=null;const p=financePanel("financePlayer","playerSection"),uid=currentUser.uid;const amount=financeField("number","Deposit amount"),currency=financeCurrency(),reference=financeField("text","Payment reference"),balance=element("div"),history=element("div"),notice=element("p"),requests=element("div");p.append(element("h2","My finance"),balance,notice,element("h3","Optional advance deposit"),element("p","Only complete this section if you wish to deposit money in advance. Pay-per-game players can ignore it. Keep this browser and do not clear its data. Contact admin for refunds."),amount,currency,reference,financeAction("SEND DEPOSIT REQUEST",async()=>{const name=$("playerName").value.trim(),cents=moneyCents(amount.value),referenceText=reference.value.trim();if(!name||name.length>100||!cents||!referenceText||referenceText.length>150)throw Error("Enter your name, amount and payment reference.");await set(push(ref(db,`financeDeposits/${uid}`)),{name,cents,currency:currency.value,reference:referenceText,status:"Pending",time:Date.now()});amount.value="";reference.value="";alert("Deposit request sent. Await verification.");}),requests,element("h3","Game history"),history);listen(`financeAccounts/${uid}`,snap=>{const a=snap.val()||{};balance.textContent=["SBD","AUD"].map(c=>financeMoney(c,financeBalance(a,c))).join(" | ");notice.textContent=a.notice||"";if(a.name&&!$("playerName").value)$("playerName").value=a.name;financePlayerAccount=a;refreshFinancePayment();renderFinanceHistory(history,a);});listen(`financeDeposits/${uid}`,snap=>{requests.replaceChildren(...Object.values(snap.val()||{}).map(e=>element("p",`${financeMoney(e.currency,e.cents)} — ${e.status}`)));});}
function startFinanceAdmin(){const p=financePanel("financeAdmin","adminSection"),search=financeField("search","Search player name"),list=element("div"),deposits=element("div"),summary=element("details"),totals=element("div");let accounts={},expenses={};summary.append(element("summary","Business finance summary"),totals);const expense=financeField("number","Expense amount"),ec=financeCurrency(),reason=financeField("text","Expense description");summary.append(expense,ec,reason,financeAction("RECORD EXPENSE",async()=>{const cents=moneyCents(expense.value);if(!cents||!reason.value.trim())throw Error("Enter expense and description.");await set(push(ref(db,"financeExpenses")),{cents,currency:ec.value,description:reason.value.trim(),time:Date.now()});expense.value="";}));p.append(element("h2","Finance"),element("h3","Deposit requests"),deposits,element("h3","Player balances"),search,list,summary);function render(){list.replaceChildren();for(const [uid,a] of Object.entries(accounts)){if(!String(a.name).toLowerCase().includes(search.value.toLowerCase()))continue;const row=element("div");row.append(element("strong",a.name));for(const c of ["SBD","AUD"]){const b=financeBalance(a,c),n=element("span"," | "+financeMoney(c,b));if(b<moneyCents(currentSettings[c==="AUD"?"ticketPriceAUD":"ticketPrice"]||0))n.style.color="red";row.append(n);}row.append(financeAction("Notify",()=>set(ref(db,`financeAccounts/${uid}/notice`),"Please check your available balance before joining the next game.")),financeAction("Record refund",async()=>{const c=prompt("Currency SBD or AUD");if(!["SBD","AUD"].includes(c))return;const v=prompt("Amount already refunded externally");if(v===null)return;const cents=moneyCents(v);if(!cents||!confirm("Confirm external refund was sent?"))return;const id=push(ref(db,"financeExpenses")).key;await financeCommit(root=>{const a=root.financeAccounts[uid];if(financeBalance(a,c)<cents)throw Error("Insufficient balance.");financeEntry(a,id,{kind:"refund",currency:c,cents:-cents,time:Date.now()});});}));list.append(row);}totals.replaceChildren();for(const c of ["SBD","AUD"]){const t={deposit:0,sale:0,prize:0,refund:0};let liability=0;for(const a of Object.values(accounts)){liability+=financeBalance(a,c);for(const e of Object.values(a.entries||{}))if(e.currency===c)t[e.kind]=(t[e.kind]||0)+Math.abs(e.cents);}const exp=Object.values(expenses).filter(e=>e.currency===c).reduce((n,e)=>n+e.cents,0);totals.append(element("h4",c),element("p",`Deposits ${financeMoney(c,t.deposit)} | Sales ${financeMoney(c,t.sale)} | Prizes ${financeMoney(c,t.prize)} | Refunds ${financeMoney(c,t.refund)} | Expenses ${financeMoney(c,exp)} | Net profit ${financeMoney(c,t.sale-t.prize-exp)} | Player balances owed ${financeMoney(c,liability)}`));}}search.oninput=render;listen("financeAccounts",s=>{accounts=s.val()||{};render();});listen("financeExpenses",s=>{expenses=s.val()||{};render();});listen("financeDeposits",s=>{deposits.replaceChildren();for(const [uid,group] of Object.entries(s.val()||{}))for(const [id,e] of Object.entries(group)){if(e.status!=="Pending")continue;const row=element("div",`${e.name} | ${financeMoney(e.currency,e.cents)} | ${e.reference}`);row.append(financeAction("Confirm deposit",async()=>{if(!confirm("Verify actual receipt and check it has not been used before."))return;await financeCommit(root=>{const d=root.financeDeposits[uid][id];if(d.status!=="Pending")throw Error("Already processed.");for(const group of Object.values(root.financeDeposits))for(const x of Object.values(group))if(x.status==="Confirmed"&&x.currency===d.currency&&x.reference.trim().toLowerCase()===d.reference.trim().toLowerCase())throw Error("Reference already used.");financeCheckReference(root,d.currency,d.reference);financeEntry(financeAccount(root,uid,d.name),id,{kind:"deposit",currency:d.currency,cents:d.cents,reference:d.reference,time:Date.now()});d.status="Confirmed";});}),financeAction("Reject",()=>financeCommit(root=>{const d=root.financeDeposits[uid][id];if(d.status!=="Pending")throw Error("Already processed.");d.status="Rejected";})));deposits.append(row);}});}
const financeAdminOriginal=startAdmin,financePlayerOriginal=startPlayer;startAdmin=function(){financeAdminOriginal();startFinanceAdmin();};startPlayer=function(){financePlayerOriginal();startFinancePlayer();};

function renderFinanceHistory(history,a){
 history.replaceChildren();
 const entries=Object.entries(a.entries||{}).sort(([ka,x],[kb,y])=>x.time-y.time||ka.localeCompare(kb));
 for(const c of ["SBD","AUD"]){
  const rows=new Map();let running=0;const other=[];
  for(const [id,e] of entries){if(e.currency!==c)continue;const before=running;running+=e.cents;
   if(e.kind==="sale"||e.kind==="prize"){
    const key=e.game||id;let r=rows.get(key);if(!r){r={number:e.gameNumber,previous:before,spending:0,prizes:0,updated:running};rows.set(key,r);}
    if(e.kind==="sale")r.spending-=e.cents;else r.prizes+=e.cents;r.updated=running;
   }else other.push(`${new Date(e.time).toLocaleString()} | ${e.kind} | ${financeMoney(c,e.cents)}`);
  }
  history.append(element("h4",c));
  const wrap=element("div");wrap.style.overflowX="auto";const table=element("table");table.style.cssText="width:100%;border-collapse:collapse;font-size:13px";
  function row(values,header=false){const tr=element("tr");values.forEach((v,i)=>{const td=element(header?"th":"td",String(v));td.style.cssText="padding:6px;border:1px solid #aaa;text-align:"+(i?"right":"left");tr.append(td);});table.append(tr);}
  row(["Game","Previous balance","Spending","Prizes","Updated balance"],true);
  for(const r of rows.values())row([r.number?"Game "+r.number:"Earlier game",... [r.previous,r.spending,r.prizes,r.updated].map(n=>"$"+(n/100).toFixed(2))]);
  wrap.append(table);history.append(wrap);if(!rows.size)history.append(element("p","No games recorded yet."));
  if(other.length){const d=element("details");d.append(element("summary","Deposit and refund records"),...other.map(t=>element("p",t)));history.append(d);}
 }
}
