const ONES = ('zero one two three four five six seven eight nine ten eleven twelve thirteen ' +
  'fourteen fifteen sixteen seventeen eighteen nineteen').split(' ');
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [100, 'hundred']];
const ORDINALS = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

function integer(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : '');
  const [size, name] = SCALES.find(([s]) => n >= s);
  return `${integer(Math.floor(n / size))} ${name}${n % size ? ` ${integer(n % size)}` : ''}`;
}

const digits = s => [...s].map(d => ONES[d]).join(' ');

// Very long numbers and ones like 007 are read digit by digit
const whole = s => (s.length > 15 || /^0\d/.test(s) ? digits(s) : integer(Number(s)));

function ordinal(words) {
  return words.replace(/\w+$/, last => ORDINALS[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`));
}

function numbersToWords(text) {
  return text.replace(
    /((?<![\w.])-)?(\$)?(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(\.\d+)?(st\b|nd\b|rd\b|th\b|%)?/gi,
    (match, minus, dollar, int, decimal, suffix) => {
      let out = whole(int.replace(/,/g, ''));
      if (suffix && suffix !== '%' && !decimal) out = ordinal(out);
      if (decimal) out += ` point ${digits(decimal.slice(1))}`;
      if (dollar) out += out === 'one' ? ' dollar' : ' dollars';
      if (suffix === '%') out += ' percent';
      return ` ${minus ? 'minus ' : ''}${out} `;
    },
  );
}

module.exports = { numbersToWords };
