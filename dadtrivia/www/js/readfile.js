// Reading the host's questions file: plain text (.txt) or a Word document (.docx). Gives back text, one line per question.
// A .docx is a zip with the words in word/document.xml, so it's opened right here in the browser: no library, nothing uploaded.

export async function readQuestionsFile(file) {
  const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4B) return docxText(buf);                         // "PK": a zip, so .docx
  if (b[0] === 0xD0 && b[1] === 0xCF && b[2] === 0x11 && b[3] === 0xE0)
    throw new Error('That is an older Word file (.doc). In Word, use Save As and pick Word Document (.docx), then open that one.');
  const start = String.fromCharCode(...b.subarray(0, 5));
  if (start === '%PDF-' || start === '{\\rtf') throw new Error('That kind of file won\'t work. Use a text file (.txt) or a Word document (.docx).');
  return plainText(b);
}

function plainText(b) {
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch {
    // an older encoding: Mac (TextEdit, Word for Mac) or Windows? They keep curly quotes and odd spaces in different places,
    // and only old Mac files end lines with a lone CR. The right one keeps ' and é right.
    let mac = 0, win = 0;
    b.forEach((c, i) => {
      if (c === 13) { if (b[i + 1] === 10) win++; else mac++; } else if ((c >= 0xD0 && c <= 0xD5) || c === 0xCA) mac++; else if ((c >= 0x91 && c <= 0x97) || c === 0xA0) win++;
    });
    return new TextDecoder(mac > win ? 'macintosh' : 'windows-1252').decode(b);
  }
}

const BAD = 'Couldn\'t read that file. Use a text file (.txt) or a Word document (.docx).';

async function docxText(buf) {
  let xml;
  try { xml = await unzipOne(buf, 'word/document.xml'); } catch (e) { console.warn(e); throw new Error(BAD); }
  if (xml == null) throw new Error(BAD);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(BAD);
  const lines = [];
  const walk = (el, line) => {
    for (const n of el.children) {
      const t = n.localName;
      if (t === 'Fallback' || t === 'del' || t === 'moveFrom') continue;            // second copies, and tracked deletions
      if (t === 'p') { const own = { s: '' }; lines.push(own); walk(n, own); }
      else if (t === 't' && line) line.s += n.textContent;
      else if (t === 'tab' && line && el.localName === 'r') line.s += ' ';
      else if ((t === 'br' || t === 'cr') && line) line.s += '\n';                  // Shift+Enter starts a new line too
      else if (t === 'noBreakHyphen' && line) line.s += '-';
      else walk(n, line);
    }
  };
  walk(doc.documentElement, null);
  return lines.map(l => l.s).join('\n');
}

// Pull one file out of a zip, using the list of files at its end.
async function unzipOne(buf, name) {
  const v = new DataView(buf), b = new Uint8Array(buf), td = new TextDecoder();
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  let at = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('bad zip list');
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nl = v.getUint16(at + 28, true);
    if (td.decode(b.subarray(at + 46, at + 46 + nl)) === name) {
      const h = v.getUint32(at + 42, true), from = h + 30 + v.getUint16(h + 26, true) + v.getUint16(h + 28, true);
      const data = b.subarray(from, from + size);
      if (how === 0) return td.decode(data);
      return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    at += 46 + nl + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return null;
}
