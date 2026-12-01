
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  signInAnonymously,
  signInWithEmailAndPassword,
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

// YOUR ADMIN ACCOUNT
const ADMIN_UID = "BAQFVkveyjgSOAowwCfAicZTgY42";

let currentUser = null;
let playerTickets = [];
let calledNumbers = [];
let currentNumber = null;

// ELEMENTS
const $ = id => document.getElementById(id);

function showScreen(screen) {
  ["loginScreen", "playerScreen", "adminScreen"].forEach(id => {
    $(id).hidden = id !== screen;
  });
}

function message(id, text) {
  $(id).textContent = text;
}

// LOGIN BUTTONS
$("adminLoginButton").addEventListener("click", () => {
  $("adminLoginForm").hidden = false;
});

$("playerLoginButton").addEventListener("click", async () => {
  message("loginMessage", "Connecting...");
  try {
    await signInAnonymously(auth);
  } catch (error) {
    message("loginMessage", error.message);
  }
});

$("adminSignInButton").addEventListener("click", async () => {
  const email = $("adminEmail").value.trim();
  const password = $("adminPassword").value;

  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    message("loginMessage", "Login failed. Please check your email and password.");
  }
});

// AUTHENTICATION
onAuthStateChanged(auth, async user => {
  if (!user) {
    showScreen("loginScreen");
    return;
  }

  currentUser = user;

  if (user.uid === ADMIN_UID) {
    showScreen("adminScreen");
    startAdminScreen();
  } else {
    showScreen("playerScreen");
    await startPlayerScreen();
  }
});

// CREATE A SIMPLE 15-NUMBER TICKET
function makeTicket() {
  const numbers = [];

  while (numbers.length < 15) {
    const number = Math.floor(Math.random() * 90) + 1;
    if (!numbers.includes(number)) numbers.push(number);
  }

  return numbers.sort((a, b) => a - b);
}

// PLAYER SCREEN
async function startPlayerScreen() {
  const playerRef = ref(db, "players/" + currentUser.uid);
  const snapshot = await get(playerRef);

  if (snapshot.exists()) {
    const player = snapshot.val();
    playerTickets = player.tickets || [];
    $("playerName").value = player.name || "";
    $("ticketCount").value = String(playerTickets.length || 1);
    showPlayerTickets();
  }

  listenToGame();
}

$("joinGameButton").addEventListener("click", async () => {
  const name = $("playerName").value.trim();
  const count = Number($("ticketCount").value);

  if (!name) {
    message("playerMessage", "Please enter your name.");
    return;
  }

  if (count < 1 || count > 6) {
    message("playerMessage", "Choose between 1 and 6 tickets.");
    return;
  }

  try {
    const playerRef = ref(db, "players/" + currentUser.uid);
    const existing = await get(playerRef);

    if (existing.exists()) {
      playerTickets = existing.val().tickets || [];
      message("playerMessage", "You have already joined this game.");
      showPlayerTickets();
      return;
    }

    playerTickets = Array.from({ length: count }, makeTicket);

    await set(playerRef, {
      uid: currentUser.uid,
      name,
      tickets: playerTickets,
      joinedAt: Date.now()
    });

    message("playerMessage", "You have joined the game!");
    showPlayerTickets();
  } catch (error) {
    message("playerMessage", "Could not join. Please try again.");
    console.error(error);
  }
});

// DISPLAY PLAYER TICKETS
function showPlayerTickets() {
  const area = $("playerTickets");
  area.innerHTML = "";

  const selector = document.createElement("select");
  selector.id = "claimTicket";
  selector.setAttribute("aria-label", "Choose ticket for bingo claim");

  playerTickets.forEach((ticket, index) => {
    const option = document.createElement("option");
    option.value = index;
    option.textContent = "Ticket " + (index + 1);
    selector.appendChild(option);

    const card = document.createElement("div");
    card.className = "card";

    const heading = document.createElement("h3");
    heading.textContent = "Ticket " + (index + 1);

    const numbers = document.createElement("p");
    numbers.textContent = ticket.join("  •  ");

    card.append(heading, numbers);
    area.appendChild(card);
  });

  const label = document.createElement("p");
  label.textContent = "Choose the ticket you want to claim bingo on:";
  area.prepend(label);
  area.prepend(selector);
}

// SHARED LIVE GAME
function listenToGame() {
  onValue(ref(db, "game/current"), snapshot => {
    if (!snapshot.exists()) return;

    const game = snapshot.val();
    calledNumbers = game.calledNumbers || [];
    currentNumber = game.currentNumber || null;

    $("playerCurrentNumber").textContent = currentNumber || "Waiting...";
    createNumberBoard("playerNumberBoard");
  });
}

// PLAYER BINGO CLAIM
$("bingoButton").addEventListener("click", async () => {
  if (!playerTickets.length) {
    message("claimMessage", "Please join the game first.");
    return;
  }

  const ticketIndex = Number($("claimTicket").value);
  const ticket = playerTickets[ticketIndex];

  if (!ticket) {
    message("claimMessage", "Please choose a ticket.");
    return;
  }

  try {
    const claimsRef = ref(db, "claims/" + currentUser.uid);
    const existing = await get(claimsRef);

    if (existing.exists()) {
      const claims = Object.values(existing.val());
      const pending = claims.some(claim => claim.status === "Pending");

      if (pending) {
        message("claimMessage", "You already have a claim waiting for the admin.");
        return;
      }
    }

    const playerSnapshot = await get(ref(db, "players/" + currentUser.uid));
    const playerName = playerSnapshot.val()?.name || "Player";

    const newClaim = push(claimsRef);

    await set(newClaim, {
      uid: currentUser.uid,
      playerName,
      ticketNumber: ticketIndex + 1,
      ticketNumbers: ticket,
      calledNumbersAtClaim: calledNumbers,
      status: "Pending",
      submittedAt: Date.now()
    });

    message("claimMessage", "Your BINGO claim has been sent! Please wait for the admin to check it.");
  } catch (error) {
    message("claimMessage", "Could not send your claim. Please try again.");
    console.error(error);
  }
});

