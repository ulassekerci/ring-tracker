/**
 * A table as a command prints it, a line for each of its lines: every column as wide as its widest cell, with
 * two spaces between them. A column `toTheRight` names is set to the right, as counts are, and the others to
 * the left. The first line is the heading.
 */
export function tableLines(table: string[][], toTheRight: (column: number) => boolean): string[] {
  const widths = table[0]!.map((_, column) => Math.max(...table.map((line) => line[column]!.length)))
  const aligned = (cell: string, column: number) =>
    toTheRight(column) ? cell.padStart(widths[column]!) : cell.padEnd(widths[column]!)
  return table.map((line) => line.map(aligned).join('  ').trimEnd())
}

/** A count as it is printed: 903,221. */
export const figure = (count: number) => count.toLocaleString('en-US')
