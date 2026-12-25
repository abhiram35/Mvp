import { BUNDLED_WORDS, createMasker } from '../textFilter';

const mask = createMasker(BUNDLED_WORDS);

describe('language filter', () => {
  it('keeps the first letter and stars the rest', () => {
    expect(mask('that was shit')).toBe('that was s***');
    expect(mask('Fuck, what a clutch!')).toBe('F***, what a clutch!');
    expect(mask('WTF bro')).toBe('W** bro');
  });

  it('sees through case, leetspeak and stretched letters', () => {
    expect(mask('SHIT sh1t $hit sh!t')).toBe('S*** s*** $*** s***');
    expect(mask('a$$ @ss')).toBe('a** @**');
    expect(mask('fuuuuck shiiit')).toBe('f****** s*****');
    expect(mask('b1tches')).toBe('b******');
  });

  it('leaves punctuation and mentions around a word alone', () => {
    expect(mask('shit!!')).toBe('s***!!');
    expect(mask('@bitch (crap)')).toBe('@b**** (c***)');
    expect(mask('xX_shit_Xx')).toBe('xX_s***_Xx');
  });

  it('masks Hindi and Hinglish mild abuse', () => {
    expect(mask('abe chutiya')).toBe('abe c******');
    expect(mask('तू चूतिया है')).toBe('तू चू** है');
    expect(mask('साला नहीं, हरामी!')).toBe('साला नहीं, ह**!');
    expect(mask('saale kamine')).toBe('s**** k*****');
  });

  it('never touches words that only contain or resemble one', () => {
    const clean = [
      'class assassin Scunthorpe',
      'as a bass player in Arsenal',
      'Dickens wrote about peacocks',
      'shitake shot sheet hello',
      'my Galaxy A55 and RTX 4555, 455 kills',
      'pass the salad, sala',
      'gg wp!!! $$$ 100%',
      'passage cocktail analysis grass',
    ];
    for (const text of clean) expect(mask(text)).toBe(text);
  });

  it('uses the list it is given', () => {
    const custom = createMasker(['noob']);
    expect(custom('n00b shit')).toBe('n*** shit');
  });
});
