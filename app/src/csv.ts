// CSV as Excel in Portuguese reads it: semicolons, decimal commas and a UTF-8 mark.
type Cell = string | number | null | undefined

function cell(value: Cell) {
  if (value === null || value === undefined) return ""
  if (typeof value === "number") return String(value).replace(".", ",")
  // A leading = + - or @ would run as a formula. The apostrophe keeps it as text. One already there gets another, so reading gives it back.
  const text = /^'*[=+\-@\t\r]/.test(value) ? "'" + value : value
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function toCsv(rows: Cell[][]) {
  return "\uFEFF" + rows.map(row => row.map(cell).join(";")).join("\r\n") + "\r\n"
}

/** Rows with the line each one starts on. Accepts semicolon, comma or tab, whichever the header uses most. */
export function parseCsv(source: string): { line: number; cells: string[] }[] {
  const text = source.replace(/^\uFEFF/, "")
  const header = text.split(/\r?\n/, 1)[0]
  const separator = [";", ",", "\t"].reduce((best, mark) => header.split(mark).length > header.split(best).length ? mark : best)
  const rows: { line: number; cells: string[] }[] = []
  let cells: string[] = [], value = "", quoted = false, line = 1, start = 1
  const endCell = () => { cells.push(value.trim().replace(/^'(?='*[=+\-@])/, "")); value = "" }
  const endRow = () => {
    endCell()
    if (cells.some(Boolean)) rows.push({ line: start, cells })
    cells = []
    start = line
  }
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === "\n") line++
    if (quoted) {
      if (char !== '"') value += char
      else if (text[i + 1] === '"') { value += '"'; i++ }
      else quoted = false
    } else if (char === '"' && !value.trim()) { quoted = true; value = "" }
    else if (char === separator) endCell()
    else if (char === "\n") endRow()
    else if (char !== "\r") value += char
  }
  if (value || cells.length) endRow()
  return rows
}
