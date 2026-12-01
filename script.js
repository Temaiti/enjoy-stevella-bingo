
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
// FIREBASE CONNECTION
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

// ======================================
// APP VARIABLES
// ======================================

let currentUser = null;
let calledNumbers = [];
let playerTickets = [];
let currentPattern = "";
let patternStarted = false;
let claimPending = false;
let latestClaimStatus = "";
let listeners = [];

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

function listen(path, callback) {
  const unsubscribe = onValue(ref(db, path), callback, error => {
    console.error("Firebase listener error:", error);
  });

  listeners.push(unsubscribe);
}

function stopListeners() {
  listeners.forEach(unsubscribe => unsubscribe());
  listeners = [];
}

// ======================================
// VOICE CALLER
// ======================================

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

  if (preferred) {
    voice.voice = preferred;
  }

  speechSynthesis.speak(voice);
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

// ======================================
// AUTHENTICATION
// ======================================

onAuthStateChanged(auth, user => {
  stopListeners();

  currentUser = user;
  playerTickets = [];
  claimPending = false;
  latestClaimStatus = "";
  calledNumbers = [];
  currentPattern = "";
  patternStarted = false;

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

  // Each row receives exactly five columns.
  // Every column must have at least one number.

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

  const ticket = Array.from({ length: 3 }, () =>
    Array(9).fill(null)
  );

  // Correct 90-ball number ranges:
  // Column 1: 1-9
  // Columns 2-8: 10-79
  // Column 9: 80-90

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
  const tickets = [];

  for (let i = 0; i < count; i++) {
    tickets.push(generateTicket());
  }

  return tickets;
}

// ======================================
// NUMBER BOARD
// ======================================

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

// ======================================
// PLAYER TICKETS
// ======================================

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

// ======================================
// WINNING PATTERN CHECKER
// ======================================

function filledRow(ticket, row) {
  return ticket[row].filter(number => number !== null);
}

function checkPattern(ticket, pattern, numbers = calledNumbers) {
  const isCalled = number => numbers.includes(number);

  const allNumbers = ticket.flat().filter(n => n !== null);

  const lines = [0, 1, 2].map(row =>
    filledRow(ticket, row).every(isCalled)
  );

  // Four corner positions:
  // First and last filled numbers in top and bottom rows.

  const top = filledRow(ticket, 0);
  const bottom = filledRow(ticket, 2);

  const fourCorners = [
    top[0],
    top[top.length - 1],
    bottom[0],
    bottom[bottom.length - 1]
  ];

  // Six side positions:
  // First and last filled numbers in all three rows.

  const sixCorners = [];

  for (let row = 0; row < 3; row++) {
    const numbersInRow = filledRow(ticket, row);

    sixCorners.push(
      numbersInRow[0],
      numbersInRow[numbersInRow.length - 1]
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
      return allNumbers.every(isCalled);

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
    patternStarted = game.patternStarted === true;

    $("currentNumber").textContent =
      game.currentNumber || "--";

    $("playerCurrentNumber").textContent =
      game.currentNumber || "--";

    message(
      "adminPatternStatus",
      patternStarted
        ? `Active pattern: ${patterns[currentPattern]}`
        : "No pattern started."
    );

    message(
      "playerPattern",
      patternStarted
        ? `Winning pattern: ${patterns[currentPattern]}`
        : "Waiting for the admin to start a pattern."
    );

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
    const settings = snapshot.val();

    if (!settings) return;

    $("gameDetails").textContent =
      `Prize: ${settings.prize || "To be announced"} | ` +
      `Ticket price: $${settings.ticketPrice || 0} SBD | ` +
      `${settings.paymentInstructions || ""}`;
  });
}

$("saveSettingsBtn").onclick = async () => {
  if (currentUser?.uid !== ADMIN_UID) return;

  try {
    await set(ref(db, "settings/current"), {
      prize: $("prizeDescription").value.trim(),
      ticketPrice: Number($("ticketPrice").value),
      maxPlayers: Number($("maxPlayers").value),
      paymentInstructions: $("paymentInstructions").value.trim()
    });

    alert("Game settings saved.");
  } catch (error) {
    alert("Could not save settings: " + error.message);
  }
};

// ======================================
// ADMIN START
// ======================================

function startAdmin() {
  listenToGame();
  listenToSettings();

  listen("paymentRequests", snapshot => {
    displayPaymentRequests(snapshot.val() || {});
  });

  listen("players", snapshot => {
    displayPlayers(snapshot.val() || {});
  });

  listen("claims", snapshot => {
    displayClaims(snapshot.val() || {});
  });

  listen("announcements", snapshot => {
    displayAnnouncements(
      snapshot.val() || {},
      "adminAnnouncements"
    );
  });
}

// ======================================
// START WINNING PATTERN
// ======================================

$("startPatternBtn").onclick = async () => {
  if (currentUser?.uid !== ADMIN_UID) return;

  const pattern = $("patternSelect").value;

  if (!patterns[pattern]) {
    alert("Please select a winning pattern.");
    return;
  }

  try {
    await set(ref(db, "game/current"), {
      pattern,
      patternStarted: true,
      calledNumbers: [],
      currentNumber: null,
      startedAt: Date.now()
    });

    speak(
      `${patterns[pattern]}! ` +
      "Get your tickets ready! " +
      "The game is about to begin!"
    );
  } catch (error) {
    alert("Could not start pattern: " + error.message);
  }
};

// ======================================
// CALL NEXT NUMBER
// ======================================

$("nextNumberBtn").onclick = async () => {
  if (currentUser?.uid !== ADMIN_UID) return;

  try {
    const snapshot = await get(ref(db, "game/current"));
    const game = snapshot.val() || {};

    if (!game.patternStarted) {
      alert("Please start a winning pattern first.");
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
      alert("All 90 numbers have been called!");
      return;
    }

    const number =
      available[Math.floor(Math.random() * available.length)];

    const updated = [...alreadyCalled, number];

    await update(ref(db, "game/current"), {
      calledNumbers: updated,
      currentNumber: number
    });

    speak(`Number ${number}`);

  } catch (error) {
    alert("Could not call number: " + error.message);
  }
};

$("testVoiceBtn").onclick = () => {
  if (currentUser?.uid !== ADMIN_UID) return;

  speak(
    "Welcome to Enjoy Stevella Bingo. Good luck everyone!"
  );
};

// ======================================
// PAYMENT REQUESTS - ADMIN
// ======================================

function displayPaymentRequests(data) {
  const container = $("paymentRequests");
  container.innerHTML = "";

  Object.entries(data).forEach(([uid, request]) => {
    const item = document.createElement("div");

    const title = document.createElement("p");

    title.textContent =
      `${request.name} — ${request.ticketCount} ticket(s) — ` +
      `${request.status || "Unpaid"}`;

    item.appendChild(title);

    const receipt = document.createElement("p");

    receipt.textContent = request.receiptSent
      ? "Player says receipt has been sent. Check Messenger."
      : "Waiting for receipt confirmation.";

    item.appendChild(receipt);

    if (request.status !== "Paid") {
      const button = document.createElement("button");

      button.textContent = "CONFIRM PAYMENT";

      button.onclick = async () => {
        if (currentUser?.uid !== ADMIN_UID) return;

        const confirmed = confirm(
          `Have you checked the payment for ${request.name}?`
        );

        if (!confirmed) return;

        try {
          const existing = await get(ref(db, `players/${uid}`));

          if (existing.exists()) {
            alert("This player already has tickets.");
            return;
          }

          const count = Number(request.ticketCount);

          if (!Number.isInteger(count) || count < 1 || count > 6) {
            alert("Invalid ticket request.");
            return;
          }

          const tickets = generateTickets(count);

          // Save tickets and payment status.
          await set(ref(db, `players/${uid}`), {
            name: request.name,
            tickets,
            paid: true,
            createdAt: Date.now()
          });

          await update(ref(db, `paymentRequests/${uid}`), {
            status: "Paid"
          });

          alert(
            `${request.name}'s payment is confirmed. ` +
            `${count} random ticket(s) have been generated.`
          );

        } catch (error) {
          alert("Payment confirmation failed: " + error.message);
        }
      };

      item.appendChild(button);
    }

    container.appendChild(item);
  });
}

// ======================================
// PLAYER LIST - ADMIN
// ======================================

function displayPlayers(data) {
  const container = $("playersList");
  container.innerHTML = "";

  Object.values(data).forEach(player => {
    const item = document.createElement("div");

    item.textContent =
      `${player.name} — ${player.tickets?.length || 0} ticket(s) — ` +
      `${player.paid ? "Paid" : "Unpaid"}`;

    container.appendChild(item);
  });
}

// ======================================
// CLAIMS - ADMIN
// ======================================

function displayClaims(data) {
  const container = $("claimsList");
  container.innerHTML = "";

  Object.entries(data).forEach(([uid, userClaims]) => {
    Object.entries(userClaims || {}).forEach(([claimId, claim]) => {
      const item = document.createElement("div");

      const description = document.createElement("p");

      description.textContent =
        `${claim.playerName || "Player"} — ` +
        `Ticket ${Number(claim.ticketIndex) + 1} — ` +
        `${claim.status}`;

      item.appendChild(description);

      if (claim.status === "Pending") {
        const approve = document.createElement("button");
        approve.textContent = "APPROVE";

        approve.onclick = async () => {
          if (currentUser?.uid !== ADMIN_UID) return;

          try {
            const playerSnapshot = await get(
              ref(db, `players/${uid}`)
            );

            const player = playerSnapshot.val();

            const gameSnapshot = await get(
              ref(db, "game/current")
            );

            const game = gameSnapshot.val();

            const ticket =
              player?.tickets?.[claim.ticketIndex];

            if (!ticket || !player?.paid) {
              alert("Player ticket or payment could not be verified.");
              return;
            }

            if (!game?.patternStarted) {
              alert("There is no active winning pattern.");
              return;
            }

            const valid = checkPattern(
              ticket,
              game.pattern,
              game.calledNumbers || []
            );

            if (!valid) {
              alert(
                "This ticket does not meet the winning pattern yet."
              );
              return;
            }

            await update(ref(db, `claims/${uid}/${claimId}`), {
              status: "Approved",
              checkedAt: Date.now()
            });

            await update(ref(db, "game/current"), {
              patternStarted: false
            });

            await publishAnnouncement(
              `BINGO WINNER CONFIRMED! Congratulations to ${player.name}!`
            );

          } catch (error) {
            alert("Could not approve claim: " + error.message);
          }
        };

        const reject = document.createElement("button");
        reject.textContent = "REJECT";

        reject.onclick = async () => {
          if (currentUser?.uid !== ADMIN_UID) return;

          try {
            await update(ref(db, `claims/${uid}/${claimId}`), {
              status: "Rejected",
              checkedAt: Date.now()
            });

            await publishAnnouncement(
              "A BINGO claim was checked and rejected. The game continues!"
            );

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

async function publishAnnouncement(text) {
  if (currentUser?.uid !== ADMIN_UID) return;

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

// ======================================
// PLAYER AREA
// ======================================

function startPlayer() {
  listenToGame();
  listenToSettings();

  listen(`players/${currentUser.uid}`, snapshot => {
    const player = snapshot.val();

    playerTickets = player?.tickets || [];

    if (player?.name) {
      $("playerName").value = player.name;
    }

    if (player?.paid) {
      message(
        "paymentStatus",
        "Payment confirmed! Your tickets are ready."
      );

      show("receiptSentBtn", false);
    }

    displayTickets();
    updateBingoButton();
  });

  listen(`paymentRequests/${currentUser.uid}`, snapshot => {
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
      "playerAnnouncements"
    );
  });

  listen(`claims/${currentUser.uid}`, snapshot => {
    const claims = snapshot.val() || {};

    const latest = Object.values(claims)
      .sort((a, b) => (b.time || 0) - (a.time || 0))[0];

    if (!latest) {
      claimPending = false;
      latestClaimStatus = "";
      updateBingoButton();
      return;
    }

    latestClaimStatus = latest.status;
    claimPending = latest.status === "Pending";

    message(
      "claimStatus",
      `Your BINGO claim: ${latest.status}`
    );

    updateBingoButton();
  });
}

// ======================================
// PLAYER REQUESTS TICKETS
// ======================================

$("requestTicketsBtn").onclick = async () => {
  if (!currentUser || currentUser.uid === ADMIN_UID) return;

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
    const existing = await get(
      ref(db, `paymentRequests/${currentUser.uid}`)
    );

    if (existing.exists()) {
      alert(
        "You already have a ticket request. " +
        "Please contact the admin if you need help."
      );
      return;
    }

    await set(
      ref(db, `paymentRequests/${currentUser.uid}`),
      {
        name,
        ticketCount: count,
        status: "Unpaid",
        receiptSent: false,
        createdAt: Date.now()
      }
    );

    message(
      "paymentStatus",
      "Request received. Please follow the payment instructions."
    );

  } catch (error) {
    alert("Could not send request: " + error.message);
  }
};

// ======================================
// PLAYER RECEIPT BUTTON
// ======================================

$("receiptSentBtn").onclick = async () => {
  if (!currentUser || currentUser.uid === ADMIN_UID) return;

  try {
    await update(
      ref(db, `paymentRequests/${currentUser.uid}`),
      { receiptSent: true }
    );

    message(
      "paymentStatus",
      "Thank you! Please wait while the admin checks your payment."
    );

    show("receiptSentBtn", false);

  } catch (error) {
    alert("Could not update receipt status: " + error.message);
  }
};

// ======================================
// PLAYER BINGO BUTTON
// ======================================

function updateBingoButton() {
  const hasTickets = playerTickets.length > 0;

  $("bingoBtn").disabled =
    !hasTickets ||
    !patternStarted ||
    claimPending ||
    latestClaimStatus === "Approved";
}

$("bingoBtn").onclick = async () => {
  if (
    !currentUser ||
    currentUser.uid === ADMIN_UID ||
    !playerTickets.length ||
    !patternStarted ||
    claimPending
  ) {
    return;
  }

  const choice = prompt(
    `Enter your ticket number (1 to ${playerTickets.length})`
  );

  if (choice === null) return;

  const index = Number(choice) - 1;

  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= playerTickets.length
  ) {
    alert("Please enter a valid ticket number.");
    return;
  }

  if (
    !checkPattern(
      playerTickets[index],
      currentPattern,
      calledNumbers
    )
  ) {
    alert(
      "Your ticket does not yet match the winning pattern."
    );
    return;
  }

  try {
    const claimRef = push(
      ref(db, `claims/${currentUser.uid}`)
    );

    await set(claimRef, {
      playerName: $("playerName").value.trim() || "Player",
      ticketIndex: index,
      status: "Pending",
      time: Date.now()
    });

    claimPending = true;

    message(
      "claimStatus",
      "Your BINGO claim has been sent to the admin."
    );

    updateBingoButton();

  } catch (error) {
    alert("Could not submit BINGO claim: " + error.message);
  }
};
