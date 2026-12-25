// Masks mild swear words on display ("s***"). Whole words only, so "class", "assassin" and
// "Scunthorpe" are never touched; tolerant of case, leetspeak and stretched letters. Severe slurs
// are not handled here: the server refuses those for everyone ('blocked_content').

/** Used until get_filter_words() has answered once on this phone. */
export const BUNDLED_WORDS: readonly string[] = [
  'fuck', 'fucks', 'fucked', 'fucker', 'fuckers', 'fucking', 'fuk', 'fck', 'fking', 'fkn', 'motherfucker', 'motherfucking',
  'wtf', 'stfu', 'gtfo', 'shit', 'shits', 'shitty', 'bullshit', 'bitch', 'bitches', 'bitching', 'ass', 'asses', 'asshole',
  'arse', 'arsehole', 'bastard', 'dick', 'dickhead', 'prick', 'piss', 'pissed', 'crap', 'cunt', 'slut', 'whore', 'wanker',
  'douche', 'douchebag',
  // Hindi / Hinglish mild abuse
  'chutiya', 'chutiye', 'chutiyapa', 'madarchod', 'maderchod', 'behenchod', 'bhenchod', 'bsdk', 'bhosdi', 'bhosdike',
  'bhosadike', 'gandu', 'gaandu', 'gaand', 'harami', 'haramkhor', 'kamina', 'kamine', 'saala', 'saale', 'randi', 'lodu',
  'lawda', 'lavde', 'chod', 'chodu', 'mkc', 'bkl', 'tatti',
  'चूतिया', 'चूतिये', 'चुतिया', 'मादरचोद', 'बहनचोद', 'भेनचोद', 'भोसड़ी', 'भोसड़ीके', 'गांडू', 'गाँडू', 'गांड',
  'हरामी', 'हरामखोर', 'कमीना', 'कमीने', 'रंडी', 'लौड़ा', 'लौड़े',
];

/** Letters, digits, leet symbols and Devanagari (without the danda punctuation). `_` splits words. */
const TOKEN = /[A-Za-z0-9@$!\u00C0-\u024F\u0900-\u0963\u0971-\u097F\u200C\u200D]+/g;
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's', '!': 'i' };
/** Devanagari signs that attach to the letter before them. */
const MARKS = /[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963\u200C\u200D]/;

/** Lower case, accents, nukta and joiners removed, leetspeak read as letters. */
function normalise(word: string): string {
  const base = word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u093C\u200C\u200D]/g, '');
  const letters = base.replace(/[^a-z\u0900-\u097F]/g, '').length;
  if (!letters) return ''; // "455", "$$$"
  // Digits count as letters only inside a real word ("sh1t"), not in model names ("A55").
  const digitsToo = letters >= 2;
  return base.replace(/[0134578@$!]/g, (c) => (/\d/.test(c) && !digitsToo ? c : (LEET[c] as string)));
}

/** "fuuck" → letters "fuck", lengths [1,2,1,1]. */
function runs(word: string): { letters: string; lengths: number[] } {
  let letters = '';
  const lengths: number[] = [];
  for (const c of word) {
    if (letters.endsWith(c)) lengths[lengths.length - 1]! += 1;
    else {
      letters += c;
      lengths.push(1);
    }
  }
  return { letters, lengths };
}

/** "shit" → "s***", "चूतिया" → "चू**". */
function mask(word: string): string {
  const chars = Array.from(word);
  let head = 1;
  while (head < chars.length && MARKS.test(chars[head]!)) head++;
  const rest = chars.slice(head).filter((c) => !MARKS.test(c)).length;
  return chars.slice(0, head).join('') + '*'.repeat(rest);
}

export function createMasker(words: readonly string[]): (text: string) => string {
  const index = new Map<string, number[][]>();
  for (const word of words) {
    const key = normalise(word.trim());
    if (key.length < 2) continue;
    const { letters, lengths } = runs(key);
    index.set(letters, [...(index.get(letters) ?? []), lengths]);
  }

  // A word matches when it has the same letters, each stretched at least as far: "asss" matches
  // "ass", but "as" does not.
  const listed = (word: string): boolean => {
    const { letters, lengths } = runs(word);
    return !!index.get(letters)?.some((min) => min.every((n, i) => lengths[i]! >= n));
  };
  const isBad = (token: string): boolean => {
    const word = normalise(token);
    if (!word) return false;
    return listed(word) || (word.length >= 5 && word.endsWith('s') && listed(word.slice(0, -1)));
  };

  return (text) =>
    text.replace(TOKEN, (token) => {
      // "shit!" and "@name": punctuation around a word is not part of it.
      const [, before = '', core = '', after = ''] = /^([!@]*)(.*?)(!*)$/.exec(token) ?? [];
      if (core && isBad(core)) return before + mask(core) + after;
      return isBad(token) ? mask(token) : token;
    });
}
