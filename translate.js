// Uses Google Translate's free, unofficial endpoint: no API key, but it can be rate limited or change.
async function toEnglish(text) {
  const input = text.replace(/https?:\/\/\S+/g, ' link ').replace(/<a?:(\w+):\d+>/g, ' $1 ').trim();
  if (!/\p{L}/u.test(input)) return text; // only numbers or symbols
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q='
    + encodeURIComponent(input);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data[2] === 'en') return text;
    return data[0].map(part => part[0]).join('');
  } catch (err) {
    console.error('Translation failed:', err.message);
    return text;
  }
}

module.exports = { toEnglish };
