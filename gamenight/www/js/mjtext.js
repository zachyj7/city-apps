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
