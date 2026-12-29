import { withoutCep, type AddressDraft } from "../addresses.ts"
import type { Point } from "../areas.ts"
import { sameAddress, type Address } from "../customers.ts"
import type { Delivery } from "../delivery.ts"
import type { ChatPlace, OrderPlace } from "./model.ts"

const cut = (text: string | undefined, size: number) => (text ?? "").trim().slice(0, size).trim()
const door = /^(\d+[\w-]*|s\/n|sem número)$/i

/** The parts of an address kept as one text: "Rua das Flores, 12, fundos, Centro · Cidade". What is not clear stays with the street or the complement. */
function partsOf(text: string): Omit<OrderPlace, "reference"> {
  const parts = withoutCep(text).split(",").map(p => p.trim()).filter(Boolean)
  const [district = "", city = ""] = parts.length > 1 && parts.at(-1)!.includes(" · ") ? parts.pop()!.split(" · ") : []
  const at = parts.findIndex((p, i) => i > 0 && door.test(p))
  return at < 0 ? { street: parts.join(", "), number: "", complement: "", district, city }
    : { street: parts.slice(0, at).join(", "), number: parts[at], complement: parts.slice(at + 1).join(", "), district, city }
}

type Known = { address: string; reference: string; draft?: AddressDraft; point?: Point | null; area?: string | null } & Partial<Pick<Address, "street" | "number" | "complement" | "district" | "city">>
/** A known address in the parts a chat uses. The parts somebody typed or found on the map win over the text. */
export function chatPlace(known: Known, label: string): ChatPlace {
  const { draft, address } = known, read = partsOf(address)
  const parts = draft?.match ? { ...draft.match, number: draft.number, complement: draft.extra }
    : known.street && known.number ? { street: known.street, number: known.number, complement: known.complement, district: known.district, city: known.city } : read
  return { label, address, point: known.point ?? null, area: known.area ?? null,
    place: { street: cut(parts.street, 90), number: cut(parts.number, 12), complement: cut(parts.complement, 60), district: cut(parts.district, 60), city: cut(parts.city, 60), reference: cut(known.reference, 120) } }
}
const pointOf = ({ latitude, longitude }: Pick<Delivery, "latitude" | "longitude">) => latitude != null && longitude != null ? { lat: latitude, lng: longitude } : null
export const deliveryPlace = (d: Pick<Delivery, "address" | "reference" | "draft" | "latitude" | "longitude" | "areaId">, label = "") => chatPlace({ address: d.address, reference: d.reference, draft: d.draft, point: pointOf(d), area: d.areaId }, label)

/** Where this customer may want it: the latest deliveries first, then the saved addresses not used lately. Each one once. */
export function chatPlaces(deliveries: { delivery: Parameters<typeof deliveryPlace>[0]; at: string }[], saved: Address[], most = 30): ChatPlace[] {
  const list: ChatPlace[] = [], known = (address: string) => list.some(p => sameAddress(p.address, address))
  for (const { delivery, at } of deliveries) {
    if (!delivery.address.trim() || known(delivery.address)) continue
    const kept = saved.find(a => sameAddress(a.address, delivery.address))
    const place = deliveryPlace(delivery, kept?.label || "Entrega · " + new Date(at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }))
    // What the team saved was checked: the delivery only fills in what is missing there.
    list.push(kept ? { ...place, point: kept.point ?? place.point, place: { ...place.place, reference: cut(kept.reference, 120) || place.place.reference } } : place)
  }
  for (const a of saved) if (!known(a.address)) list.push(chatPlace({ ...a, area: a.areaId }, a.label))
  return list.slice(0, most)
}
