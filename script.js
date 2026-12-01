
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

// FIREBASE CONNECTION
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

let currentUser = null;
let calledNumbers = [];
let playerTickets = [];
let currentPattern = "";
let claimPending = false;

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

const $ = id => document.getElementById(id);

function show(id, visible) {
  $(id).hidden = !visible;
}

function message(id, text) {
  $(id).textContent = text;
}

// VOICE CALLER
function speak(text) {
  if (!("speechSynthesis" in window)) {
    alert("Voice calling is not supported in this browser.");
    return;
  }

  speechSynthesis.cancel();

  const voice = new SpeechSynthesisUtterance(text);
  voice.rate = 0.9;
  voice.pitch = 1;
  voice.volume = 1;

  const voices = speechSynthesis.getVoices();
  const preferred = voices.find(v =>
    /female|samantha|zira|susan|karen/i.test(v.name)
  );

  if (preferred) voice.voice = preferred;

  speechSynthesis.speak(voice);
}

// LOGIN
$("adminLoginBtn").onclick = () => show("loginForm", true);

$("submitAdminLogin").onclick = async () => {
  try {
    await signInWithEmailAndPassword(
      auth,
      $("adminEmail").value.trim(),
      $("adminPassword").value
    );
  } catch (error) {
    message("loginMessage", error.message);
  }
};

$("playerLoginBtn").onclick = async () => {
  try {
    await signInAnonymously(auth);
  } catch (error) {
    message("loginMessage", error.message);
  }
};

$("adminLogoutBtn").onclick = () => signOut(auth);
$("playerLogoutBtn").onclick = () => signOut(auth);

// AUTHENTICATION
onAuthStateChanged(auth, async user => {
  currentUser = user;

  show("loginSection", !user);
  show("adminSection", false);
  show("playerSection", false);

  if (!user) return;

  if (user.uid === ADMIN_UID) {
    show("adminSection", true);
    startAdmin();
  } else {
    show("playerSection", true);
    startPlayer();
  }
});

// 90-BALL TICKET GENERATOR
function generateTicket() {
  const ticket = Array.from({ length: 3 }, () =>
    Array(9).fill(null)
  );

  const columns = Array.from({ length: 9 }, (_, i) => i);
  columns.sort(() => Math.random() - 0.5);

  const selected = [[], [], []];

  // Give each row five different columns.
  for (let row = 0; row < 3; row++) {
    const rowColumns = [...columns]
      .sort(() => Math.random() - 0.5)
      .slice(0, 5);

    selected[row] = rowColumns;
  }

  // Make sure every column has at least one number.
  for (let col = 0; col < 9; col++) {
    if (!selected.some(row => row.includes(col))) {
      const row = Math.floor(Math.random() * 3);
      const replace = selected[row].find(c =>
        selected.filter(r => r.includes(c)).length > 1
      );
      selected[row].splice(selected[row].indexOf(replace), 1, col);
    }
  }

  // Sort numbers inside each column.
  for (let col = 0; col < 9; col++) {
    const rows = [0, 1, 2].filter(row =>
      selected[row].includes(col)
    );

    let min = col === 0 ? 1 : col * 10;
    let max = col === 8 ? 90 : col * 10 + 9;

    const values = [];

    while (values.length < rows.length) {
      const number = Math.floor(Math.random() * (max - min + 1)) + min;
      if (!values.includes(number)) values.push(number);
    }

    values.sort((a, b) => a - b);

    rows.sort((a, b) => a - b);

    rows.forEach((row, i) => {
      ticket[row][col] = values[i];
    });
  }

  return ticket;
}

// DISPLAY NUMBER BOARDS
function drawBoard(id) {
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

// DISPLAY PLAYER TICKETS
function displayTickets() {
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

    ticket.forEach(row => {
      row.forEach(number => {
        const cell = document.createElement("div");
        cell.className = "ticket-cell";
        cell.textContent = number ?? "";

        if (number && calledNumbers.includes(number)) {
          cell.classList.add("called");
        }

        grid.appendChild(cell);
      });
    });

    wrapper.appendChild(grid);
    container.appendChild(wrapper);
  });
}

