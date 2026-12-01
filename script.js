
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth, signInAnonymously, signInWithEmailAndPassword,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getDatabase, ref, set, get, push, update, onValue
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
let currentNumber = null;
let playerTickets = [];
let currentRequest = null;

const $ = id => document.getElementById(id);
const isAdmin = () => currentUser?.uid === ADMIN_UID;

function showScreen(screen) {
  ["loginScreen", "playerScreen", "adminScreen"].forEach(id => {
    $(id).hidden = id !== screen;
  });
}

function say(id, text) {
  $(id).textContent = text;
}

function makeButton(text, action) {
  const button = document.createElement("button");
  button.textContent = text;
  button.addEventListener("click", action);
  return button;
}

// LOGIN
$("adminLoginButton").addEventListener("click", () => {
  $("adminLoginForm").hidden = false;
});

$("playerLoginButton").addEventListener("click", async () => {
  say("loginMessage", "Connecting...");
  try {
    await signInAnonymously(auth);
  } catch (error) {
    say("loginMessage", "Could not enter. Please try again.");
    console.error(error);
  }
});

$("adminSignInButton").addEventListener("click", async () => {
  try {
    await signInWithEmailAndPassword(
      auth,
      $("adminEmail").value.trim(),
      $("adminPassword").value
    );
  } catch (error) {
    say("loginMessage", "Login failed. Check your email and password.");
  }
});

onAuthStateChanged(auth, user => {
  currentUser = user;

  if (!user) {
    showScreen("loginScreen");
    return;
  }

  if (isAdmin()) {
    showScreen("adminScreen");
    startAdmin();
  } else {
    showScreen("playerScreen");
    startPlayer();
  }
});

// PLAYER ENTRY AND PAYMENT REQUEST
function startPlayer() {
  listenToGame();
  listenToPublicResults();

  const requestRef = ref(db, "paymentRequests/" + currentUser.uid);

  onValue(requestRef, snapshot => {
    currentRequest = snapshot.exists() ? snapshot.val() : null;
    updatePlayerPaymentScreen();
  });

  const playerRef = ref(db, "players/" + currentUser.uid);

  onValue(playerRef, snapshot => {
    if (!snapshot.exists()) {
      $("playerGameSection").hidden = true;
      return;
    }

    const player = snapshot.val();
    playerTickets = player.tickets || [];
    $("playerGameSection").hidden = false;
    displayPlayerTickets();
  });
}

$("requestTicketsButton").addEventListener("click", async () => {
  const name = $("playerName").value.trim();
  const count = Number($("ticketCount").value);

  if (!name) {
    say("playerMessage", "Please enter your name.");
    return;
  }

  if (count < 1 || count > 6) {
    say("playerMessage", "Choose between 1 and 6 tickets.");
    return;
  }

  try {
    const existing = await get(
      ref(db, "paymentRequests/" + currentUser.uid)
    );

    if (existing.exists()) {
      say("playerMessage", "You already have a payment request.");
      return;
    }

    await set(ref(db, "paymentRequests/" + currentUser.uid), {
      uid: currentUser.uid,
      name,
      ticketCount: count,
      status: "Unpaid",
      receiptSent: false,
      requestedAt: Date.now()
    });

    say("playerMessage", "Your request has been sent. Please follow the payment instructions.");
  } catch (error) {
    say("playerMessage", "Could not send request. Please try again.");
    console.error(error);
  }
});

function updatePlayerPaymentScreen() {
  const section = $("paymentSection");
  const gameSection = $("playerGameSection");

  if (!currentRequest) {
    section.hidden = true;
    gameSection.hidden = true;
    return;
  }

  section.hidden = false;

  get(ref(db, "settings")).then(snapshot => {
    const settings = snapshot.val() || {};
    $("gameDetails").textContent =
      "Prize: " + (settings.prize || "Not announced") +
      " | Price per ticket: SBD $" + (settings.price || "Not set") +
      " | Requested tickets: " + currentRequest.ticketCount;

    $("paymentInstructions").textContent =
      settings.paymentInfo || "Please contact the admin for payment instructions.";
  });

  if (currentRequest.status === "Paid") {
    say("paymentStatus", "Payment confirmed! Your tickets are ready.");
    $("sentReceiptButton").hidden = true;
    return;
  }

  if (currentRequest.receiptSent) {
    say("paymentStatus", "Receipt marked as sent. Waiting for admin confirmation.");
    $("sentReceiptButton").hidden = true;
  } else {
    say("paymentStatus", "Payment status: UNPAID");
    $("sentReceiptButton").hidden = false;
  }
}

$("sentReceiptButton").addEventListener("click", async () => {
  try {
    await update(
      ref(db, "paymentRequests/" + currentUser.uid),
      { receiptSent: true, receiptSentAt: Date.now() }
    );
    say("paymentStatus", "Receipt marked as sent. Please wait for admin confirmation.");
  } catch (error) {
    say("paymentStatus", "Could not update receipt status.");
    console.error(error);
  }
});

