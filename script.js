
let numbers = [];
let ticketNumbers = [];

// Find an available female-sounding English voice
function getFemaleVoice() {
    const voices = window.speechSynthesis.getVoices();

    const femaleVoice = voices.find(voice =>
        /female|zira|samantha|victoria|karen|susan|hazel|aria|jenny|libby|sonia|natasha/i.test(voice.name)
    );

    if (femaleVoice) {
        return femaleVoice;
    }

    return voices.find(voice =>
        voice.lang.toLowerCase().startsWith("en")
    ) || null;
}

// Announce the bingo number
function speakNumber(number) {
    if (!("speechSynthesis" in window)) {
        alert("Voice calling is not supported by this browser.");
        return;
    }

    window.speechSynthesis.cancel();

    const voiceMessage = new SpeechSynthesisUtterance(
        "Number " + number
    );

    voiceMessage.lang = "en-US";
    voiceMessage.rate = 0.9;
    voiceMessage.pitch = 1.15;
    voiceMessage.volume = 1;

    const selectedVoice = getFemaleVoice();

    if (selectedVoice) {
        voiceMessage.voice = selectedVoice;
    }

    window.speechSynthesis.speak(voiceMessage);
}

function createBoard() {
    const board = document.getElementById("numberBoard");
    board.innerHTML = "";

    for (let i = 1; i <= 90; i++) {
        const cell = document.createElement("div");
        cell.className = "number";
        cell.id = "number-" + i;
        cell.textContent = i;
        board.appendChild(cell);
    }
}

function newTicket() {
    const ticket = document.getElementById("ticket");
    ticket.innerHTML = "";
    ticketNumbers = [];

    let rows;
    let attempts = 0;

    // Create 3 rows with 5 numbers in each row.
    // Every column must contain at least one number.
    do {
        rows = [[], [], []];
        let columnCounts = Array(9).fill(0);

        for (let r = 0; r < 3; r++) {
            let columns = [];

            while (columns.length < 5) {
                let c = Math.floor(Math.random() * 9);

                if (!columns.includes(c) && columnCounts[c] < 3) {
                    columns.push(c);
                    columnCounts[c]++;
                }
            }

            rows[r] = columns;
        }

        attempts++;
    } while (
        columnCountsMissing(rows) &&
        attempts < 10000
    );

    let grid = Array.from(
        { length: 3 },
        () => Array(9).fill("")
    );

    for (let c = 0; c < 9; c++) {
        let selectedRows = [];

        for (let r = 0; r < 3; r++) {
            if (rows[r].includes(c)) {
                selectedRows.push(r);
            }
        }

        let min = c === 0 ? 1 : c * 10;
        let max = c === 8 ? 90 : c * 10 + 9;

        let available = [];

        for (let n = min; n <= max; n++) {
            available.push(n);
        }

        available.sort(() => Math.random() - 0.5);

        let chosen = available.slice(0, selectedRows.length);
        chosen.sort((a, b) => a - b);

        selectedRows.forEach((r, index) => {
            grid[r][c] = chosen[index];
            ticketNumbers.push(chosen[index]);
        });
    }

    // Display all 27 ticket spaces.
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 9; c++) {
            const cell = document.createElement("div");
            cell.className = "ticket-cell";

            if (grid[r][c] !== "") {
                cell.textContent = grid[r][c];

                cell.onclick = function () {
                    cell.classList.toggle("marked");
                };
            }

            ticket.appendChild(cell);
        }
    }
}

function columnCountsMissing(rows) {
    let counts = Array(9).fill(0);

    rows.forEach(row => {
        row.forEach(c => counts[c]++);
    });

    return counts.some(count => count === 0);
}

function callNumber() {
    if (numbers.length >= 90) {
        alert("All 90 numbers have been called!");
        return;
    }

    let number;

    do {
        number = Math.floor(Math.random() * 90) + 1;
    } while (numbers.includes(number));

    numbers.push(number);

    document.getElementById("currentNumber").textContent = number;
    document.getElementById("calledCount").textContent = numbers.length;

    document.getElementById("number-" + number)
        .classList.add("called");

    document.getElementById("calledNumbers").textContent =
        numbers.join(", ");

    // Female-sounding voice announces the number
    speakNumber(number);
}

createBoard();
newTicket();

// Load available voices
if ("speechSynthesis" in window) {
    window.speechSynthesis.getVoices();

    window.speechSynthesis.onvoiceschanged = function () {
        window.speechSynthesis.getVoices();
    };
}