// WINNING PATTERN CHECKER
function getFilledRow(ticket, row) {
  return ticket[row].filter(number => number !== null);
}

function getLineResults(ticket) {
  return [0, 1, 2].map(row =>
    getFilledRow(ticket, row).every(number =>
      calledNumbers.includes(number)
    )
  );
}

function checkPattern(ticket, pattern) {
  const lines = getLineResults(ticket);

  const allNumbers = ticket.flat().filter(n => n !== null);

  const sides = [];

  for (let row = 0; row < 3; row++) {
    const filled = getFilledRow(ticket, row);
    sides.push(filled[0], filled[filled.length - 1]);
  }

  const top = getFilledRow(ticket, 0);
  const bottom = getFilledRow(ticket, 2);

  const fourCorners = [
    top[0],
    top[top.length - 1],
    bottom[0],
    bottom[bottom.length - 1]
  ];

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
      return fourCorners.every(n => calledNumbers.includes(n));

    case "sixCorners":
      return sides.every(n => calledNumbers.includes(n));

    case "fullHouse":
      return allNumbers.every(n => calledNumbers.includes(n));

    default:
      return false;
  }
}

// GAME LISTENER
function listenToGame() {
  onValue(ref(db, "game/current"), snapshot => {
    const game = snapshot.val();
    if (!game) return;

    calledNumbers = game.calledNumbers || [];
    currentPattern = game.pattern || "";

    $("currentNumber").textContent = game.currentNumber || "--";
    $("playerCurrentNumber").textContent = game.currentNumber || "--";

    message(
      "adminPatternStatus",
      game.patternStarted
        ? `Active pattern: ${patterns[currentPattern] || currentPattern}`
        : "No pattern started."
    );

    message(
      "playerPattern",
      game.patternStarted
        ? `Winning pattern: ${patterns[currentPattern] || currentPattern}`
        : "Waiting for the admin to start a pattern."
    );

    drawBoard("adminNumberBoard");
    drawBoard("playerNumberBoard");
    displayTickets();

    updateBingoButton();
  });
}

// ADMIN CONTROLS
function startAdmin() {
  listenToGame();

  onValue(ref(db, "paymentRequests"), snapshot => {
    displayPaymentRequests(snapshot.val() || {});
  });

  onValue(ref(db, "players"), snapshot => {
    displayPlayers(snapshot.val() || {});
  });

  onValue(ref(db, "claims"), snapshot => {
    displayClaims(snapshot.val() || {});
  });

  onValue(ref(db, "announcements"), snapshot => {
    displayAnnouncements(snapshot.val() || {}, "adminAnnouncements");
  });
}

// START WINNING PATTERN
$("startPatternBtn").onclick = async () => {
  const pattern = $("patternSelect").value;

  await update(ref(db, "game/current"), {
    pattern,
    patternStarted: true,
    calledNumbers: [],
    currentNumber: null
  });

  speak(`${patterns[pattern]}! Get your tickets ready! The game is about to begin!`);
};

// CALL NEXT NUMBER
$("nextNumberBtn").onclick = async () => {
  const snapshot = await get(ref(db, "game/current"));
  const game = snapshot.val() || {};

  if (!game.patternStarted) {
    alert("Please start a winning pattern first.");
    return;
  }

  const available = [];

  for (let n = 1; n <= 90; n++) {
    if (!(game.calledNumbers || []).includes(n)) {
      available.push(n);
    }
  }

  if (!available.length) {
    alert("All 90 numbers have been called!");
    return;
  }

  const number = available[Math.floor(Math.random() * available.length)];
  const updated = [...(game.calledNumbers || []), number];

  await update(ref(db, "game/current"), {
    calledNumbers: updated,
    currentNumber: number
  });

  speak(`Number ${number}`);
};

$("testVoiceBtn").onclick = () => {
  speak("Welcome to Enjoy Stevella Bingo. Good luck everyone!");
};

