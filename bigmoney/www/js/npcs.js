// A few regulars who wander the casino floor and say something when you walk up to them.
// They run on each player's own screen (they are not synced), on paths planned over a walkability grid.
import * as THREE from './vendor/three.module.min.js';
import { G } from './state.js';
import { makeAvatar } from './avatar.js';
import { collide } from './world.js';

const CAST = [
  { name: 'Lucky Lou', look: { skin: 0, hairColor: 5, hair: 'hair_short', outfit: 'outfit_tourist', hat: 'hat_fedora' }, },
  { name: 'Vera Vegas', look: { skin: 3, hairColor: 6, hair: 'hair_long', outfit: 'outfit_white', eye: 'eye_gold', neck: 'neck_chain' }, },
  { name: 'Big Tony', look: { skin: 2, hairColor: 1, hair: 'hair_short', outfit: 'outfit_red', eye: 'eye_shades', neck: 'neck_chain' }, },
  { name: 'Dot', look: { skin: 1, hairColor: 3, hair: 'hair_long', outfit: 'outfit_hoodie', hat: 'hat_cap' }, },
  { name: 'Old Murph', look: { skin: 5, hairColor: 5, hair: 'hair_short', outfit: 'outfit_angler', hat: 'hat_bucket', eye: 'eye_gold' }, },
];
// Each regular has 40-odd things to say, said in a shuffled order so they don't repeat for a long while.
const LINES = {
 "Lucky Lou": [
  "Psst. The slots by the bar are hot tonight. Trust me.",
  "I once hit three sevens in a row. Then I lost it all. Worth it!",
  "You look lucky. Rub my hat?",
  "Never split tens. Never!",
  "Always split aces and eights. That one I actually know.",
  "My lucky number? Whatever I just bet on.",
  "I've got a system. It hasn't worked yet, but it will.",
  "See this fedora? Won it off a guy who bet on a coin landing on its edge.",
  "The trick to slots is believing. And pulling the lever. Mostly the lever.",
  "Hey, you dropped something! Oh wait, that's my dignity.",
  "I'm up! I'm down. I'm up again! What a night.",
  "Feel that? That's the hum of a jackpot about to happen.",
  "Ever notice the dealer never sweats? Robots, I tell ya.",
  "Don't tell anyone, but I talk to the dice.",
  "The house always wins. Except tonight. Tonight's mine.",
  "Got a twenty-dollar chip I've been saving since Tuesday.",
  "If you see a four-leaf clover on the carpet, it's mine.",
  "I blow on my cards. The dealer hates it.",
  "They told me to walk away while I'm ahead. When am I ever ahead?",
  "Lucky socks, lucky hat, lucky... uh, lucky shoes? These are new.",
  "I wear the tourist shirt so the slots think I'm new. Reverse psychology.",
  "Hit the daily bonus at the cashier. Free money is the luckiest money.",
  "Somebody's walking around with an RPG. In a casino. I love this place.",
  "Saw a guy blow himself up with a grenade. Didn't even flinch. Respect.",
  "I bet a guy his own rocket would hit the wall first. Won that one.",
  "Down on your luck? The cashier comps you if you're under a grand.",
  "Every machine's due eventually. That's math. Probably.",
  "Insurance is a sucker bet. I take it every time anyway.",
  "Blackjack pays three to two here. That's practically charity.",
  "I'm not superstitious. Knock on wood. Where's some wood?",
  "My grandma played these same slots. Well, not these. Older ones.",
  "Shh! I'm counting cards. One... two... I lost count.",
  "You ever win so big you forget to cash out? Me neither.",
  "Lucky streaks come in threes. I'm on my second first one.",
  "Watch the shoe meter. When it's low, things get interesting.",
  "I named my favorite slot Doris. Doris loves me.",
  "Free tip: tip the bartender. Karma, my friend.",
  "Fortune favors the bold. And the guy next to the bold who picks up the change.",
  "I came in with a hundred bucks. Now I've got a story.",
  "Sevens, cherries, bells... I see 'em in my sleep.",
  "One more spin. That's what I said three hours ago.",
  "The fish in the pond? Lucky fish. Don't ask me how I know.",
  "Today's the day. I can feel it in my hat."
 ],
 "Vera Vegas": [
  "Darling, that outfit is... a choice. The stylist is right over there.",
  "Have you tried the Velvet Cape? Simply divine.",
  "Poker is about reading people. And you, sweetie, are an open book.",
  "I only drink what the bartender recommends.",
  "You can try things on at the Style Shop before you buy. Do. Please.",
  "Gold aviators. Trust me, darling, everything looks better through gold.",
  "I don't gamble, I invest. In sequins, mostly.",
  "Never wear the same thing twice. Not in this light.",
  "The tuxedo is classic. Classic is another word for safe, darling.",
  "Darling, is that a shotgun? How rustic.",
  "Rule one of the casino floor: always be the best-dressed person in the room.",
  "If you're going to lose, lose in style.",
  "I tried the range once. Broke a nail on the bolt. Never again.",
  "You have potential. Unpolished, unbuffed potential.",
  "The chandeliers here are almost as sparkly as me. Almost.",
  "Did you see the Golden Wings? They make an entrance.",
  "A gentleman always bows. Press G, darling. Try it.",
  "That hat... bold. I respect bold. I don't wear it. But I respect it.",
  "Champagne for the table! On you, of course.",
  "Bluff with confidence, fold with grace.",
  "When in doubt, add a chain. Gold, obviously.",
  "Some people come here to win. I come here to be seen.",
  "Sweetie, posture. You're in a casino, not a bus stop.",
  "I once wore white to a fishing pier. Iconic. Ruined. Iconic.",
  "A little mystery never hurt anyone. Wear shades indoors.",
  "The dealer complimented my gloves. I tipped him a hundred.",
  "Red velvet is the color of winners, darling.",
  "Don't stare. Well, stare a little. I worked hard on this.",
  "Hold your cards close and your compliments closer.",
  "I don't run, darling. Sprinting is for people without heels.",
  "That 1v1 business? Too sweaty. I'll watch from the pressbox.",
  "The pressbox has the best view and the softest lighting.",
  "Jumping in a casino? How... energetic.",
  "Shine on, darling. Shine on.",
  "Your hair would look fabulous in pink. Just saying.",
  "A wardrobe is an investment. A tacky one is a loss.",
  "I'd tell you my secret, but then you'd be fabulous too.",
  "Diamonds are forever. Chips are for tonight.",
  "Did someone say jackpot? I'll wear something gold to celebrate.",
  "Mirror, mirror, on the casino wall... oh, it's me. Naturally.",
  "Kisses! Now go change.",
  "Vegas never sleeps, darling, and neither does good taste."
 ],
 "Big Tony": [
  "Blackjack's my game. Dealer shows six, you stand. Capisce?",
  "Keep it moving, kid. I got a table waiting.",
  "Nice night for it, huh?",
  "Get in the 1v1 line if you think you're tough.",
  "The Vault map's tight. Shotgun's your friend in there.",
  "Oil Yard's got long lanes. Grab the sniper and be patient.",
  "Back in my day, we settled things over cards. Now everybody's got an RPG.",
  "Don't stand behind me when I'm at the table. It's bad luck. For you.",
  "Double down on eleven. Every time. That's free money.",
  "You see me at the high-limit table? That's my office.",
  "Grenades bounce, kid. Learn the walls.",
  "Respect the dealer. Respect the chips. Respect Tony.",
  "I don't lose. I invest in the house's future.",
  "My cousin runs a pizza joint. Best in the city. Tell him Tony sent ya.",
  "Shades indoors? It's called mystery. Look it up.",
  "Ya want advice? Never bet the rent. Bet the car.",
  "That sniper on the range? Quickscope it. Impress me.",
  "Sprint, then stop, then aim. Don't spray while you run, kid.",
  "I seen guys lose their shirt here. Literally. The stylist sold it back to 'em.",
  "Everybody's a tough guy till the dealer flips a blackjack.",
  "You got a problem? Take it to the arena.",
  "The pistol's underrated. Quick, clean, reliable. Like me.",
  "Kid, ya ever hear of a poker face? Get one.",
  "Two things I trust: a six-deck shoe and my mother.",
  "I don't fish. Fish don't respect me.",
  "Who's been throwing grenades by the slots? Not cool.",
  "Some guy rocketed himself on the dance floor. Classic.",
  "Win with class, lose with class, get outta my seat with class.",
  "Stand on seventeen. Always. Don't make me repeat myself.",
  "The house gives ya a comp when you're broke. Real generous. Heh.",
  "I got a chain for every big win. Count 'em.",
  "Heads up, kid. Headshots do extra. Aim high.",
  "You want my seat? Win it.",
  "Insurance? I don't need insurance. I got Tony.",
  "This red suit? Tailored. You can't afford the tailor.",
  "Keep your voice down, the cards are listening.",
  "Nobody beats me at the 1v1. Nobody's tried yet, but still.",
  "Bring me a drink and we'll talk business.",
  "You know what they call a guy who counts cards? Escorted out.",
  "Got a feeling about table two tonight.",
  "Respawn's at the front door. Don't ask how I know.",
  "Fuggedaboutit. Go have fun."
 ],
 "Dot": [
  "First time in Vegas! Well, a casino. Online. Whatever!",
  "Is the fishing pond for real? There are fish in a casino?!",
  "I'm saving up for the Golden Wings. 40 grand... someday.",
  "The bartender gave me a free drink. I think. Maybe I paid.",
  "Wait, you can jump? Space bar! Wheee!",
  "I put two guns in my bag and forgot which ones. Surprise!",
  "Is it weird that I like the sound of the slot machines?",
  "I caught a soggy poker chip! Does that count as winning?",
  "You can sell fish at the Tackle Shop! I sold an old boot for twenty bucks!",
  "Everyone's so fancy here. I'm wearing a hoodie. I fit in, right?",
  "What does 'split' mean? Why would I break up my cards?",
  "I tried the RPG and now I'm scared of walls.",
  "Do the fish know they're in a casino? Should we tell them?",
  "I high-fived the dealer. He didn't high-five back.",
  "OMG is that a chandelier?! It's huge!",
  "My mom thinks I'm at the library.",
  "I emoted at a stranger and they emoted back! New best friend!",
  "Press G for emotes! The shuffle dance is my favorite!",
  "I got WASTED in the 1v1. Like, the screen literally said it.",
  "The cashier gave me money just for showing up today! Free stuff!",
  "Hide button! Whoops, did my boss see that? Kidding. Sort of.",
  "Do you think the guy at the bar ever goes home?",
  "I named my fish Gerald. Then I sold Gerald. Sorry, Gerald.",
  "Golden Koi! That's the dream! Have you seen one?",
  "My cap's on backwards because I'm a rebel.",
  "I watched a 1v1 from the pressbox. It was SO intense!",
  "Is blackjack the one with the cards or the other one with the cards?",
  "I sprinted around the whole casino just to see if I could!",
  "The test range targets pop back up! Like little cardboard heroes!",
  "Can you believe this place has a pier? Indoors?!",
  "Old Murph says patience. I don't have any. Is that bad?",
  "Vera told me my outfit was 'a journey'. Is that a compliment?",
  "I bought a hat! Then I bought another hat! Hats!",
  "Big Tony told me to stand on seventeen. I don't know what that means but okay!",
  "I pressed every button in the menu. Twice.",
  "Grenades come back after a while? Free grenades!",
  "This is the best night ever. I say that every night.",
  "Do you want to be friends? I have snacks. Virtual snacks.",
  "I hit a small win on the slots and screamed. Sorry, everyone.",
  "Is the carpet supposed to look like that? It's so swirly!",
  "Have you tried holding your fish up? You do it automatically! Cute!",
  "One day I'll be a high roller. Today I'm a medium roller."
 ],
 "Old Murph": [
  "Caught a golden one off the pier back in '09. Nobody believed me.",
  "Patience. Fishing, poker, life. All the same thing.",
  "Upgrade your rod before you go after the big ones.",
  "Mind the wet floor, youngster.",
  "Ease off the reel when the line runs red. Snapped lines teach hard lessons.",
  "The bites come quicker with good bait. Spend a little to catch a lot.",
  "Don't sell your first catch. Hold it up and look at it a while.",
  "Fish go in your bag now. Sell 'em at the Tackle Shop when you're ready.",
  "Fish are worth a pretty penny these days. Back in my day, a bass bought you a sandwich.",
  "Old boots, poker chips... the pond's got a sense of humor.",
  "A sturgeon fought me for twenty minutes once. I let it win. Respect.",
  "The Sunken Jackpot's real. I've seen the glint.",
  "Cast long, wait quiet, hook quick.",
  "You hear that splash? That's a decision, waiting.",
  "The young folk with their rockets. In my day we threw dice.",
  "This bucket hat has been with me longer than most of my friends.",
  "Gold monocle? Fell in the pond in '87. Fished it back out in '94.",
  "Ever notice the water ripples even when no one's casting? Big fish below.",
  "Koi are clever. Golden koi are cleverer.",
  "Upgrades in the Tackle Shop go in a tree. Start at the trunk, son.",
  "Fluorocarbon line. Changed my life. Well, my fishing.",
  "Don't yank the rod when it bites. Firm and steady.",
  "Weather's always the same indoors. Takes the fun out of complaining.",
  "My first rod was a stick and a shoelace. Caught a perch anyway.",
  "The fish don't care how much money you have. That's why I like 'em.",
  "When I was your age, we fished with a bent paperclip and hope.",
  "Pike bite hard and run harder. Keep your line calm.",
  "A good angler knows when to walk away. A great one never leaves.",
  "Some nights the pond's empty. Those are the best nights to think.",
  "Every fish is a story. Most of mine are exaggerated.",
  "Rare fish don't come to cheap rods. That's just science.",
  "I hold up every catch. Makes the fish feel appreciated.",
  "The bar's fine, but the pier's where you find yourself.",
  "Keep your feet dry and your hooks sharp.",
  "Don't stand so close to the edge, youngster.",
  "Fishing's like blackjack. Sometimes you stand, sometimes you hit, always you wait.",
  "I've caught every fish in this pond. Twice. Except the golden ones.",
  "If you see a ripple shaped like a dollar sign, cast there.",
  "Back in '09 the pond was bigger. Or I was smaller.",
  "Here's a secret: the bait matters more than the rod. Don't tell the shop.",
  "Life's too short for bad bait.",
  "Go on, cast a line. The pond's waiting."
 ]
};
const NEAR = 3.0, COOLDOWN = 14, SPEED = 1.15;
const B = { x1: -21, z1: -17, x2: 21, z2: 17, step: 0.5 };
let grid = null, W = 0, H = 0;
const crowd = [];

