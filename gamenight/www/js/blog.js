// Gabe's blog: a long read on how Game Night was built, from Settings when signed in as Gabe.
// It is plain HTML written here (nothing is fetched), shown in a full-screen reader.

const $ = s => document.querySelector(s);

const DIAGRAM = `
<svg class="bdiag" viewBox="0 0 760 530" role="img" aria-labelledby="bdT bdD">
  <title id="bdT">How a Game Night table is wired</title>
  <desc id="bdD">GitHub Pages serves the files. Every browser registers with the PeerJS broker, which introduces them.
  The host's browser runs the referee and every other browser keeps a data connection to it. Each browser sends its
  camera once to Cloudflare's video server, which copies it to everyone else; a small Cloudflare Worker holds the
  key for it and hands out relay logins for phones. The host also posts a short notice about the lobby on a public MQTT broker so the start screen can list it.</desc>
  <defs><marker id="bdA" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" class="bdarrow"/></marker></defs>
  <g class="bdsvc">
    <rect x="20" y="20" width="160" height="58" rx="10"/><text x="100" y="45">GitHub Pages</text><text x="100" y="64" class="bdsm">serves the files</text>
    <rect x="210" y="20" width="160" height="58" rx="10"/><text x="290" y="45">PeerJS broker</text><text x="290" y="64" class="bdsm">introductions only</text>
    <rect x="400" y="20" width="160" height="58" rx="10"/><text x="480" y="45">Video Worker</text><text x="480" y="64" class="bdsm">keys + relay logins</text>
    <rect x="590" y="20" width="150" height="58" rx="10"/><text x="665" y="45">EMQX MQTT</text><text x="665" y="64" class="bdsm">open-lobby notices</text>
  </g>
  <g class="bdhost">
    <rect x="270" y="170" width="220" height="92" rx="14"/>
    <text x="380" y="198">Host's browser</text>
    <text x="380" y="220" class="bdsm">referee (room.js) holds the true game</text>
    <text x="380" y="240" class="bdsm">+ computer players' turns</text>
  </g>
  <g class="bdpeer">
    <rect x="40" y="330" width="150" height="62" rx="12"/><text x="115" y="358">Player</text><text x="115" y="378" class="bdsm">browser</text>
    <rect x="305" y="330" width="150" height="62" rx="12"/><text x="380" y="358">Player</text><text x="380" y="378" class="bdsm">browser</text>
    <rect x="570" y="330" width="150" height="62" rx="12"/><text x="645" y="358">Player</text><text x="645" y="378" class="bdsm">browser</text>
  </g>
  <g class="bdline">
    <path d="M330 170 L300 80" marker-end="url(#bdA)"/>
    <path d="M440 170 L640 80" marker-end="url(#bdA)" stroke-dasharray="5 4"/>
    <path d="M150 330 L290 262" marker-end="url(#bdA)" marker-start="url(#bdA)"/>
    <path d="M380 330 L380 262" marker-end="url(#bdA)" marker-start="url(#bdA)"/>
    <path d="M610 330 L470 262" marker-end="url(#bdA)" marker-start="url(#bdA)"/>
  </g>
  <g class="bdsvc">
    <rect x="250" y="452" width="260" height="58" rx="10"/><text x="380" y="477">Cloudflare video server</text><text x="380" y="496" class="bdsm">copies each camera to everyone</text>
  </g>
  <g class="bdvid">
    <path d="M115 392 L300 452"/><path d="M380 392 L380 452"/><path d="M645 392 L460 452"/>
  </g>
  <text x="650" y="300" class="bdlab">game messages (data channels)</text>
  <text x="640" y="485" class="bdlab bdvidlab">video: each camera goes up once</text>
  <text x="625" y="132" class="bdlab">lobby notice</text>
  <text x="250" y="128" class="bdlab">find each other</text>
</svg>`;