// SAVE GAME SETTINGS
$("saveSettingsBtn").onclick = async () => {
  await set(ref(db, "settings/current"), {
    prize: $("prizeDescription").value.trim(),
    ticketPrice: Number($("ticketPrice").value),
    maxPlayers: Number($("maxPlayers").value),
    paymentInstructions: $("paymentInstructions").value.trim()
  });

  alert("Game settings saved.");
};

// PAYMENT REQUEST DISPLAY
function displayPaymentRequests(data) {
  const container = $("paymentRequests");
  container.innerHTML = "";

  Object.entries(data).forEach(([uid, request]) => {
    const item = document.createElement("div");

    const title = document.createElement("p");
    title.textContent =
      `${request.name} — ${request.ticketCount} ticket(s) — ${request.status || "Unpaid"}`;

    item.appendChild(title);

    const receipt = document.createElement("p");
    receipt.textContent = request.receiptSent
      ? "Receipt marked as sent. Please check Messenger."
      : "Waiting for receipt confirmation.";

    item.appendChild(receipt);

    if (request.status !== "Paid") {
      const button = document.createElement("button");
      button.textContent = "CONFIRM PAYMENT";

      button.onclick = async () => {
        const tickets = [];

        for (let i = 0; i < request.ticketCount; i++) {
          tickets.push(generateTicket());
        }

        await set(ref(db, `players/${uid}`), {
          name: request.name,
          tickets,
          paid: true
        });

        await update(ref(db, `paymentRequests/${uid}`), {
          status: "Paid"
        });

        alert(`${request.name}'s payment confirmed and tickets generated.`);
      };

      item.appendChild(button);
    }

    container.appendChild(item);
  });
}

// PLAYER LIST
function displayPlayers(data) {
  const container = $("playersList");
  container.innerHTML = "";

  Object.values(data).forEach(player => {
    const item = document.createElement("div");
    item.textContent =
      `${player.name} — ${player.tickets?.length || 0} ticket(s) — ${player.paid ? "Paid" : "Unpaid"}`;
    container.appendChild(item);
  });
}

// CLAIM DISPLAY AND ADMIN VERIFICATION
function displayClaims(data) {
  const container = $("claimsList");
  container.innerHTML = "";

  Object.entries(data).forEach(([uid, userClaims]) => {
    Object.entries(userClaims || {}).forEach(([claimId, claim]) => {
      const item = document.createElement("div");

      const description = document.createElement("p");
      description.textContent =
        `${claim.playerName || "Player"} — Ticket ${Number(claim.ticketIndex) + 1} — ${claim.status}`;

      item.appendChild(description);

      if (claim.status === "Pending") {
        const approve = document.createElement("button");
        approve.textContent = "APPROVE";

        approve.onclick = async () => {
          const playerSnapshot = await get(ref(db, `players/${uid}`));
          const player = playerSnapshot.val();

          const gameSnapshot = await get(ref(db, "game/current"));
          const game = gameSnapshot.val();

          const ticket = player?.tickets?.[claim.ticketIndex];

          if (
            !ticket ||
            !game ||
            !game.patternStarted ||
            !checkPattern(ticket, game.pattern)
          ) {
            alert("This ticket does not meet the winning pattern yet.");
            return;
          }

          await update(
            ref(db, `claims/${uid}/${claimId}`),
            { status: "Approved" }
          );

          await publishAnnouncement(
            `BINGO WINNER CONFIRMED! Congratulations to ${player.name}!`
          );
        };

        const reject = document.createElement("button");
        reject.textContent = "REJECT";

        reject.onclick = async () => {
          await update(
            ref(db, `claims/${uid}/${claimId}`),
            { status: "Rejected" }
          );

          await publishAnnouncement(
            "A BINGO claim was checked and rejected. The game continues!"
          );
        };

        item.append(approve, reject);
      }

      container.appendChild(item);
    });
  });
}

// PUBLIC ANNOUNCEMENTS
async function publishAnnouncement(text) {
  await push(ref(db, "announcements"), {
    message: text,
    time: Date.now()
  });
}