function blocked(x, z) {
  const p = { x, z };
  collide(p, 0.42);
  return Math.abs(p.x - x) > 1e-3 || Math.abs(p.z - z) > 1e-3;
}
function buildGrid() {
  W = Math.round((B.x2 - B.x1) / B.step) + 1; H = Math.round((B.z2 - B.z1) / B.step) + 1;
  grid = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) grid[j * W + i] = blocked(B.x1 + i * B.step, B.z1 + j * B.step) ? 0 : 1;
}
const cell = (x, z) => [Math.round((x - B.x1) / B.step), Math.round((z - B.z1) / B.step)];
const open = (i, j) => i >= 0 && j >= 0 && i < W && j < H && grid[j * W + i];

// breadth-first search on the grid; good enough for a casino floor
function route(from, to) {
  const [si, sj] = cell(from.x, from.z), [ti, tj] = cell(to.x, to.z);
  if (!open(si, sj) || !open(ti, tj)) return null;
  const prev = new Int32Array(W * H).fill(-1), q = [sj * W + si];
  prev[q[0]] = q[0];
  for (let h = 0; h < q.length; h++) {
    const c = q[h], ci = c % W, cj = (c / W) | 0;
    if (ci === ti && cj === tj) break;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const ni = ci + di, nj = cj + dj, n = nj * W + ni;
      if (!open(ni, nj) || prev[n] >= 0 || (di && dj && (!open(ci + di, cj) || !open(ci, cj + dj)))) continue;
      prev[n] = c; q.push(n);
    }
  }
  const end = tj * W + ti;
  if (prev[end] < 0) return null;
  const pts = [];
  for (let c = end; c !== prev[c]; c = prev[c]) pts.push({ x: B.x1 + (c % W) * B.step, z: B.z1 + ((c / W) | 0) * B.step });
  pts.reverse();
  // drop points on straight runs
  return pts.filter((p, i) => i === pts.length - 1 || i % 3 === 0);
}
function randomOpen() {
  for (let k = 0; k < 200; k++) {
    const i = (Math.random() * W) | 0, j = (Math.random() * H) | 0;
    // keep clear of the walls so they wander the floor, not the edges
    if (open(i, j) && open(i + 2, j) && open(i - 2, j) && open(i, j + 2) && open(i, j - 2)) return { x: B.x1 + i * B.step, z: B.z1 + j * B.step };
  }
  return { x: 0, z: 8 };
}

