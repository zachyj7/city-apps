// Mahjong's words in English and in Cantonese (Hong Kong, traditional characters). Settings has a switch,
// remembered on this device (jg-mjyue), that shows the whole Mahjong game in Cantonese: the table, the buttons,
// the hand names, the pop-ups, its card in the lobby and its settings. Each device chooses for itself.

let yue = false;
try { yue = JSON.parse(localStorage.getItem('jg-mjyue') || 'false') === true; } catch { yue = false; }
export const isYue = () => yue;
export function setYue(on) { yue = !!on; try { localStorage.setItem('jg-mjyue', JSON.stringify(yue)); } catch { /* private mode */ } }

const NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT_EN = ['Dots', 'Bamboo', 'Characters'], SUIT_YUE = ['筒', '索', '萬'];
const WIND_EN = ['East', 'South', 'West', 'North'], WIND_YUE = ['東', '南', '西', '北'];
const DRAGON_EN = ['Red Dragon', 'Green Dragon', 'White Dragon'], DRAGON_YUE = ['紅中', '發財', '白板'];

// a tile kind (0-33) by name
export function tileName(k, lang = yue) {
  if (k < 27) return lang ? NUM[k % 9] + SUIT_YUE[Math.floor(k / 9)] : `${(k % 9) + 1} ${SUIT_EN[Math.floor(k / 9)]}`;
  if (k < 31) return lang ? WIND_YUE[k - 27] + '風' : `${WIND_EN[k - 27]} Wind`;
  return lang ? DRAGON_YUE[k - 31] : DRAGON_EN[k - 31];
}
export const windName = w => (yue ? WIND_YUE[w] : WIND_EN[w]);

// the hand names the referee gives (in English) and their Cantonese names
const HANDS = {
  'Self-drawn': '自摸', 'Concealed hand': '門前清', 'Win on a kong tile': '槓上開花', 'Last tile of the wall': '海底撈月',
  'Full flush': '清一色', 'Half flush': '混一色', 'Thirteen orphans': '十三么', 'All honors': '字一色', 'Seven pairs': '七對子',
  'All terminals': '清么九', 'Big four winds': '大四喜', 'Small four winds': '小四喜', 'Four concealed pungs': '四暗刻',
  'Big three dragons': '大三元', 'Small three dragons': '小三元', 'Red Dragon pung': '紅中', 'Green Dragon pung': '發財',
  'White Dragon pung': '白板', 'Seat wind': '門風', 'Prevailing wind': '圈風', 'All pungs': '對對糊', 'All chows': '平糊',
  'Chicken hand': '雞糊',
};
export const handName = n => (yue ? HANDS[n] || n : n);

// everything else on the Mahjong screens
const W = {
  mahjong: ['Mahjong!', '食糊！'],
  pung: ['Pung', '碰'], kong: ['Kong', '槓'], chow: ['Chow', '上'], pass: ['Pass', '唔要'],
  throw: ['Throw away', '打出'], tapTile: ['Tap a tile', '揀一隻牌'],
  yourTurn: ['Your turn', '到你'], skip: ['Skip', '跳過'],
  waitOthers: ['Waiting for the others…', '等緊其他人…'], waiting: ['Waiting…', '等緊…'],
  watching: ['Watching this game', '睇緊呢局'], yourScore: ['Your score', '你嘅分數'],
  canWin: ['You can win! Press Mahjong!', '你可以食糊！㩒「食糊」'],
  tapThrow: ['Your turn: tap a tile to throw it away', '到你喇：揀一隻牌打出去'],
  next: ['Next hand in a moment…', '準備下一鋪…'],
  wallEmpty: ['The wall is empty', '流局'], nobody: ['Nobody wins this hand', '呢鋪冇人食糊'],
  left: ['left', '剩'], tilesLeft: ['Tiles left in the wall', '牌牆仲剩幾多隻牌'],
  score: ['Score', '分數'], inHand: ['Tiles in hand', '手上幾多隻牌'], dealer: ['dealer', '莊家'],
  selfDrawn: ['self-drawn', '自摸'], faan: ['faan', '番'], decide: ['Time to decide', '仲有幾多時間'],
  justDrawn: ['just drawn', '啱啱摸到'],
};
export const t = key => (W[key] ? W[key][yue ? 1 : 0] : key);

// the sentences
export const S = {
  turnOf: name => (yue ? `到 ${name}` : `${name}'s turn`),
  thrown: (name, tile) => (yue ? `${name} 打咗${tile}，你要唔要？` : `${name} threw away ${tile}. Do you want it?`),
  anyone: (name, tile) => (yue ? `有冇人要 ${name} 嘅${tile}？` : `Does anyone want ${name}'s ${tile}?`),
  round: (w, n, of) => (yue ? `${WIND_YUE[w]}圈 · 第 ${n} 鋪（共 ${of} 鋪）` : `${WIND_EN[w]} round · Hand ${n} of ${of}`),
  smallest: n => (yue ? ` · 最少 ${n} 番` : ` · Smallest win ${n} faan`),
  winTitle: name => (yue ? `${name} 食糊！` : `${name} Mahjong!`),
  onDiscard: name => (yue ? `${name} 出銃` : `on ${name}'s discard`),
  seat: (w, dealer) => (yue ? `${WIND_YUE[w]}位${dealer ? '（莊家）' : ''}` : `${WIND_EN[w]} seat${dealer ? ' (dealer)' : ''}`),
};