function displayAnnouncements(data, id) {
  const container = $(id);
  container.innerHTML = "";

  Object.values(data)
    .sort((a, b) => b.time - a.time)
    .forEach(entry => {
      const item = document.createElement("div");
      item.textContent = entry.message;
      container.appendChild(item);
    });
}

// PLAYER AREA
function startPlayer() {
  listenToGame();

  onValue(ref(db, `players/${currentUser.uid}`), snapshot => {
    const player = snapshot.val();

    playerTickets = player?.tickets || [];

    if (player?.paid) {
      message("paymentStatus", "Payment confirmed! Your tickets are ready.");
      show("receiptSentBtn", false);
    }

    displayTickets();
    updateBingoButton();
  });

  onValue(ref(db, `paymentRequests/${currentUser.uid}`), snapshot => {
    const request = snapshot.val();

    if (request) {
      message(
        "paymentStatus",
        `Request received. Status: ${request.status || "Unpaid"}`
      );
    }
  });

  onValue(ref(db, `announcements`), snapshot => {
    displayAnnouncements(snapshot.val() || {}, "playerAnnouncements");
  });

  onValue(ref(db, `claims/${currentUser.uid}`), snapshot => {
    const claims = snapshot.val() || {};
    const latest = Object.values(claims).pop();

    if (latest) {
      message("claimStatus", `Your claim: ${latest.status}`);
      claimPending = latest.status === "Pending";
      updateBingoButton();
    }
  });
}

// PLAYER GAME DETAILS
onValue(ref(db, "settings/current"), snapshot => {
  const settings = snapshot.val();
  if (!settings) return;

  $("gameDetails").textContent =
    `Prize: ${settings.prize || "To be announced"} | Ticket price: $${settings.ticketPrice || 0} SBD | ${settings.paymentInstructions || ""}`;
});

// REQUEST TICKETS
$("requestTicketsBtn").onclick = async () => {
  const name = $("playerName").value.trim();
  const count = Number($("ticketCount").value);

  if (!name || count < 1 || count > 6) {
    alert("Enter your name and request between 1 and 6 tickets.");
    return;
  }

  await set(ref(db, `paymentRequests/${currentUser.uid}`), {
    name,
    ticketCount: count,
    status: "Unpaid",
    receiptSent: false
  });

  show("receiptSentBtn", true);
  message("paymentStatus", "Request sent. Please make your payment.");
};

// RECEIPT SENT BUTTON
$("receiptSentBtn").onclick = async () => {
  await update(
    ref(db, `paymentRequests/${currentUser.uid}`),
    { receiptSent: true }
  );

  message(
    "paymentStatus",
    "Thank you! Please wait while the admin checks your payment."
  );
};

// CHECK IF PLAYER CAN CLAIM
function updateBingoButton() {
  const hasTickets = playerTickets.length > 0;
  const started = Boolean(currentPattern);
  const alreadyClaimed = claimPending;

  $("bingoBtn").disabled =
    !hasTickets || !started || alreadyClaimed;
}

// PLAYER BINGO CLAIM
$("bingoBtn").onclick = async () => {
  if (!currentUser || !playerTickets.length || !currentPattern) return;

  const choice = prompt(
    `Enter your ticket number (1 to ${playerTickets.length})`
  );

  const index = Number(choice) - 1;

  if (!Number.isInteger(index) || index < 0 || index >= playerTickets.length) {
    alert("Please enter a valid ticket number.");
    return;
  }

  if (!checkPattern(playerTickets[index], currentPattern)) {
    alert("Your ticket does not yet match the winning pattern.");
    return;
  }

  const claimRef = push(ref(db, `claims/${currentUser.uid}`));

  await set(claimRef, {
    playerName: $("playerName").value.trim() || "Player",
    ticketIndex: index,
    status: "Pending",
    time: Date.now()
  });

  claimPending = true;
  message("claimStatus", "Your BINGO claim has been sent to the admin.");
  updateBingoButton();
};