// ADMIN SCREEN
function startAdminScreen() {
  listenToGame();
  listenToPlayers();
  listenToClaims();
}

function createNumberBoard(elementId) {
  const board = $(elementId);
  board.innerHTML = "";

  for (let i = 1; i <= 90; i++) {
    const cell = document.createElement("div");
    cell.textContent = i;

    if (calledNumbers.includes(i)) {
      cell.classList.add("called");
    }

    board.appendChild(cell);
  }
}

// ADMIN CALLER
$("nextNumberButton").addEventListener("click", async () => {
  if (currentUser?.uid !== ADMIN_UID) return;

  const remaining = [];

  for (let i = 1; i <= 90; i++) {
    if (!calledNumbers.includes(i)) remaining.push(i);
  }

  if (!remaining.length) {
    alert("All 90 numbers have been called!");
    return;
  }

  const number = remaining[Math.floor(Math.random() * remaining.length)];
  calledNumbers.push(number);
  currentNumber = number;

  try {
    await set(ref(db, "game/current"), {
      currentNumber,
      calledNumbers,
      updatedAt: Date.now()
    });

    $("adminCurrentNumber").textContent = number;
    $("calledCount").textContent = calledNumbers.length;
    speakNumber(number);
  } catch (error) {
    alert("Could not save the number. Check your Firebase rules.");
    console.error(error);
  }
});

// VOICE CALLER
function speakNumber(number) {
  if (!("speechSynthesis" in window)) return;

  speechSynthesis.cancel();

  const speech = new SpeechSynthesisUtterance(
    "Number " + number
  );

  speech.lang = "en-US";
  speech.rate = 0.85;
  speech.pitch = 1.2;

  const voices = speechSynthesis.getVoices();
  speech.voice =
    voices.find(v => /zira|samantha|victoria|karen|susan|hazel|aria|jenny/i.test(v.name)) ||
    voices.find(v => v.lang.startsWith("en")) ||
    null;

  speechSynthesis.speak(speech);
}

$("testVoiceButton").addEventListener("click", () => {
  speakNumber(25);
});

// ADMIN PLAYER LIST
function listenToPlayers() {
  onValue(ref(db, "players"), snapshot => {
    const area = $("playersList");
    area.innerHTML = "";

    if (!snapshot.exists()) {
      area.textContent = "No players yet.";
      return;
    }

    Object.values(snapshot.val()).forEach(player => {
      const item = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = player.name || "Player";
      const count = document.createElement("p");
      count.textContent = (player.tickets || []).length + " ticket(s)";
      item.append(name, count);
      area.appendChild(item);
    });
  });
}

// ADMIN BINGO CLAIMS
function listenToClaims() {
  onValue(ref(db, "claims"), snapshot => {
    const area = $("claimsList");
    area.innerHTML = "";

    if (!snapshot.exists()) {
      area.textContent = "No claims yet.";
      return;
    }

    let pendingCount = 0;

    Object.values(snapshot.val()).forEach(playerClaims => {
      Object.entries(playerClaims).forEach(([claimId, claim]) => {
        if (claim.status === "Pending") pendingCount++;

        const item = document.createElement("div");

        const heading = document.createElement("h3");
        heading.textContent = claim.playerName + " — Ticket " + claim.ticketNumber;

        const status = document.createElement("p");
        status.textContent = "Status: " + claim.status;

        const ticket = document.createElement("p");
        ticket.textContent = "Ticket numbers: " + (claim.ticketNumbers || []).join(", ");

        const called = document.createElement("p");
        called.textContent = "Numbers called at claim: " + (claim.calledNumbersAtClaim || []).join(", ");

        item.append(heading, status, ticket, called);

        if (claim.status === "Pending") {
          const approve = document.createElement("button");
          approve.textContent = "APPROVE";
          approve.addEventListener("click", () => changeClaimStatus(claim.uid, claimId, "Approved"));

          const reject = document.createElement("button");
          reject.textContent = "REJECT";
          reject.addEventListener("click", () => changeClaimStatus(claim.uid, claimId, "Rejected"));

          item.append(approve, reject);
        }

        area.appendChild(item);
      });
    });

    if (pendingCount > 0) {
      document.title = "🚨 BINGO CLAIM! Enjoy Stevella Bingo";
    } else {
      document.title = "Enjoy Stevella Bingo";
    }
  });
}

async function changeClaimStatus(uid, claimId, status) {
  if (currentUser?.uid !== ADMIN_UID) return;

  try {
    await update(ref(db, "claims/" + uid + "/" + claimId), {
      status,
      checkedAt: Date.now()
    });
  } catch (error) {
    alert("Could not update this claim. Check your Firebase rules.");
    console.error(error);
  }
}

// INITIAL BOARD
createNumberBoard("playerNumberBoard");
createNumberBoard("adminNumberBoard");