// TICKET GENERATION
function makeTicket() {
  const numbers = [];

  while (numbers.length < 15) {
    const number = Math.floor(Math.random() * 90) + 1;
    if (!numbers.includes(number)) numbers.push(number);
  }

  return numbers.sort((a, b) => a - b);
}

function displayPlayerTickets() {
  const area = $("playerTickets");
  const selector = $("claimTicket");

  area.innerHTML = "";
  selector.innerHTML = "";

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
    numbers.textContent = ticket.join(" • ");

    card.append(heading, numbers);
    area.appendChild(card);
  });
}

// SHARED GAME NUMBERS
function listenToGame() {
  onValue(ref(db, "game/current"), snapshot => {
    const game = snapshot.val() || {};

    calledNumbers = game.calledNumbers || [];
    currentNumber = game.currentNumber || null;

    $("playerCurrentNumber").textContent = currentNumber || "Waiting...";
    $("adminCurrentNumber").textContent = currentNumber || "Ready?";
    $("calledCount").textContent = calledNumbers.length;

    createNumberBoard("playerNumberBoard");
    createNumberBoard("adminNumberBoard");
  });
}

function createNumberBoard(id) {
  const board = $(id);
  board.innerHTML = "";

  for (let number = 1; number <= 90; number++) {
    const cell = document.createElement("div");
    cell.textContent = number;

    if (calledNumbers.includes(number)) {
      cell.classList.add("called");
    }

    board.appendChild(cell);
  }
}

// PLAYER BINGO CLAIM
$("bingoButton").addEventListener("click", async () => {
  if (!playerTickets.length) {
    say("claimMessage", "You do not have an approved ticket.");
    return;
  }

  const index = Number($("claimTicket").value);
  const ticket = playerTickets[index];

  if (!ticket) return;

  try {
    const claimsRef = ref(db, "claims/" + currentUser.uid);
    const existing = await get(claimsRef);

    if (existing.exists()) {
      const pending = Object.values(existing.val())
        .some(claim => claim.status === "Pending");

      if (pending) {
        say("claimMessage", "You already have a claim waiting for the admin.");
        return;
      }
    }

    const claim = push(claimsRef);

    await set(claim, {
      uid: currentUser.uid,
      playerName: $("playerName").value.trim(),
      ticketNumber: index + 1,
      ticketNumbers: ticket,
      calledNumbersAtClaim: calledNumbers,
      status: "Pending",
      submittedAt: Date.now()
    });

    say("claimMessage", "Your claim has been sent! Please wait for the admin to check it.");
  } catch (error) {
    say("claimMessage", "Could not send your claim. Please try again.");
    console.error(error);
  }
});

// PUBLIC ANNOUNCEMENTS
function listenToPublicResults() {
  onValue(ref(db, "announcements"), snapshot => {
    const area = $("playerPublicResults");
    area.innerHTML = "";

    if (!snapshot.exists()) {
      area.textContent = "No announcements yet.";
      return;
    }

    Object.values(snapshot.val()).reverse().forEach(item => {
      const line = document.createElement("div");
      line.textContent = item.message;
      area.appendChild(line);
    });
  });
}

async function publishAnnouncement(message) {
  await set(push(ref(db, "announcements")), {
    message,
    createdAt: Date.now()
  });
}

// ADMIN SCREEN
function startAdmin() {
  listenToGame();
  listenToPayments();
  listenToPlayers();
  listenToClaims();

  onValue(ref(db, "announcements"), snapshot => {
    const area = $("adminPublicResults");
    area.innerHTML = "";

    if (!snapshot.exists()) {
      area.textContent = "No announcements yet.";
      return;
    }

    Object.values(snapshot.val()).reverse().forEach(item => {
      const line = document.createElement("div");
      line.textContent = item.message;
      area.appendChild(line);
    });
  });

  get(ref(db, "settings")).then(snapshot => {
    const settings = snapshot.val() || {};
    $("prizeDescription").value = settings.prize || "";
    $("ticketPrice").value = settings.price || "";
    $("maximumPlayers").value = settings.maximumPlayers || "";
    $("paymentInfo").value = settings.paymentInfo || "";
  });
}

// SAVE GAME SETTINGS
$("saveGameSettingsButton").addEventListener("click", async () => {
  if (!isAdmin()) return;

  const prize = $("prizeDescription").value.trim();
  const price = Number($("ticketPrice").value);
  const maximumPlayers = Number($("maximumPlayers").value);
  const paymentInfo = $("paymentInfo").value.trim();

  if (!prize || price <= 0 || maximumPlayers <= 0) {
    say("settingsMessage", "Please enter a prize, ticket price and maximum players.");
    return;
  }

  try {
    await set(ref(db, "settings"), {
      prize,
      price,
      maximumPlayers,
      paymentInfo
    });

    say("settingsMessage", "Game settings saved!");
  } catch (error) {
    say("settingsMessage", "Could not save settings. Check Firebase rules.");
    console.error(error);
  }
});

