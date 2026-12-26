# Dad Trivia

A quiz-board game about Dad, played in one room. Each device picks a role when it opens the page:

- **TV Screen** – the board (dollar values, optional categories), the question zooming up full screen, who buzzed and in what
  order, everyone's scores, and all the sounds. Shows the game code and a QR code to join.
- **Host** (made for an iPad, works on a phone) – taps the question a player picks, then taps the player who got it right
  (adds the value) or **Nobody got it**. No answers on the host: she knows them. **↶ Undo** takes back the last change;
  tapping a name under the board fixes a score or removes a player.
- **Player** (phone, up to 6) – their score and one big buzzer, which beeps on every press like a real one (the only sound a phone makes). Buzzing counts the moment the finger touches the screen;
  phones keep their clocks in step with the room and the room waits 120 ms for an earlier press still on its way.
  Buzzers stay open after the first buzz, so the TV lists everyone in order.
- **Daily Double** – one random tile. No buzzing: the host taps who picked it, sets the bet ($5 up to their score, or up to
  the board's top value if that's more), and taps Right (+bet) or Wrong (−bet).
- **Final round** – the host starts it (a big button once the board is played out, or any time from ☰ Menu) and gives the
  question. Everyone bets in secret on their phone ($0 up to their score, or the board's top value if that's more), then
  has 60 seconds to handwrite an answer (`www/js/ink.js`). The host shows the answers on the TV one at a time, lowest score
  first, taps Right or Wrong, and the TV ends on the winner. The page hides it if the room server is too old to run it.

A small **‹** in the top-left corner of every role switches the device between TV, Host and Player in the same game:
hold it for about a second (a quick tap only shows "Hold to switch role"), then pick.

Devices remember their role, room and name, so a refresh, a sleeping phone or a Wi-Fi blip drops them straight back in
their seat with scores kept (a heartbeat replaces a connection that died quietly).

## Questions file

Only the host loads questions: on first joining, and any time after from ☰ Menu (new questions reset the scores). The TV
just shows the join code and waits for the host, then shows the board.

A text file (.txt) or a Word document (.docx, read in the browser by `www/js/readfile.js`), one question per line, no answers (the host knows them). Lines starting with `//` (and old `# Category`
lines) are ignored; a line written `Question | Answer` still loads, but the answer is dropped and never shown. The questions are shuffled onto a board sized to however
many there are (up to 200). Each column gets a random funny header about dads (`DAD_HEADERS` in `www/js/board.js`; it
doesn't have to match the questions), and values rise down each column: $100, $200, $300… See `www/sample.txt`.

A line starting `Final:` stays off the board and is filled in as the final round's question (the host can change it).

## Running it

- `worker/` is a Cloudflare Worker (`dadtrivia`): one Durable Object per room code, and it also serves `www/`.
  Test build: https://dadtrivia.gamenight-video-worker.workers.dev/ (deploy: `wrangler deploy` in `worker/`).
- The City Apps site copies `www/` to https://games.thezachjensen.com/dadtrivia/ once `main` is published; that page
  talks to the Worker above.
- Local: launch config `dadtrivia` (wrangler dev on port 8170). `?p=2` gives a tab its own identity, so one computer can
  be the TV, the host and several players.
- `TEST_BUILD` in `www/js/app.js` gives the host a "Use the dummy questions" button (the 38 in `www/sample.txt`); set it to `false` for game night.
