// Turns text into the kana "phonetic string" that AquesTalk reads.
const table = {};
const add = (prefix, kana, vowels = 'aiueo') =>
  [...vowels].forEach((v, i) => { table[prefix + v] = kana.split(' ')[i]; });
add('', 'あ い う え お');
add('k', 'か き く け こ'); add('s', 'さ し す せ そ'); add('t', 'た てぃ とぅ て と');
add('n', 'な に ぬ ね の'); add('h', 'は ひ ふ へ ほ'); add('m', 'ま み む め も');
add('r', 'ら り る れ ろ'); add('g', 'が ぎ ぐ げ ご'); add('z', 'ざ じ ず ぜ ぞ');
add('d', 'だ でぃ どぅ で ど'); add('b', 'ば び ぶ べ ぼ'); add('p', 'ぱ ぴ ぷ ぺ ぽ');
add('y', 'や い ゆ いぇ よ'); add('w', 'わ うぃ う うぇ を'); add('j', 'じゃ じ じゅ じぇ じょ');
add('f', 'ふぁ ふぃ ふ ふぇ ふぉ'); add('sh', 'しゃ し しゅ しぇ しょ');
add('ch', 'ちゃ ち ちゅ ちぇ ちょ'); add('ts', 'つぁ つぃ つ つぇ つぉ');
for (const [c, k] of Object.entries({ k: 'き', n: 'に', h: 'ひ', m: 'み', r: 'り', g: 'ぎ', b: 'び', p: 'ぴ' })) {
  add(`${c}y`, `${k}ゃ ${k}ぃ ${k}ゅ ${k}ぇ ${k}ょ`);
}
table.ti = 'ち'; table.tu = 'つ'; table.si = 'し';

// Also used for English words, which come out with a Japanese accent
function romajiToKana(word) {
  const w = word.toLowerCase()
    .replace(/th/g, 's').replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/l/g, 'r').replace(/v/g, 'b')
    .replace(/c(?!h)/g, 'k').replace(/q/g, 'k').replace(/x/g, 'kus').replace(/'/g, '');
  let out = '';
  for (let i = 0; i < w.length;) {
    const size = [3, 2, 1].find(n => table[w.slice(i, i + n)] && i + n <= w.length);
    if (size) { out += table[w.slice(i, i + size)]; i += size; continue; }
    const c = w[i];
    if (c === 'n' || (c === 'm' && /[bp]/.test(w[i + 1] ?? ''))) out += 'ん';
    else if (c === w[i + 1]) out += 'っ'; // double consonant
    else out += table[c + ('td'.includes(c) ? 'o' : 'u')] ?? (c === 'y' ? 'い' : '');
    i++;
  }
  return out;
}

const KANJI = /[\u3400-\u9fff々]/;
const LONG = { ā: 'aa', ī: 'ii', ū: 'uu', ē: 'ee', ō: 'ou' };

// There is no kanji dictionary, so ask Google how the sentence is read
async function readKanji(text) {
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=en&dt=t&dt=rm&q='
    + encodeURIComponent(text);
  const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data[0].map(part => part[3] ?? '').join(' ').trim() || text;
}

async function toKoe(text) {
  let input = text.normalize('NFKC');
  if (KANJI.test(input)) {
    input = await readKanji(input).catch(err => {
      console.error('Could not read kanji:', err.message);
      return input;
    });
  }
  return input.toLowerCase()
    .replace(/[āīūēō]/g, v => LONG[v])
    .replace(/[a-z']+/g, romajiToKana)
    .replace(/(\d{1,15})/g, '<$1>')
    .replace(/[!.。]+/g, '。').replace(/[?？]+/g, '？').replace(/[,、\s]+/g, '、')
    .replace(/[^ぁ-ゖァ-ヶー、。？<>\d]/g, '')
    .replace(/っ+(?=[、。？]|$)/g, '')
    .replace(/<(\d+)>/g, '<NUMK VAL=$1>')
    .replace(/^[、。？ー]+/, '')
    .replace(/([、。？])[、。？]+/g, '$1');
}

module.exports = { toKoe };