// ADMIN CONFIRMS PAYMENT AND GENERATES TICKETS
function listenToPayments() {
  onValue(ref(db, "paymentRequests"), snapshot => {
    const area = $("paymentRequestsList");
    area.innerHTML = "";

    if (!snapshot.exists()) {
      area.textContent = "No payment requests yet.";
      return;
    }

    Object.entries(snapshot.val()).forEach(([uid, request]) => {
      const item = document.createElement("div");
      const title = document.createElement("h3");
      title.textContent = request.name;

      const details = document.createElement("p");
      details.textContent =
        request.ticketCount + " ticket(s) | " +
        "Receipt sent: " + (request.receiptSent ? "Yes" : "No") +
        " | Status: " + request.status;

      item.append(title, details);

      if (request.status !== "Paid") {
        item.appendChild(makeButton("CONFIRM PAYMENT", () => confirmPayment(uid, request)));
      }

      area.appendChild(item);
    });
  });
}

async function confirmPayment(uid, request) {
  if (!isAdmin()) return;

  try {
    const existing = await get(ref(db, "players/" + uid));

    if (existing.exists()) {
      alert("This player's tickets have already been generated.");
      return;
    }

    const tickets = Array.from(
      { length: request.ticketCount },
      () => makeTicket()
    );

    await set(ref(db, "players/" + uid), {
      name: request.name,
      tickets,
      paid: true,
      approvedAt: Date.now()
    });

    await update(ref(db, "paymentRequests/" + uid), {
      status: "Paid",
      confirmedAt: Date.now()
    });

    alert("Payment confirmed. Tickets generated!");
  } catch (error) {
    alert("Could not confirm payment. Check Firebase rules.");
    console.error(error);
  }
}

// ADMIN PLAYER LIST
function listenToPlayers() {
  onValue(ref(db, "players"), snapshot => {
    const area = $("playersList");
    area.innerHTML = "";

    if (!snapshot.exists()) {
      area.textContent = "No approved players yet.";
      return;
    }

    Object.values(snapshot.val()).forEach(player => {
      const item = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = player.name;

      const detail = document.createElement("p");
      detail.textContent = (player.tickets || []).length + " approved ticket(s)";

      item.append(title, detail);
      area.appendChild(item);
    });
  });
}

// ADMIN CLAIMS
function listenToClaims() {
  onValue(ref(db, "claims"), snapshot => {
    const area = $("claimsList");
    area.innerHTML = "";

    if (!snapshot.exists()) {
      area.textContent = "No BINGO claims yet.";
      return;
    }

    Object.entries(snapshot.val()).forEach(([uid, playerClaims]) => {
      Object.entries(playerClaims).forEach(([claimId, claim]) => {
        const item = document.createElement("div");

        const title = document.createElement("h3");
        title.textContent = claim.playerName + " — Ticket " + claim.ticketNumber;

        const status = document.createElement("p");
        status.textContent = "Status: " + claim.status;

        const ticket = document.createElement("p");
        ticket.textContent = "Ticket numbers: " + claim.ticketNumbers.join(", ");

        const called = document.createElement("p");
        called.textContent = "Numbers called when claimed: " +
          claim.calledNumbersAtClaim.join(", ");

        item.append(title, status, ticket, called);

        if (claim.status === "Pending") {
          item.appendChild(makeButton("APPROVE", () =>
            changeClaimStatus(uid, claimId, claim, "Approved")
          ));

          item.appendChild(makeButton("REJECT", () =>
            changeClaimStatus(uid, claimId, claim, "Rejected")
          ));
        }

        area.appendChild(item);
      });
    });
  });
}

async function changeClaimStatus(uid, claimId, claim, status) {
  if (!isAdmin()) return;

  try {
    await update(ref(db, "claims/" + uid + "/" + claimId), {
      status,
      checkedAt: Date.now()
    });

    if (status === "Approved") {
      await publishAnnouncement(
        "🎉 BINGO WINNER CONFIRMED! Congratulations to " +
        claim.playerName + "!"
      );
    } else {
      await publishAnnouncement(
        "A BINGO claim was checked and rejected. The game continues!"
      );
    }
  } catch (error) {
    alert("Could not update the claim. Check Firebase rules.");
    console.error(error);
  }
}

// ADMIN CALLER
$("nextNumberButton").addEventListener("click", async () => {
  if (!isAdmin()) return;

  const remaining = [];

  for (let number = 1; number <= 90; number++) {
    if (!calledNumbers.includes(number)) remaining.push(number);
  }

  if (!remaining.length) {
    alert("All 90 numbers have been called!");
    return;
  }

  const number = remaining[Math.floor(Math.random() * remaining.length)];
  const updatedNumbers = [...calledNumbers, number];

  try {
    await set(ref(db, "game/current"), {
      currentNumber: number,
      calledNumbers: updatedNumbers,
      updatedAt: Date.now()
    });

    speakNumber(number);
  } catch (error) {
    alert("Could not save the number. Check Firebase rules.");
    console.error(error);
  }
});

// VOICE CALLER
function speakNumber(number) {
  if (!("speechSynthesis" in window)) return;

  speechSynthesis.cancel();

  const speech = new SpeechSynthesisUtterance("Number " + number);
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

$("testVoiceButton").addEventListener("click", () => speakNumber(25));
