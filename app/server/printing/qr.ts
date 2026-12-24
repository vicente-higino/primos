import encodeQR from "qr"

/** Rows of a QR code, "1" for black, with the white border it needs. Made here, without any outside service. */
export const qrRows = (text: string) => encodeQR(text, "raw", { ecc: "medium", border: 2 }).map(row => row.map(on => on ? "1" : "0").join(""))

/** The code as an ESC/POS image, centred, about 28 mm wide. An image prints on more models than the printers' own QR command. */
export function qrImage(text: string) {
  const rows = qrRows(text), scale = Math.max(3, Math.floor(224 / rows.length)), dots = rows.length * scale, width = Math.ceil(dots / 8)
  const image = Buffer.alloc(width * dots)
  for (let y = 0; y < dots; y++) for (let x = 0; x < dots; x++) if (rows[Math.floor(y / scale)][Math.floor(x / scale)] === "1") image[y * width + (x >> 3)] |= 128 >> (x & 7)
  return Buffer.concat([Buffer.from([27, 97, 1, 29, 118, 48, 0, width & 255, width >> 8, dots & 255, dots >> 8]), image, Buffer.from([27, 97, 0])])
}