// Pop-ups the referee sends (s.ann): it gives the kind of thing that happened, and each device says it in its
// own language.
export function annText(a) {
  const m = a.mj || {};
  if (!yue) return { sub: a.sub, text: a.text };
  const sub = { win: '食糊！', kong: '槓！', pung: '碰！', chow: '上！' }[m.w] || a.sub;
  const tile = m.k != null ? tileName(m.k) : '';
  const text = m.w === 'win' ? `${a.name} 食糊` : m.from ? `${a.name} 要咗 ${m.from} 嘅${tile}` : m.w === 'kong' ? `${a.name} 槓咗${tile}` : a.text;
  return { sub, text };
}

// The game's card in the lobby and its settings
export const LOBBY_YUE = {
  name: '麻雀', blurb: '香港規則，四個人玩：摸牌、打牌、碰、上、槓，四副牌加一對眼就食糊。',
  players: '4 個人玩',
  labels: { hands: '鋪數', min: '最少幾多番先可以食糊', claim: '碰牌時間' },
  options: {
    hands: { 4: '4 鋪（每人做一次莊）', 8: '8 鋪', 16: '16 鋪（東南西北四個圈）' },
    min: { 0: '唔限', 1: '1 番', 3: '3 番' },
    claim: { 5: '5 秒', 10: '10 秒', 20: '20 秒' },
  },
};
// the end of a game
export const overText = {
  wins: name => (yue ? `${name} 贏咗！` : `${name} wins!`),
  none: () => (yue ? '今次冇人贏' : 'No winner this time'),
  final: scores => (yue ? '最後分數：' + scores.map(([n, s]) => `${n} ${s}`).join('，') : null),
  ended: () => (yue ? '主持人結束咗呢局' : null),
};

/* ---------------- learning the game ----------------
   The Tutor (a switch on the table and in Settings, jg-mjtutor) suggests a tile to throw away and says why,
   says how close my hand is to winning, and gives advice when I could take someone's tile. "How to play" is a
   short illustrated guide; it opens by itself the first time this device sees a Mahjong game. */
let tutor = false;
try { tutor = JSON.parse(localStorage.getItem('jg-mjtutor') || 'false') === true; } catch { tutor = false; }
export const isTutor = () => tutor;
export function setTutor(on) { tutor = !!on; try { localStorage.setItem('jg-mjtutor', JSON.stringify(tutor)); } catch { /* private mode */ } }
export function firstLook() {
  try { if (localStorage.getItem('jg-mjseen')) return false; localStorage.setItem('jg-mjseen', '1'); } catch { return false; }
  return true;
}

const list = ks => ks.map(k => tileName(k)).join(yue ? '、' : ', ');
export const TUT = {
  label: () => (yue ? '教學' : 'Tutor'),
  howTo: () => (yue ? '點樣玩' : 'How to play'),
  win: () => (yue ? '呢隻牌令你食糊！㩒「食糊」。' : 'That tile completes your hand! Press Mahjong!'),
  discard: (tile, why) => (yue ? `建議打出${tile}：${why}` : `Try throwing away the ${tile}: ${why}`),
  whyLonely: () => (yue ? '佢同你其他牌都唔夾。' : "it doesn't go with any of your other tiles."),
  whyHonor: () => (yue ? '單一隻風牌或者三元牌好難用到。' : 'a single wind or dragon is hard to use.'),
  whyBest: () => (yue ? '留低其他牌，你最接近食糊。' : 'keeping the rest leaves you closest to a win.'),
  ready: waits => (yue ? `之後你就叫糊（差一隻）！等緊：${list(waits)}。` : `Then you're one tile from winning! Waiting for: ${list(waits)}.`),
  away: n => (yue ? `之後仲要再換 ${n} 隻好牌先叫糊。` : `After that you need ${n} more good tile${n === 1 ? '' : 's'} to be one away from winning.`),
  nowReady: waits => (yue ? `你叫緊糊！等緊：${list(waits)}。` : `You're one tile from winning! Waiting for: ${list(waits)}.`),
  nowAway: n => (yue ? `你仲要 ${n} 隻好牌先叫糊。` : `You need ${n} more good tile${n === 1 ? '' : 's'} to be one away from winning.`),
  claimWin: () => (yue ? '食得！㩒「食糊」。' : 'Take it, it wins! Press Mahjong!'),
  claimTake: what => (yue ? `建議${what}：會令你更接近食糊。` : `Take it with ${what}: it gets you closer to winning.`),
  claimPass: () => (yue ? '建議唔要：呢隻牌幫唔到你。打開咗嘅牌會令你少咗「門前清」。' : "Pass: it wouldn't help, and laying down sets loses the Concealed hand bonus."),
  turnOn: () => (yue ? '開啟教學' : 'Turn on the Tutor'),
  close: () => (yue ? '開始玩' : 'Got it'), next: () => (yue ? '下一頁' : 'Next'), back: () => (yue ? '上一頁' : 'Back'),
};

