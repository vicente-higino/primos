import type { Printer } from "../../generated/prisma/client.ts"

// Marks at the start of a line of PrintJob.content. Text typed by people never keeps control characters, see clean().
/** Largest letters, for what is read from afar. Bold when it does not fit. */
export const big = (text: string) => "\u0001" + text
export const strong = (text: string) => "\u0002" + text
/** A line across the paper. */
export const rule = "\u0003"
/** A label with its value at the right edge. */
export const pair = (label: string, value: string) => label + "\t" + value

/** Each letter of `styles` is one line of `text`: n normal, b bold, B largest. */
export type Slip = { text: string; styles: string }
type Paper = Pick<Printer, "width" | "large" | "spacing" | "copies"> & { target?: string }

/** Letters every ESC/POS printer has, whatever its code page. */
export function plain(text: string) {
  return text.replace(/(\d)(?=[¼-¾⅐-⅞])/g, "$1 ").normalize("NFKD").replace(/\p{M}/gu, "").replace(/⁄/g, "/")
    .replace(/[·•−‐-―]/g, "-").replace(/×/g, "x").replace(/°/g, "o").replace(/[‘’‚′]/g, "'").replace(/[“”„″«»]/g, '"').replace(/€/g, "EUR")
    .replace(/[^ -~\n]/g, "?")
}

/** Later lines start under the text of the first, so an item or a note reads as one block. */
function wrap(text: string, columns: number) {
  const lead = /^ *(\d+[x×] |OBS: )?/.exec(text)![0].length, hang = " ".repeat(Math.min(lead, Math.floor(columns / 3)))
  const lines: string[] = []
  let line = text
  while (line.length > columns) {
    const end = line.lastIndexOf(" ", columns)
    const cut = end < columns / 2 ? columns : end
    lines.push(line.slice(0, cut).trimEnd())
    line = hang + line.slice(cut).trimStart()
  }
  return [...lines, line]
}

/** The paper as it comes out, one slip for each copy. */
export function formatSlip(content: string, printer: Paper): Slip[] {
  const columns = (printer.width === 58 ? 32 : 48) / (printer.large ? 2 : 1)
  // Beside large letters the largest are one and a half times as wide, otherwise twice.
  const widest = Math.floor(columns / (printer.large ? 1.5 : 2))
  // Strip ESC/POS commands, control characters and bidirectional overrides from free text.
  const clean = (text: string) => {
    const safe = text.replace(/[\p{Cc}\p{Cf}\p{Zs}]/gu, " ").trimEnd()
    // Before measuring: "½" takes three columns as "1/2".
    return printer.target?.startsWith("tcp:") ? plain(safe) : safe
  }
  const lines: { text: string; style: string }[] = []
  let ruled = true
  for (const raw of content.normalize("NFC").split("\n")) {
    if (raw === rule) {
      if (!ruled) lines.push({ text: "-".repeat(columns), style: "n" })
      ruled = true
      continue
    }
    const mark = raw[0] === "\u0001" ? "B" : raw[0] === "\u0002" ? "b" : "n"
    const [label, ...rest] = (mark === "n" ? raw : raw.slice(1)).split("\t")
    const text = clean(label), value = clean(rest.join(" "))
    if (!text && !value) continue
    ruled = false
    const style = mark === "B" && (value || text.length > widest) ? "b" : mark
    const rows = wrap(text, columns), last = rows.at(-1)!
    if (value && last.length + 1 + value.length <= columns) rows[rows.length - 1] = last + value.padStart(columns - last.length)
    else if (value) rows.push(...wrap(value, columns).map(row => row.padStart(columns)))
    lines.push(...rows.map(row => ({ text: row, style })))
  }
  const spaced = lines.flatMap((line, i) => i && printer.spacing ? [{ text: "", style: "n" }, line] : [line])
  return Array.from({ length: printer.copies }, (_, i) => {
    const all = printer.copies > 1 ? [{ text: "VIA " + (i + 1) + "/" + printer.copies, style: "n" }, ...spaced] : spaced
    return { text: all.map(l => l.text).join("\n"), styles: all.map(l => l.style).join("") }
  })
}
