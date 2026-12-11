// Your bag: up to two guns (take them at the armory, draw them anywhere) and the fish you've caught (sell them at the
// Tackle Shop).
import { G, S, save, RARITY } from './state.js';
import { fmt, esc, openPanel, closePanel } from './ui.js';
import { GUNS, drawGun, exitRange, R } from './range.js';
import { sfx } from './audio.js';

export function openInv() {
  const b = openPanel({ title: '🎒 Your bag', cls: 'inv' });
  const draw = () => {
    const guns = S.inv.guns, fish = S.inv.fish, total = fish.reduce((a, f) => a + f.val, 0);
    const slot = i => {
      const k = guns[i];
      if (!k) return `<div class="islot empty"><span>${i + 1}</span><b>Empty</b><small>Take a gun at the armory</small></div>`;
      const out = R.on && R.cur === k;
      return `<div class="islot"><span>${i + 1}</span><b>${GUNS[k].name}</b><small>${out ? 'In your hands' : `Press ${i + 1} to draw`}</small>
        ${out ? '<button class="sm" data-away>Put away</button>' : `<button class="sm gold" data-draw="${i}" ${G.mode === 'walk' ? '' : 'disabled'}>Draw</button>`}</div>`;
    };
    b.innerHTML = `<h3>Guns (${guns.length}/2)</h3><div class="islots">${slot(0)}${slot(1)}</div>
      <h3>Fish (${fish.length}) · worth ${fmt(total)}</h3>
      ${fish.length ? `<div class="list">${fish.slice().reverse().map(f => `<div class="item"><span class="tx"><b style="color:${RARITY[f.r]}">${esc(f.name)}</b><small>${f.r} · ${f.lb} lb</small></span><span class="pr">${fmt(f.val)}</span></div>`).join('')}</div>
        <p class="dim">Sell them at the Tackle Shop by the pier.</p>` : '<p class="dim">No fish yet. Catches go in here until you sell them at the Tackle Shop.</p>'}`;
    b.querySelectorAll('[data-draw]').forEach(x => x.onclick = () => { closePanel(); drawGun(+x.dataset.draw); });
    const a = b.querySelector('[data-away]'); if (a) a.onclick = () => { closePanel(); exitRange(); };
  };
  draw();
  sfx('click');
}
export { save };