// The guide's pages: a title, a few sentences, and tiles to show (kinds 0-33; null leaves a gap)
const PAGES = [
  { en: ['The tiles', 'There are 136 tiles, four of each. Three suits numbered 1 to 9 (Dots, Bamboo and Characters), four Winds and three Dragons. The small number in the corner tells you a tile\'s value.'],
    yue: ['啲牌', '一共 136 隻牌，每款四隻。三門數字牌由 1 到 9（筒、索、萬），仲有東南西北四隻風牌同中發白三隻三元牌。角落嘅細數字話你知隻牌係幾多。'],
    tiles: [[0, 1, 2, 3, 4, 5, 6, 7, 8], [9, 10, 11, 12, 13, 14, 15, 16, 17], [18, 19, 20, 21, 22, 23, 24, 25, 26], [27, 28, 29, 30, null, 31, 32, 33]] },
  { en: ['How to win', 'Make 14 tiles into four sets and a pair. A set is a pung (three alike), a kong (four alike) or a chow (three in a row in one suit). Winds and dragons can\'t make chows.'],
    yue: ['點樣食糊', '用 14 隻牌砌成四副牌加一對眼。一副牌可以係碰（三隻一樣）、槓（四隻一樣）或者順子（同一門三隻連住）。風牌同三元牌唔可以做順子。'],
    tiles: [[0, 1, 2, null, 13, 13, 13, null, 24, 25, 26], [27, 27, 27, null, 31, 31]] },
  { en: ['Your turn', 'Each turn starts with a new tile from the wall (it sits a little apart, on the right). Then throw one tile away: tap it, then tap it again or press Throw away. If the new tile finishes your hand, press Mahjong!'],
    yue: ['到你', '每次到你，你會喺牌牆摸一隻新牌（放喺右邊少少隔開）。然後打出一隻：㩒一下揀牌，再㩒多一下或者㩒「打出」。如果新牌令你食糊，就㩒「食糊」！'] },
  { en: ['Taking a thrown tile', 'When someone throws a tile away, you have a few seconds to take it. Pung if you hold two alike, Kong with three alike, Chow to finish a run (only the next player may chow), or Mahjong! if it wins. A win beats a pung or kong, which beats a chow. Sets you take are laid face up.'],
    yue: ['攞人哋打出嘅牌', '有人打出一隻牌，你有幾秒時間決定要唔要。你有兩隻一樣可以碰，有三隻可以槓，下家可以上嚟砌順子，食得就㩒「食糊」。食糊大過碰同槓，碰同槓大過上。攞咗嘅牌會打開擺喺枱面。'],
    tiles: [[13, 13, null, 13], [3, 5, null, 4]] },
  { en: ['Kongs', 'Four alike is a kong, and you draw an extra tile from the back of the wall. On your turn you can make one from four in your hand, or add the fourth tile to a pung you already laid down.'],
    yue: ['槓', '四隻一樣就係槓，槓完要喺牌牆尾補摸一隻牌。到你嘅時候，手上有四隻一樣可以暗槓，或者將第四隻加落已經碰咗嘅牌度。'],
    tiles: [[32, 32, 32, 32]] },
  { en: ['Scoring', 'A winning hand scores faan: Self-drawn 1, Concealed hand 1, All chows 1, Dragon pung 1, your seat wind or the round wind 1, All pungs 3, Half flush (one suit and honors) 3, Seven pairs 4, Full flush (one suit only) 7, Thirteen orphans 13. A hand with none is a Chicken hand and still scores 1. After the last hand, the highest score wins.'],
    yue: ['計番', '食糊計番：自摸 1、門前清 1、平糊 1、三元牌刻子 1、門風或者圈風 1、對對糊 3、混一色 3、七對子 4、清一色 7、十三么 13。冇番嘅叫雞糊，都有 1 分。打完最後一鋪，分數最高嘅贏。'] },
  { en: ['Tips', 'Throw away lonely winds and dragons early, unless you have two of the same. Keep pairs and tiles that sit next to each other. Turn on the Tutor and it will suggest a tile, explain why, and tell you which tiles you are waiting for.'],
    yue: ['貼士', '單隻嘅風牌同三元牌早啲打出去，除非你有兩隻一樣。留低對子同連住嘅牌。開咗教學，佢會建議你打邊隻牌、解釋點解，仲會話你知等緊邊啲牌。'] },
];
export const pages = () => PAGES.map(p => ({ title: p[yue ? 'yue' : 'en'][0], text: p[yue ? 'yue' : 'en'][1], tiles: p.tiles || [] }));
export const claimWord = a => t(a);