const ARTICLE = `
<div class="bhead">
  <p class="bkicker">The Game Night blog</p>
  <h1>Building a family game night with no server at all</h1>
  <p class="bdeck">An in-depth look at how Game Night is put together: ten games, up to eight people, everyone's
  face around the table, and not a single machine of our own to keep running (the webcams ride on a rented
  video service; more on that below). Every package, service and tool, and why each one is there.</p>
</div>

<section id="b-why">
<h2>The goal, and the one big decision</h2>
<p>Game Night started on 12 November 2026 as <i>Family Tiles</i>: an online version of the tile rummy game the
family plays at the kitchen table, so people in different houses could play together and see each other. The
wish list was short and specific. Up to eight players. Everyone's face visible the whole game. Tiles big and
high-contrast enough for poor eyesight. As little text in the playing area as possible. Racks shaped like the
real wooden wedge racks, with each person's name pressed into the edge. Only wins counted, never points.</p>
<p>It grew fast. Within a week it had Blackjack and a match-the-color card game, then Chess, Checkers and Mancala,
then Idiot, Hearts and Mexican Train dominoes with the family's house rules (Mahjong joined them in December). On 18 November it was renamed, first
<i>Jensen Games</i> and then <i>Game Night</i>, and old links still forward to the new address.</p>
<p>The decision that shaped everything else came on day one: <b>there is no server</b>. No backend, no database,
no accounts, no monthly bill, nothing to patch or restart. The whole app is a folder of static files. The
browsers at the table find each other, and one of them quietly runs the game for everybody. Everything in the
rest of this post follows from that choice.</p>
<p>One change later bent that rule a little: on 29 November the webcams moved onto <b>Cloudflare Realtime</b>, a
video server run by Cloudflare. It is still nothing we keep running (it is a service, and a family's game nights
fit inside its free allowance), but the faces now go through someone else's machine. The section on faces explains
why it was worth it.</p>
</section>

<section id="b-shape">
<h2>The shape of the whole thing</h2>
${DIAGRAM}
<p>A few outside services do jobs a browser can't do alone, and none of them ever sees the game itself:</p>
<ul>
  <li><b>GitHub Pages</b> hands out the files (HTML, CSS, JavaScript, a few images).</li>
  <li><b>The PeerJS broker</b> introduces browsers to each other, like a switchboard operator who connects the
  call and then hangs up.</li>
  <li><b>Cloudflare Realtime</b> carries the webcams: each browser sends its camera up once and the video server
  copies it to everyone else. Its <b>TURN relay</b> helps people whose network won't allow a direct connection
  (usually phones on cellular data).</li>
  <li><b>A Cloudflare Worker</b>, about eighty lines, holds the secret key for Cloudflare Realtime so it never has to
  be in the page, and hands out short-lived relay logins.</li>
  <li><b>A public MQTT broker</b> (EMQX) holds a one-line notice about each open lobby so the start screen can list them.</li>
</ul>
<p>Everything else, the rules, the shuffling, the computer players, the scores, runs in the players' own browsers.</p>
</section>

<section id="b-repo">
<h2>One repository, one folder per game</h2>
<p>Game Night lives in a single Git repository called <code>city-apps</code>, alongside three other projects
(Clock Rate, Hourfall and Big Money). Rather than one tangled checkout, each project gets its own folder on disk
that is a <b>Git worktree</b>: a separate working copy of the same repository, on its own branch
(<code>game-night</code> here), with <b>sparse checkout</b> so it only shows that project's files. Work on one game can
never trip over another.</p>
<p>Publishing is three Git commands: fetch, merge <code>origin/main</code> (which brings in the other projects'
latest work without conflicts, because each touches only its own folder), and push to <code>main</code>.</p>
<p>A <b>GitHub Actions</b> workflow (<code>.github/workflows/pages.yml</code>) runs on every push to
<code>main</code>. It checks out the repository, copies each project's <code>www</code> folder into place
(<code>gamenight/www</code> becomes <code>/gamenight/</code>), writes tiny forwarding pages at the old
<code>/familytiles/</code> and <code>/jensengames/</code> addresses (keeping any <code>?room=</code> invite code),
and deploys the result to GitHub Pages using the official <code>configure-pages</code>,
<code>upload-pages-artifact</code> and <code>deploy-pages</code> actions. From push to live takes about a minute.</p>
</section>

<section id="b-nobuild">
<h2>No build step, no framework</h2>
<p>There is no npm install, no bundler, no React, no TypeScript compiler. The browser loads
<code>index.html</code>, which loads <code>js/main.js</code> as a native <b>ES module</b>, which imports the rest.
What you edit is exactly what runs. That keeps the project easy to pick up years from now, with nothing to
upgrade and nothing that can break because a dependency changed.</p>
<p>The code is split by job. Roughly 9,500 lines of JavaScript and 2,100 lines of CSS:</p>
<table class="btable">
<thead><tr><th>File</th><th>What it does</th></tr></thead>
<tbody>
<tr><td><code>main.js</code></td><td>The screen: join page, lobby, seats and webcams, the rack and table, dragging, every button.</td></tr>
<tr><td><code>net.js</code></td><td>Connecting: become the host or join the host, notice when the host disappears, take over.</td></tr>
<tr><td><code>room.js</code></td><td>The referee: the true state of the table, the lobby, Number Tiles' turns, and dispatch to the other games.</td></tr>
<tr><td><code>rules.js</code>, <code>ai.js</code></td><td>Number Tiles' rules (valid runs and groups, the opening 30) and its computer players.</td></tr>
<tr><td><code>bj.js</code>, <code>uno.js</code>, <code>idiot.js</code>, <code>hearts.js</code>, <code>dominoes.js</code>, <code>mahjong.js</code></td><td>Referees for the card, domino and mahjong games, each with its own computer players.</td></tr>
<tr><td><code>chess.js</code>, <code>checkers.js</code>, <code>mancala.js</code></td><td>The board games' rules and search-based computer players.</td></tr>
<tr><td><code>cardview.js</code>, <code>cardtable.js</code>, <code>boardview.js</code>, <code>mjview.js</code></td><td>How each game looks (<code>mjtext.js</code> holds Mahjong's English and Cantonese words).</td></tr>
<tr><td><code>games.js</code></td><td>The list of games, their settings, player profiles and colors.</td></tr>
<tr><td><code>video.js</code>, <code>ice.js</code></td><td>Webcams through the video server, and where the relay logins come from.</td></tr>
<tr><td><code>worker/worker.js</code></td><td>The Cloudflare Worker that keeps the video server's key off the page (not part of the site itself).</td></tr>
<tr><td><code>lobbies.js</code></td><td>A hand-written MQTT client that posts and reads open-lobby notices.</td></tr>
<tr><td><code>lifetime.js</code>, <code>stats.js</code></td><td>Lifetime wins on every device, and the in-game statistics and coach.</td></tr>
<tr><td><code>help.js</code></td><td>Sign-ins, and the helper's tools: muting someone, and sharing their whole screen with everyone.</td></tr>
<tr><td><code>jukebox.js</code>, <code>lmark.js</code>, <code>blog.js</code></td><td>The jukebox, Josh's L, and this blog.</td></tr>
</tbody></table>
</section>

<section id="b-net">
<h2>Networking: a referee in someone's browser</h2>
<p>Browsers can talk directly to each other with <b>WebRTC</b>, but they need help with the introduction: each
side has to learn how to reach the other. That job is called <i>signaling</i>, and Game Night uses
<b>PeerJS</b> (version 1.5.4, MIT licence, kept in the project at <code>js/vendor/peerjs.min.js</code> so a new
release can never change things under us). PeerJS wraps WebRTC in a friendly API and comes with a free public
signaling server.</p>
<p>The trick is in the names. Every lobby has a code, and the host's PeerJS id is
<code>gamenight-v1-&lt;code&gt;</code>. When you open a lobby link, your browser first tries to <i>claim</i> that
id. If nobody has it, you are the first one there: you become the host and start the referee. If it is taken,
someone is already hosting, so you connect to them instead. No lobby list on a server, no matchmaking: the name
is the meeting place.</p>
<p>The host's browser runs the <b>referee</b> (<code>room.js</code>). Every player sends it small messages
("I drew a tile", "play this card", "pick Hearts"), the referee checks them against the rules, and after every
change it sends <b>the whole game state</b> to everyone. Sending full snapshots instead of little updates costs a
few more bytes, but it makes the system remarkably forgiving: nobody can drift out of sync, a player who
reloads is instantly caught up, and every browser always holds a complete copy of the game.</p>
<p>That copy is what makes the host replaceable. Each snapshot carries a version number and a round counter, and
each browser keeps the latest one in <code>sessionStorage</code>. If the host closes their laptop, the others
notice the silence within a few seconds, and whoever notices first claims the host id and carries on from its
last snapshot. If two browsers turn up holding different games, the newer one wins. In practice, the host can
leave mid-game and the game simply continues.</p>
<p>Hidden information stays hidden where it matters: your own Number Tiles rack layout never leaves your device
(only which slots are filled, so the little rack by your face looks right to others), and whispers and rock
paper scissors picks are passed only to the people involved.</p>
</section>

<section id="b-video">
<h2>Faces around the table</h2>
<p>For its first two and a half weeks, video was a <b>mesh</b>: every pair of players kept their own two-way WebRTC
call. With eight people that is 28 calls, and every phone uploaded up to seven copies of itself. To keep that
workable the pictures were squeezed hard: 320×240 at 5 frames a second, at most 90 kbit/s a call. Faces were
recognisable, and that was about all.</p>
<p>Now each browser keeps <b>one</b> connection, to <b>Cloudflare Realtime</b>'s video server (an <i>SFU</i>, a
selective forwarding unit). It sends its own camera and microphone up once and pulls down everyone else's. Since a
phone uploads one copy instead of seven, the picture could get much better: cameras are asked for 640×480 at 20
frames a second, about 450 kbit/s. The camera is sent in two sizes at once (<b>simulcast</b>): the full picture, and
a 320×240 one at 15 frames a second. The server forwards the big one when there are up to four other faces to show,
and the small one when there are more or when someone's connection is struggling. All the numbers are "ideal"
rather than strict, because a strict frame-rate limit made some MacBook cameras refuse to start in Safari.</p>
<p>How does everyone know what to pull? The video server names each player's camera with a session id and track
names, and those ride along with the ordinary game messages (each player's <code>sfu</code> field in the game
state). When someone's camera turns on, everybody sees the new names and asks the server for them. The server's
key never reaches a browser: every request goes through the small <b>Cloudflare Worker</b>, which adds the key and
only answers the Game Night site and localhost. Since a script can pretend to be any site, the Worker also uses
Cloudflare's <b>rate limiting</b> to give each internet address a budget (20 relay logins and 600 video-server
calls a minute, far more than a family table needs), so nobody can run up the bill (added 9 December 2026).</p>
<p>Nobody's face blinks out while something reconnects. A fresh pull of someone's camera only replaces the old one
once it has a picture, and if a browser's whole connection to the server drops, it builds a new one in the
background while the old pictures stay up. A picture that stops moving is pulled again; a phone coming back from
another app sends its camera up afresh (the server forgets a camera that has been silent for 30 seconds); and if
someone keeps failing to get your camera, their browser quietly asks yours, through the game, to send it again.
Three more cases were closed on 10 December 2026. An old connection now stays open for as long as a face on
screen still comes through it (up to two minutes), where before it was cut after 25 seconds, which on a slow phone
network could leave a face black until the new one arrived. An iPhone <i>pauses</i> its camera, rather than
stopping it, for a phone call or another app; if it stays paused for 4 seconds while Game Night is on screen, the
camera is started again, with the microphone left on or muted as it was. And a connection that never gets through
at all is replaced after 15 seconds instead of waiting for the browser to give up, which Safari can take a long
time to do (each time in a row it waits longer, up to a minute, so a network that can't reach the server isn't
asked over and over).</p>
<p>A few things were learned the hard way during the move. Chrome refuses the whole simulcast setup if the packets
are also marked as urgent at that same moment, so that has to come a step later. Turning a camera off must
<i>park</i> its slot rather than stop it, because stopping the first slot takes the whole connection down with it.
And the server sometimes reuses a parked slot for the next camera you pull, so the slot has to be switched back to
receiving first.</p>
<p>Faces are still sent as <b>VP8</b>, compressed in software, because H.264 uses a phone's video chip and many
phones can only run a few of those at once. Camera audio uses the browser's echo cancellation, noise suppression
and automatic gain. Settings has a volume slider for each person, done with the <b>Web Audio API</b> (each person's
sound runs through its own gain node), a microphone picker, a microphone test that records four seconds with
<b>MediaRecorder</b> and plays it back with a live level meter, and a <b>Video check</b> showing each face's frame
rate, data rate and route, read from the browser's own WebRTC statistics.</p>
</section>

<section id="b-nat">
<h2>Getting through phone networks</h2>
<p>Direct connections work when both players are on ordinary home wifi, with a little help from <b>STUN</b>
servers (Metered's and Google's), which tell each browser its public address. Phones on cellular data are a
different story: carriers put them behind a shared address that blocks incoming connections, so two such
devices simply can't reach each other.</p>
<p>The answer is a <b>TURN relay</b>, a server that passes the traffic through. Reaching the video server
usually works even from a phone, because the phone is the one reaching out, but strict networks still need the
relay. Game Night uses <b>Cloudflare's TURN service</b>, offered over UDP, TCP and TLS on port 443
(<code>turns:</code>), which looks like ordinary web traffic and gets through even strict networks. The Worker
gives each browser a login that lasts 8 hours (a day until 9 December 2026), so nothing reusable sits in the code. The game messages between
browsers use the same relay; if the Worker can't be reached they fall back to <b>Metered</b>'s free relay, which
carried everything before. Free public TURN servers that used to exist have all gone, which is how we found
out.</p>
</section>

<section id="b-lobbies">
<h2>Listing open lobbies</h2>
<p>With no server, how does the start screen know which lobbies are open? The host's browser posts a short notice
to a free public <b>MQTT</b> broker (<code>broker.emqx.io</code>, over a secure WebSocket). MQTT is a lightweight
publish/subscribe protocol from the world of sensors and smart homes, and two of its features fit perfectly:</p>
<ul>
  <li><b>Retained messages</b>: the broker keeps the last notice on each topic, so a newly opened start screen
  gets every current lobby immediately.</li>
  <li><b>Last will</b>: when connecting, the host tells the broker what to post if it vanishes without saying
  goodbye. Here that is an empty notice, which clears the lobby from the list.</li>
</ul>
<p>Rather than pull in an MQTT library, <code>lobbies.js</code> contains a minimal MQTT 3.1.1 client written by hand
in about a hundred lines, building the binary packets directly. Notices carry only the lobby name, the game and
the number of people, never names or faces, and the host can switch the listing off.</p>
</section>

<section id="b-games">
<h2>Ten games and their computer players</h2>
<p>Every game plugs into the referee the same way. <code>games.js</code> lists each game's name, player counts and
settings. Each game's module provides its rules plus two small hooks: <code>auto</code>, which looks at the state
and says what should happen by itself next and after how long (a computer's turn, the dealer drawing, the next
hand), and <code>run</code>, which does it. The referee waits, checks the game is still waiting for that same
thing, and runs it. That one pattern drives every computer player, every dealer and every pause "to think".</p>
<p><b>Number Tiles</b> has the most interesting computer player (<code>ai.js</code>). It lists every set it could
make from its tiles, searches combinations for the best packing (with a budget on how many it tries), then,
at higher levels, adds tiles onto sets already on the table, splits runs to slot tiles in, and borrows tiles
from the table to make new sets. The same search powers the <b>coach</b> in Statistics, which can replay the
best possible move for your last turn step by step or answer "Can I go out?".</p>
<p><b>Chess</b> uses a classic <b>alpha-beta search</b>: look a few moves ahead, assume both sides play their best,
and skip lines that can't matter. Easy looks one move ahead with plenty of luck; Medium and Hard look further.
The full rules are there: castling, en passant, promotion, and draws by stalemate, too few pieces, the 50-move
rule and threefold repetition. Checkers and Mancala use the same look-ahead idea.</p>
<p><b>Dominoes</b> follows Mexican Train rules from a printed rules sheet plus the family's house rules (community
trains with toy-train markers, a penny for a player who couldn't play, and starting a stuck player's train for
them). Its trains are laid out on a half-tile grid and snake back on themselves with square turns when they get
long.</p>
<p><b>Mahjong</b> (added December 2026) plays Hong Kong rules, the most common style for a home table, with the
136 tiles and no flowers, always four at the table (computers fill empty seats). After each throw-away, everyone
who could use the tile gets Win, Pung, Kong or Chow buttons and a few seconds to decide; a win beats a pung or
kong, which beats a chow. The referee checks a winning hand by trying every way to split the tiles into four sets
and a pair (plus seven pairs and the thirteen orphans), then scores it with the usual list of faan, capped at 13.
The host can ask for a smallest winning hand of 1 or 3 faan; by default any winning hand counts. The computer
players count how many tiles each hand is from ready (the "shanten" number) for every tile they might throw
away; Hard also counts how many unseen tiles would move it closer.</p>
<p>The tiles are drawn in code as small SVG pictures in the traditional Hong Kong style, not copied from any
artwork: dots are ornate coins in blue, green and red, laid out the way real sets lay them out; bamboo are jointed
sticks (the 8 makes its M and W) with a little bird on the 1; characters are the Chinese numeral over a red
萬; winds and dragons are their characters, and the white dragon is a blue frame. Each suit tile and wind also
carries a plain number or letter in its corner, so it reads at a glance even when tiles overlap in a full hand.
The tile body borrows Number Tiles' look (an ivory face fading to a warmer edge) and sits on a jade-green back,
like a real tile. A switch in Settings, <b>Mahjong in Cantonese</b>, shows the whole game in Cantonese with
traditional characters (碰, 上, 槓, 食糊, the hand names such as 平糊 and 清一色, and the lobby card and its
settings). Each device chooses for itself: the referee says what happened (a pung of the red dragon, say) and
every screen puts it in its own words (<code>mjtext.js</code>).</p>
<p>For learning the game there is a <b>How to play</b> guide (seven short pages with tile pictures: the tiles,
how to win, your turn, taking a thrown tile, kongs, scoring and tips), which opens by itself the first time a
device sees a Mahjong game, and a <b>Tutor</b> switch (on the table and in Settings). With the Tutor on, the
same thinking the Hard computer player uses runs for you: the tile it would throw away glows in your hand with
a line saying why ("a single wind or dragon is hard to use"), it says how many good tiles you still need and,
once you are one away, exactly which tiles would win; when you could take someone's tile, it rings the button
it would press. Like the language, it is chosen on each device, so a learner can have it on while everyone else
plays without it.</p>
</section>

<section id="b-rack">
<h2>The rack, the table and dragging tiles</h2>
<p>The Number Tiles rack is a <b>CSS grid</b> of slots, three rows deep, where tiles can sit anywhere and leave
gaps, just like a real rack. The rightmost column holds the dotted <b>Space</b> tile in its bottom corner, and the
two slots above it are ordinary slots. Dragging uses <b>Pointer Events</b>, so one code path handles mouse, pen
and touch. A "ghost" copy follows your finger, and the slot under it is worked out from the grid's geometry
rather than from tiles that are mid-slide, so nothing twitches.</p>
<p>Movement is animated with the <b>FLIP</b> technique (First, Last, Invert, Play): note where every tile is,
make the change instantly, then start each tile back where it was and let CSS slide it to its new home.
It is cheap, and it makes sorting and dropping feel physical.</p>
<p>Some fixes came straight from real devices. iPad Safari kept painting a copy of a tile left on the rack if the
element under a finger was thrown away mid-drag, so the touched tile is now parked, hidden, until the finger
lifts. While someone plays, everyone sees their moves live on the table, including tiles being carried,
because the player's browser streams its work-in-progress to the referee.</p>
<p>The table is the same width for everyone, measured in tiles, so a set never wraps differently on two screens;
each screen just draws the tiles bigger or smaller to fit. It started 15 tiles wide, just over the longest possible
run of 13. On 10 December 2026 it went to <b>24 tiles</b>, so the table reaches from the webcams on the left to the
webcams on the right with far more room for sets. The price is smaller tiles on smaller screens, so the old
phone layout (one strip of faces across the top) went too: every screen now has the faces down both sides. The
same day brought a big pop-up in your rack colour when your Number Tiles turn starts, picked at random from
"Your Turn!", "Play a Tile!", "Hey. Your Turn Bud.", "You're Up!" and "Your Move!", never the same one twice in a row.
And tiles moved together now keep the spaces between them both ways: two separate sets of three carried from the
rack used to close up into one row of six and land on the table as a single set; now they land as two.
The width is no longer fixed in the code: it lives in the game state, and Big Z has a slider in Settings (13 to 40
tiles) to change it for everyone, even mid-game. The referee checks the sign-in before it changes anything.</p>
<p><i>Added 10 December 2026:</i> a <b>Turn timer</b> setting for Number Tiles (Off, 30 seconds, 1, 1½, 2, 3 or
5 minutes). The referee starts the clock at the start of each turn and puts the deadline in the game state;
because every device's clock is a little different, each screen counts down from the moment the referee sent
that state, not from its own idea of the time. Beside Done and Draw sits a little SVG hourglass whose sand sinks
in the top bulb and piles up in the bottom, with the minutes and seconds next to it; for the last ten seconds it
turns red and pulses, and the player whose turn it is hears a soft tick each of the last five. When time runs
out, a correct play already on the table still counts; anything else goes back on the rack and the player draws
a tile, with "Time's up!" on the pop-up.</p>
<p><i>Added 10 December 2026:</i> a <b>holding hand</b>, off unless "Hold tiles for my next turn" is switched on in
Settings. A picture of a balled-up fist stands on top of the little rack under your webcam (it floats over the page, because the webcam card clips anything that sticks out of it). Drag tiles into it, or choose
them and tap it, and they leave the rack, leaving gaps, while a gold badge on the fist counts them. Pointing at the
fist (or tapping it on a touch screen) opens it into a picture of an open hand, and the held tiles lie on its palm, faint, like
ghosts. On your turn the fist glows, the tiles brighten, and you pick them off the palm and drop them on the table
or back into any rack slot. It all lives on your own screen: to the game those tiles never left your rack, so
nothing new goes over the network, and the hand is kept per tab in <code>sessionStorage</code> so a reload doesn't
empty it. A new deal does. Tiles dragged off the table into the fist come back to your rack first, and Audrey's
peek at Gabe's tiles shows what is in his hand too.</p>
</section>

<section id="b-look">
<h2>Looks and readability</h2>
<p>Readability was a requirement, not a nice-to-have. Tiles and text use <b>Atkinson Hyperlegible</b>, a free
typeface designed by the Braille Institute for readers with low vision, in which easily confused characters
(like 1, l and I, or 0 and O) are drawn to look clearly different. Headings use <b>Fredoka</b>, a rounded,
friendly display face, and the names pressed into the racks use <b>Yellowtail</b>, a script face. All come from
<b>Google Fonts</b>.</p>
<p>Every color on a tile also has its own shape (club, heart, spade, diamond) so color is never the only clue. (In December 2026 the orange tiles were shifted toward amber, <code>#e88a00</code>, so they stand further apart from the red ones.)
<b>A− / A+</b> scales everything, there is a dark mode, and animations calm down for people who ask their device
for reduced motion (<code>prefers-reduced-motion</code>). Each player's color drives a set of CSS custom
properties (<code>--rk</code>, <code>--rk-hi</code>, <code>--rk-deep</code> and friends) so their rack, seat
frame and name chips all match, with in-between shades mixed by CSS <code>color-mix()</code>. Webcam
tiles use CSS container queries so the overlays inside each face scale with its size. Icons are one inline
SVG sprite in <code>index.html</code>: no icon font, no image requests.</p>
<p>A small <b>web app manifest</b> lets people add Game Night to their home screen, where it opens full screen like an app.</p>
</section>

<section id="b-data">
<h2>Stats that live on every device</h2>
<p>Lifetime wins have to survive without a database. Each finished game becomes a record with its own id, saved
in <code>localStorage</code> on every device at the table (<code>lifetime.js</code>). Whenever devices play
together, they compare notes through the referee and pass along any records the others are missing. Because
records have ids, nothing is ever counted twice, and a tablet that skipped a month catches up the next time it
joins.</p>
<p>Stats are kept per family name, picked from the join list (<code>PROFILES</code> in <code>games.js</code>), with
"Someone else" counted as Guest. Adding a person is one word in that list (Anna joined it in December 2026); the
referee only accepts names on it, so the new name works once everyone has the updated page.</p>
<p>Smaller things live in the browser too: settings (keys starting <code>jg-</code>, from the Jensen Games days, so
they carried over through both renames), each tab's rack layout, and the latest game snapshot in
<code>sessionStorage</code> so a reload doesn't lose your place.</p>
</section>

<section id="b-signin">
<h2>Sign-ins and the helper</h2>
<p>A few family members have sign-ins that unlock extras: the helper's tools, a peek, a hide-my-tiles switch,
numbered rack slots, this blog, and an L. There are no accounts and no server to check passwords, so each
sign-in is checked in the browser: the name and password are run through <b>PBKDF2</b> with SHA-256 and
200,000 rounds using the browser's built-in <b>Web Crypto API</b>, which turns them into a sign-in key. The code
holds only a SHA-256 of each key, so nothing in it can be used to sign in. Where a sign-in changes something for
everybody (locking the coach, sharing a screen, Josh's L), the message carries the key and the referee checks
it before it acts. It keeps casual visitors out; it is honestly not bank-grade security, and it isn't meant to be.</p>
<p><i>Changed 9 December 2026:</i> a security check found that those messages used to carry the password
itself, so whoever was hosting the table could have read it. Now only the key travels, and the password never
leaves the device it was typed on.</p>
<p>The <b>helper</b> can share their whole screen with everyone, to show documents and anything else they pull
up. The browser's own screen picker (<code>getDisplayMedia</code>) asks which screen, window or tab, offering the
whole screen first. The picture goes up to the same Cloudflare video server as the webcams, as one extra track on
the helper's existing connection: a single sharp layer at up to 1920×1080, 15 frames a second and 2.5 Mbit/s,
marked as <i>detail</i> so a weak connection drops frames rather than blurring text. The referee checks the
helper sign-in, then marks them as sharing along with where the picture is on the server; everyone else pulls it
like a face and shows it filling the window, with a Full screen button for the whole monitor and a Make small
button that tucks it in a corner. The browser's own "Stop sharing" bar ends it too.</p>
<p><i>Changed 10 December 2026:</i> sharing used to send a copy of the helper's game page as HTML (never the real
screen), and the helper could also look at, and with permission take control of, another player's game. Both
are gone: the remote view and control were removed, and sharing is now the real screen, so documents can be shown.</p>
</section>

<section id="b-juke">
<h2>The jukebox</h2>
<p>Anyone in a lobby can paste a <b>YouTube</b> or <b>Spotify</b> link, and it joins a shared queue that the referee
keeps, like everything else. Each browser then plays the current song itself, using the official embedded
players: the <b>YouTube IFrame Player API</b> and the <b>Spotify Embed iFrame API</b>. Both are loaded only the
first time they are needed. Titles come from each service's public <b>oEmbed</b> endpoint, which needs no key.</p>
<p>Keeping everyone in step is the fun part. The referee records when the song started, on its own clock, and
every snapshot carries the referee's current time, so each browser knows how far its own clock is off. Every
couple of seconds each player checks where the song <i>should</i> be and nudges the player back if it has
drifted. Pause stops the clock for everyone; Skip and the queue are shared; mute and volume are per device.</p>
<p>One wrinkle: Spotify plays whole songs only to people signed in to Spotify in that browser, and a 30-second
preview to everyone else. So browsers report how long they think the song is, the referee keeps the
<i>longest</i>, and a song isn't over until the people hearing all of it are done. If nobody is listening at
all, a timer on the referee moves the queue along anyway.</p>
</section>

<section id="b-face">
<h2>Face tracking for Josh's L</h2>
<p>Sign in as Josh and a big L appears over Josh's forehead in his webcam picture, for everyone, until he signs
out. Keeping it on the forehead while he moves uses <b>MediaPipe Tasks Vision</b> (version 0.10.14) from Google,
loaded from the jsDelivr CDN only while an L is showing. It runs Google's <b>BlazeFace</b> short-range face
detection model, a tiny neural network built for phone cameras, through <b>WebAssembly</b> and, where available,
the GPU.</p>
<p>Each viewer's browser looks at the video it is already showing about nine times a second, so no extra data is
sent and the pictures never leave the device. The face box comes back in the camera's pixels, which then have to
be mapped onto the tile, accounting for the picture being cropped to fill it (<code>object-fit: cover</code>)
and for your own view being mirrored. A little smoothing keeps the L from jittering, and if the face is lost for
more than a second and a half, the L parks at the top of the picture.</p>
</section>

<section id="b-pkgs">
<h2>Every package and service</h2>
<table class="btable">
<thead><tr><th>Name</th><th>What it does here</th><th>How it's loaded</th></tr></thead>
<tbody>
<tr><td><b>PeerJS</b> 1.5.4 (MIT)</td><td>WebRTC connections and the public signaling server that introduces players</td><td>Copied into <code>js/vendor/</code></td></tr>
<tr><td><b>PeerJS cloud server</b></td><td>Signaling: passes the first handshake between browsers</td><td>Service, free</td></tr>
<tr><td><b>Cloudflare Realtime SFU</b></td><td>The video server that copies each camera to everyone</td><td>Service, free allowance (1,000 GB a month)</td></tr>
<tr><td><b>Cloudflare TURN / STUN</b></td><td>Relays traffic for phones and strict networks</td><td>Service, logins from the Worker</td></tr>
<tr><td><b>Cloudflare Workers</b></td><td>Runs the small Worker that holds the video server's key</td><td>Service, free plan; deployed with Wrangler</td></tr>
<tr><td><b>Metered TURN</b></td><td>Fallback relay for game messages if the Worker can't be reached</td><td>Service, free tier</td></tr>
<tr><td><b>Google STUN</b></td><td>Tells each browser its public address</td><td>Service, free</td></tr>
<tr><td><b>EMQX public MQTT broker</b></td><td>Holds open-lobby notices for the start screen</td><td>Service, free; own client code</td></tr>
<tr><td><b>Google Fonts</b></td><td>Atkinson Hyperlegible, Fredoka, Yellowtail, and a single zero from Inter</td><td>Stylesheet link</td></tr>
<tr><td><b>YouTube IFrame Player API</b></td><td>Plays YouTube songs in the jukebox</td><td>Script, loaded on first use</td></tr>
<tr><td><b>Spotify Embed iFrame API</b></td><td>Plays Spotify songs in the jukebox</td><td>Script, loaded on first use</td></tr>
<tr><td><b>YouTube and Spotify oEmbed</b></td><td>Song titles for the queue</td><td>Web requests, no key</td></tr>
<tr><td><b>MediaPipe Tasks Vision</b> 0.10.14 (Apache 2.0)</td><td>On-device face detection for Josh's L</td><td>jsDelivr CDN, loaded on first use</td></tr>
<tr><td><b>BlazeFace</b> short-range model</td><td>The face detection neural network</td><td>Google's model storage, on first use</td></tr>
<tr><td><b>GitHub Pages</b> + <b>Actions</b></td><td>Hosting, and deploying on every push to main</td><td>Service, free</td></tr>
</tbody></table>
<p>And the browser features doing the heavy lifting, all built in: WebRTC (data channels and video calls),
<code>getUserMedia</code> (camera and microphone), simulcast and WebRTC statistics, Web Crypto (sign-ins), Web Audio (per-person volume),
MediaRecorder (the microphone test), Canvas <code>captureStream</code> (the fake test camera), WebSocket (MQTT), Pointer
Events (dragging), <code>localStorage</code> and <code>sessionStorage</code>, ES modules, CSS grid, container
queries and <code>color-mix()</code>.</p>
</section>

<section id="b-tools">
<h2>The tools on the workbench</h2>
<ul>
  <li><b>Git</b>, with worktrees and sparse checkout, and <b>GitHub</b> for hosting the repository.</li>
  <li><b>GitHub Actions</b> and <b>GitHub Pages</b> for deploying and serving.</li>
  <li><b>Python</b>: a 20-line local server (<code>scripts/serve.py</code>) built on <code>http.server</code> that
  turns caching off, so a refresh always shows the latest code.</li>
  <li><b>Node.js</b>: for one-off jobs like computing the scrambled sign-in keys, and for driving headless Chrome
  to take screenshots.</li>
  <li><b>Wrangler</b>, Cloudflare's command-line tool, to run the Worker locally and deploy it.</li>
  <li><b>Chrome</b> and its developer tools, plus Safari on iPads and iPhones for the bugs only real devices show.</li>
  <li><b>Claude Code</b>, an AI coding assistant, as a pair programmer: the code was written in conversation with it,
  feature by feature, with each change tried out in a real browser before it shipped.</li>
</ul>
</section>

<section id="b-test">
<h2>How it gets tested</h2>
<p>The simplest test is the best one: open two browser tabs with the same <code>?room=</code> code and you have two
players. Adding <code>&amp;fakecam</code> swaps the camera for a moving test picture, so video can be tested
without anyone sitting in front of a webcam. The game state is exposed as <code>window.JG</code> for poking at
from the console, and in the host's tab <code>JG.net.room</code> is the referee itself, so a test can start a
game with computer players, play moves, and check the result directly.</p>
<p>For things a normal browser window can't do on demand, headless Chrome is started with a fake camera and
microphone (<code>--use-fake-device-for-media-stream</code>) and driven from Node over the Chrome DevTools
Protocol. Video is tested that way with three to six "players" in one headless Chrome, each reading its own
WebRTC statistics: frame size, frames a second and data rate for every face. Adding <code>&amp;relay</code> forces
all video through the TURN relay, to see what a phone on cellular gets, and <code>&amp;worker=</code> points a page
at a different Worker (on localhost it uses one running on the same computer).</p>
<p>The referees don't touch the page, so Node can import one directly. Mahjong was checked that way: a short
script plays dozens of whole games with four computer players and, after every move, counts that all 136 tiles
are still somewhere (in the wall, a hand, a laid-down set or a discard pile) and that every hand is the right
size.</p>
</section>

<section id="b-lessons">
<h2>What we learned</h2>
<ul>
  <li><b>Full snapshots beat clever updates.</b> They make reloads, late joiners and a disappearing host all the same easy case.</li>
  <li><b>A mesh doesn't scale, even for a family.</b> Moving the webcams to a video server let each phone upload one copy instead of seven, and the pictures got four times sharper and four times smoother.</li>
  <li><b>Phones are the hard part of WebRTC.</b> Without a TURN relay, cellular players simply can't connect.</li>
  <li><b>Never send a password where someone else's browser can see it.</b> In a game where the referee is a player's browser, anything in a message can be read by that player; send proof of a sign-in, not the sign-in itself.</li>
  <li><b>Real devices find real bugs.</b> The iPad drag copy and the MacBook camera that refused to start were invisible on a desktop.</li>
  <li><b>No build step ages well.</b> There is nothing to upgrade and nothing to rebuild; open the file, change it, refresh.</li>
  <li><b>Design for the person, not the average.</b> Big tiles, shapes on colors and few words on screen made it easier for everyone, not only the people who needed it.</li>
</ul>
<p class="bsign">Thanks for reading, and see you at the table.</p>
</section>`;

