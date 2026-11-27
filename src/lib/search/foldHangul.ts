/**
 * Hangul syllables and the hanja that gloss the same sound.
 *
 * "동同" is one syllable. A following run of hanja is dropped only when
 * its readings repeat the hangul just written ("오행五行"). Other hanja,
 * including Japanese titles, stay out of the folded key. Latin letters
 * are kept so an English title still matches.
 */

const HANJA_READING: Readonly<Record<string, string>> = {
  同: "동",
  沁: "심",
  源: "원",
  五: "오",
  行: "행",
};

const HANGUL = /[가-힣]/;

export function hanjaReading(ch: string): string | null {
  return HANJA_READING[ch] ?? null;
}

/** Compact key: hangul plus latin, with same-reading hanja glosses removed. */
export function foldSearchText(input: string): string {
  const chars = Array.from(input);
  let i = 0;
  let out = "";
  while (i < chars.length) {
    const ch = chars[i] ?? "";
    if (HANGUL.test(ch)) {
      let run = "";
      while (i < chars.length && HANGUL.test(chars[i] ?? "")) {
        run += chars[i];
        i += 1;
      }
      out += run;
      let readings = "";
      let k = i;
      while (k < chars.length) {
        const reading = hanjaReading(chars[k] ?? "");
        if (!reading) break;
        readings += reading;
        k += 1;
      }
      if (readings && readings === run) i = k;
      continue;
    }
    if (/[0-9A-Za-z]/.test(ch)) out += ch.toLowerCase();
    i += 1;
  }
  return out;
}

/** The folded query sits inside the folded fields. Short needles stay out. */
export function foldedTextMatches(
  query: string,
  fields: Array<string | null | undefined>,
): boolean {
  const needle = foldSearchText(query);
  if ([...needle].length < 2) return false;
  const hay = foldSearchText(
    fields
      .filter((field): field is string => typeof field === "string" && field.trim().length > 0)
      .join(" "),
  );
  return hay.includes(needle);
}
