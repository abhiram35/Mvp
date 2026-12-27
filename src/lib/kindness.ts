// The kindness nudge: before a post, reply, comment or message goes out, a quick on-device check
// for text that is likely to come across as rude. It never blocks anything (the server's
// blocked_content rule does that); it only asks "Edit or post anyway?". Pure, unit-tested.
import { BUNDLED_WORDS, createMasker } from './textFilter';

const maskSwears = createMasker(BUNDLED_WORDS);

// "you('re| are)? <insult>", in English and Hinglish, aimed at a person.
const AT_YOU = String.raw`(?:you|u|ur|youre|you're|you are|ure|tum|tu|tera|teri|tere|bro you|ye banda)`;
const INSULT = String.raw`(?:trash|garbage|noob|nub|newbie|idiot|stupid|dumb|loser|bot|useless|clown|pathetic|worst|braindead|brain dead|retard(?:ed)?|moron|dog|kutta|kutte|bakwas|bekaar|bekar|nalla|nalayak|pagal|gadha|ghatiya|chapri|toxic)`;
const DIRECT = new RegExp(String.raw`\b${AT_YOU}\b(?:\s+\w+){0,3}?\s+(?:a\s+|an\s+|such\s+a\s+|so\s+|sach\s+mein\s+)?${INSULT}\b`, 'i');
// Phrases that are harsh on their own.
const PHRASES = /\b(uninstall(?: the game| it)?|go die|kys|kill (?:your)?self|get a life|shut up|nobody asked|cry about it|git gud|skill issue|ez noob|delete (?:the )?game|teri maa|tera baap|bhaag ja|nikal (?:ja|yaha se))\b/i;

/** True when the text is likely to read as rude: a swear word, an insult aimed at someone, or a harsh phrase. */
export function isHarsh(text: string | null | undefined): boolean {
  const value = (text ?? '').trim();
  if (value.length < 2) return false;
  return maskSwears(value) !== value || DIRECT.test(value) || PHRASES.test(value);
}