// The table of contents, made from the sections' ids and headings.
const SECTIONS = [...ARTICLE.matchAll(/<section id="([^"]+)">\s*<h2>([^<]+)<\/h2>/g)].map(m => ({ id: m[1], title: m[2] }));

const CSS = `
:root { --ink: #1d2420; --soft: #46514b; --green: #0c3b26; --link: #1a6b45; --paper: #fbf8f1; --tint: #f1ecdf; --rule: #ddd5c3; --code: #ece6d8; }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 16px; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
body { margin: 0; background: var(--paper); color: var(--ink); font: 1.06rem/1.65 'Atkinson Hyperlegible', system-ui, sans-serif; }
.wrap { display: grid; grid-template-columns: 290px minmax(0, 1fr); max-width: 1180px; margin: 0 auto; }
/* the contents: a column that stays on screen beside the post */
.toc { position: sticky; top: 0; align-self: start; height: 100vh; overflow: auto; padding: 28px 18px 28px 24px; border-right: 1px solid var(--rule); }
.toc .brand { font-family: Fredoka, sans-serif; font-weight: 700; color: var(--green); font-size: 1.15rem; margin: 0 0 14px; }
.toc b { display: block; text-transform: uppercase; letter-spacing: .1em; font-size: .75rem; color: var(--link); margin-bottom: 6px; }
.toc ol { list-style: none; margin: 0; padding: 0; counter-reset: s; }
.toc li { counter-increment: s; }
.toc a { display: flex; gap: 10px; padding: 7px 10px; border-radius: 8px; color: var(--ink); text-decoration: none; line-height: 1.3; font-size: .95rem; }
.toc a::before { content: counter(s); flex: none; min-width: 1.4em; color: var(--soft); font-variant-numeric: tabular-nums; }
.toc a:hover { background: var(--tint); }
.toc a.on { background: var(--green); color: #fff; }
.toc a.on::before { color: #cfe9da; }
.toc a:focus-visible { outline: 3px solid #f4c430; outline-offset: 1px; }
.toc .top { margin-top: 14px; font-size: .9rem; }
.toc .top a { color: var(--link); }
.toc .top a::before { content: '↑'; }
/* on a phone: a bar at the top that opens the contents */
.tocbar { display: none; }
main { padding: 32px clamp(18px, 5vw, 64px) 80px; min-width: 0; }
h1 { font-family: Fredoka, sans-serif; font-size: clamp(1.8rem, 4vw, 2.7rem); line-height: 1.15; margin: 4px 0 12px; color: var(--green); }
h2 { font-family: Fredoka, sans-serif; font-size: 1.5rem; margin: 2.4em 0 .5em; color: var(--green); }
p, li { max-width: 70ch; }
ul { padding-left: 1.2em; } li { margin: .35em 0; }
code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .86em; background: var(--code); padding: .08em .35em; border-radius: 5px; }
a { color: var(--link); }
.bkicker { text-transform: uppercase; letter-spacing: .12em; font-size: .8rem; font-weight: 700; color: var(--link); margin: 0; }
.bdeck { font-size: 1.18rem; color: var(--soft); }
.btable { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: .95rem; }
.btable th, .btable td { text-align: left; vertical-align: top; padding: 8px 10px; border-bottom: 1px solid var(--rule); }
.btable th { background: var(--code); font-family: Fredoka, sans-serif; font-weight: 600; }
.bsign { font-family: Fredoka, sans-serif; font-size: 1.2rem; color: var(--green); }
.pn { display: flex; justify-content: space-between; gap: 12px; margin-top: 22px; padding-top: 12px; border-top: 1px dashed var(--rule); font-size: .92rem; }
.pn a { text-decoration: none; padding: 6px 10px; border-radius: 8px; background: var(--tint); }
.pn a:hover { background: var(--code); }
.pn .next { margin-left: auto; text-align: right; }
.bdiag { width: 100%; height: auto; margin: 10px 0 6px; }
.bdiag text { font-family: Fredoka, sans-serif; font-size: 15px; fill: var(--ink); text-anchor: middle; }
.bdiag .bdsm { font-family: 'Atkinson Hyperlegible', sans-serif; font-size: 12px; fill: var(--soft); }
.bdiag .bdsvc rect { fill: #e8f1ec; stroke: var(--link); stroke-width: 1.5; }
.bdiag .bdhost rect { fill: #ffe58a; stroke: #b98a00; stroke-width: 2; }
.bdiag .bdpeer rect { fill: #fff; stroke: var(--soft); stroke-width: 1.5; }
.bdiag .bdline path { fill: none; stroke: var(--link); stroke-width: 2; }
.bdiag .bdarrow { fill: var(--link); }
.bdiag .bdvid path { fill: none; stroke: #d9534f; stroke-width: 2; stroke-dasharray: 2 5; stroke-linecap: round; }
.bdiag .bdlab { font-family: 'Atkinson Hyperlegible', sans-serif; font-size: 12px; fill: var(--link); font-style: italic; }
.bdiag .bdvidlab { fill: #c0392b; }
@media (max-width: 860px) {
  .wrap { display: block; }
  .toc { position: fixed; z-index: 5; inset: 52px 0 auto 0; height: auto; max-height: calc(100vh - 52px); background: var(--paper); border: 0; border-bottom: 1px solid var(--rule); box-shadow: 0 10px 24px rgba(0,0,0,.15); display: none; padding: 12px 16px 16px; }
  body.tocopen .toc { display: block; }
  .toc .brand { display: none; }
  .tocbar { display: flex; position: sticky; top: 0; z-index: 6; align-items: center; gap: 10px; height: 52px; padding: 0 16px; background: var(--green); color: #fff; }
  .tocbar button { font: inherit; font-weight: 700; color: var(--green); background: #fff; border: 0; border-radius: 8px; padding: 6px 12px; cursor: pointer; }
  .tocbar span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .92rem; }
  html { scroll-padding-top: 64px; }
}`;

