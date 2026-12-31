const MAX_ROWS = 6;
/** Rough proportions of a bold sign font: average letter width and row height, relative to the font size. */
const LETTER_WIDTH = 0.55;
const ROW_HEIGHT = 1.2;

function rowsWithin(words: string[], longest: number): string[] {
  const rows: string[] = [];
  for (const word of words) {
    const last = rows.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= longest) rows[rows.length - 1] = `${last} ${word}`;
    else rows.push(word);
  }
  return rows;
}

/** Breaks a line at spaces into at most `count` rows of similar length. */
export function breakIntoRows(line: string, count: number): string {
  const words = line.split(/\s+/).filter(Boolean);
  for (let longest = Math.max(...words.map((word) => word.length)); longest < line.length; longest += 1) {
    const rows = rowsWithin(words, longest);
    if (rows.length <= count) return rows.join('\n');
  }
  return line;
}

/** Breaks a line into the number of rows that lets it be drawn largest in the box. */
export function breakForBox(line: string, box: { w: number; h: number }): string {
  const letterSize = (text: string) => {
    const rows = text.split('\n');
    return Math.min(box.w / (Math.max(...rows.map((row) => row.length)) * LETTER_WIDTH), box.h / (rows.length * ROW_HEIGHT));
  };
  let best = line;
  for (let count = 2; count <= MAX_ROWS; count += 1) {
    const candidate = breakIntoRows(line, count);
    if (letterSize(candidate) > letterSize(best)) best = candidate;
  }
  return best;
}
