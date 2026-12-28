// Finding and reading lyrics. No page code in here, so it can be tested in Node.
(function (root) {
  'use strict';
  const API = 'https://lrclib.net/api/search?q=';

  // The 11-character video id from any common YouTube link (or a bare id).
  function videoId(text) {
    text = text.trim();
    const ok = s => (/^[\w-]{11}$/.test(s || '') ? s : null);
    if (ok(text)) return text;
    let u;
    try { u = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text); } catch (e) { return null; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    const parts = u.pathname.split('/').filter(Boolean);
    if (host === 'youtu.be') return ok(parts[0]);
    if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
    if (/^(embed|shorts|live|v)$/.test(parts[0])) return ok(parts[1]);
    return ok(u.searchParams.get('v'));
  }

  // "Adele - Hello (Official Music Video) [HD]" -> "Adele - Hello"
  function cleanTitle(t) {
    const junk = /official|video|audio|lyric|letra|karaoke|instrumental|backing track|sing.?along|visuali[sz]er|remaster|version|\b(hd|hq|4k|uhd|mv|m\/v|live|explicit|clean)\b/i;
    return t
      .replace(/[([{【][^)\]}】]*[)\]}】]/g, m => (junk.test(m) ? ' ' : m))
      .replace(/\s[|•].*$/, ' ')
      .replace(/[([]?\b(feat|ft|featuring)\b\.?[^)\]-]*[)\]]?/i, ' ')
      .replace(/(\s+(official|music|lyrics?|with|video|audio|karaoke|instrumental|version|hd|hq|4k))*\s+(official (music |lyrics? )?(video|audio)|(music|lyrics?) video|(with )?lyrics|karaoke( version)?|instrumental|hd|hq|4k)\s*$/i, ' ')
      .replace(/\s+/g, ' ').replace(/^[\s–—-]+|[\s–—-]+$/g, '');
  }

  function cleanChannel(c) {
    return c.replace(/\s+-\s+Topic$/i, '').replace(/VEVO$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  }

  // Search phrases to try, best first.
  function queries(title, channel) {
    const t = cleanTitle(title), c = cleanChannel(channel || '');
    const parts = t.split(/\s+[-–—:]\s+/);
    const out = parts.length > 1 ? [parts.join(' '), parts.slice(1).join(' ')] : [`${t} ${c}`, t];
    return [...new Set(out.map(s => s.replace(/["“”]/g, '').trim()).filter(Boolean))];
  }

  const words = s => (s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’]/g, '')
    .match(/[\p{L}\p{N}]+/gu) || [];
  function covered(a, b) { // share of a's words that are in b
    const set = new Set(b);
    return a.length ? a.filter(w => set.has(w)).length / a.length : 0;
  }

  // Results best first. `sure` means the song's name really is in the video's title.
  function rank(results, title, channel, duration) {
    const t = words(cleanTitle(title)), all = t.concat(words(cleanChannel(channel || '')));
    return results.filter(r => r.syncedLyrics || r.plainLyrics).map(r => {
      const track = words(cleanTitle(r.trackName || '')), artist = words(r.artistName);
      const inTitle = covered(track, t), by = covered(artist, all);
      const off = duration && r.duration ? Math.min(Math.abs(duration - r.duration) / 20, 1) : 0.5;
      return Object.assign({}, r, {
        score: 3 * inTitle + 2 * by + 2 * covered(t, track.concat(artist)) + (r.syncedLyrics ? 2.5 : 0) - 1.5 * off,
        sure: inTitle >= 0.7 && (by > 0 || covered(t, track) >= 0.7),
      });
    }).sort((a, b) => b.score - a.score);
  }

  async function search(q) {
    const res = await fetch(API + encodeURIComponent(q), { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('Lyrics search answered ' + res.status);
    return res.json();
  }

  async function find(title, channel, duration) {
    let best = [];
    for (const q of queries(title, channel)) {
      const found = rank(await search(q), title, channel, duration);
      if (found[0] && found[0].sure && found[0].syncedLyrics) return found;
      if (!best.length || (found[0] && found[0].sure && !best[0].sure)) best = found;
    }
    return best;
  }

  // Lyrics text -> { timed, lines: [{ t, text }] }. An empty timed line is a gap in the singing.
  function parse(text) {
    const timed = [], plain = [];
    let shift = 0;
    for (const raw of text.replace(/\r/g, '').split('\n')) {
      const tag = raw.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/i);
      if (tag) { shift = +tag[1] / 1000; continue; }
      if (/^\s*\[[a-z]+:.*\]\s*$/i.test(raw)) continue; // [ar:...] and the like
      const stamps = [];
      let rest = raw, m;
      while ((m = rest.match(/^\s*\[(\d+):(\d+(?:[.:]\d+)?)\]/))) {
        stamps.push(+m[1] * 60 + parseFloat(m[2].replace(':', '.')));
        rest = rest.slice(m[0].length);
      }
      rest = rest.replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').replace(/\s+/g, ' ').trim();
      if (stamps.length) for (const t of stamps) timed.push({ t, text: rest });
      else if (rest) plain.push({ t: null, text: rest });
    }
    if (!timed.length) return { timed: false, lines: plain };
    for (const l of timed) l.t = Math.max(0, l.t - shift);
    timed.sort((a, b) => a.t - b.t);
    return { timed: true, lines: timed };
  }

  // Last line that has started at time t, or -1.
  function lineAt(lines, t) {
    let i = -1;
    while (i + 1 < lines.length && lines[i + 1].t <= t) i++;
    return i;
  }

  root.Lyrics = { videoId, cleanTitle, queries, rank, search, find, parse, lineAt };
  if (typeof module !== 'undefined') module.exports = root.Lyrics;
})(typeof window !== 'undefined' ? window : globalThis);