export function initNPCs() {
  buildGrid();
  for (const c of CAST) {
    const av = makeAvatar(c.look, c.name);
    const p = randomOpen();
    av.root.position.set(p.x, 0, p.z);
    G.scene.add(av.root);
    const lines = LINES[c.name].slice();
    for (let i = lines.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [lines[i], lines[j]] = [lines[j], lines[i]]; }
    crowd.push({ ...c, lines, av, path: [], wait: Math.random() * 4, said: -99, spoke: 0, idle: 0 });
  }
}

const tmp = new THREE.Vector3();
export function updateNPCs(dt) {
  if (!grid) return;
  const me = G.pos, t = performance.now() / 1000;
  for (const n of crowd) {
    const o = n.av.root.position;
    const dMe = Math.hypot(me.x - o.x, me.z - o.z);
    let speed = 0;
    if (dMe < NEAR && G.mode === 'walk') {
      // stop, turn to face the player, and say something now and then
      const want = Math.atan2(me.x - o.x, me.z - o.z);
      n.av.root.rotation.y += Math.atan2(Math.sin(want - n.av.root.rotation.y), Math.cos(want - n.av.root.rotation.y)) * Math.min(1, dt * 6);
      if (t - n.said > COOLDOWN) { n.said = t; n.av.say(n.lines[n.spoke++ % n.lines.length]); n.idle = 0; }
    } else if (n.wait > 0) n.wait -= dt;
    else if (!n.path.length) {
      n.path = route(o, randomOpen()) || [];
      if (!n.path.length) n.wait = 1;
    } else {
      const p = n.path[0], dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz);
      if (d < 0.15) { n.path.shift(); if (!n.path.length) n.wait = 3 + Math.random() * 6; }
      else {
        speed = SPEED;
        const s = Math.min(d, SPEED * dt);
        tmp.set(o.x + dx / d * s, 0, o.z + dz / d * s);
        // step around players standing in the way
        for (const pl of [G.pos, ...[...G.players.values()]]) {
          const ex = tmp.x - pl.x, ez = tmp.z - pl.z, e = Math.hypot(ex, ez);
          if (e < 0.7 && e > 1e-3) { tmp.x = pl.x + ex / e * 0.7; tmp.z = pl.z + ez / e * 0.7; }
        }
        o.x = tmp.x; o.z = tmp.z;
        const want = Math.atan2(dx, dz);
        n.av.root.rotation.y += Math.atan2(Math.sin(want - n.av.root.rotation.y), Math.cos(want - n.av.root.rotation.y)) * Math.min(1, dt * 8);
      }
    }
    n.av.update(dt, speed, 0);
  }
}
export const npcCrowd = crowd;
