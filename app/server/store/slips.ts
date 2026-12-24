import { publicOrigin } from "./origin.ts"
import { publishedConfig, readState, type Tx } from "./state.ts"

/** Where the QR code of a slip leads, or null when this kind of slip has none or customers cannot reach the store. */
export async function slipAddress(tx: Tx, kind: "receipt" | "packing" | "any") {
  const origin = publicOrigin()
  if (!origin) return null
  const published = await publishedConfig(await readState(tx), tx), slips = published?.config.slips
  if (!slips || !(kind === "any" ? slips.receipt || slips.packing : slips[kind])) return null
  const link = slips.link ? await tx.storeLink.findUnique({ where: { code: slips.link } }) : null
  // An archived link still leads to the store, without being counted.
  if (!link || link.archivedAt) return origin + "/"
  return origin + link.path + (link.path.includes("?") ? "&" : "?") + "m=" + link.code
}