// The page's own script: highlight the section being read in the contents, and open/close the contents on phones.
const SCRIPT = `
const links = [...document.querySelectorAll('.toc a[href^="#b-"]')], now = document.querySelector('.tocbar span');
const secs = links.map(a => document.getElementById(a.getAttribute('href').slice(1)));
function spy() {
  let cur = 0;
  secs.forEach((s, i) => { if (s.getBoundingClientRect().top < innerHeight * 0.3) cur = i; });
  links.forEach((a, i) => { a.classList.toggle('on', i === cur); if (i === cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  if (now) now.textContent = (cur + 1) + '. ' + links[cur].textContent;
}
addEventListener('scroll', spy, { passive: true }); addEventListener('resize', spy); spy();
document.querySelector('.tocbar button').addEventListener('click', () => document.body.classList.toggle('tocopen'));
document.querySelector('.toc').addEventListener('click', e => { if (e.target.closest('a')) document.body.classList.remove('tocopen'); });
document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  // (the page lives in a blank tab, which can't take #links in its own address, so scroll to them by hand)
  const t = document.getElementById(a.getAttribute('href').slice(1));
  if (t) { e.preventDefault(); t.scrollIntoView(); t.querySelector('h2, h1') && t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); }
}));`;

function page() {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const toc = SECTIONS.map(s => `<li><a href="#${s.id}">${s.title}</a></li>`).join('');
  // each section ends with links to the one before and after it
  let body = ARTICLE;
  SECTIONS.forEach((s, i) => {
    const prev = SECTIONS[i - 1], next = SECTIONS[i + 1];
    const pn = `<nav class="pn" aria-label="Previous and next">${prev ? `<a class="prev" href="#${prev.id}">← ${prev.title}</a>` : '<a class="prev" href="#top">↑ Back to the top</a>'}${next ? `<a class="next" href="#${next.id}">${next.title} →</a>` : ''}</nav>`;
    body = body.replace(new RegExp(`(<section id="${s.id}">[\\s\\S]*?)</section>`), `$1${pn}</section>`);
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>How Game Night was built · Game Night blog</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=Fredoka:wght@500;600;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
<div class="tocbar"><button type="button" aria-label="Contents">☰ Contents</button><span></span></div>
<div class="wrap" id="top">
<nav class="toc" aria-label="Contents"><p class="brand">${esc('Game Night blog')}</p><b>In this post</b><ol>${toc}</ol><p class="top"><a href="#top">Back to the top</a></p></nav>
<main><article>${body}</article></main>
</div>
<script>${SCRIPT}</script></body></html>`;
}

// Opens the blog as a page of its own in a new tab. It is built here, inside the signed-in game, rather than kept
// as a file on the site, so only Gabe's sign-in reaches it.
// (A blank tab with the page written into it works in every browser, phones included.)
export function showBlog() {
  const w = window.open('', '_blank');
  if (!w) return false;   // a pop-up blocker said no
  w.document.open();
  w.document.write(page());
  w.document.close();
  w.focus();
  return true;
}
