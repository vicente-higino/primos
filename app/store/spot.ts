/** A place on the map. */
export type Spot = { lat: number; lng: number }
const six = (n: number) => Math.round(n * 1e6) / 1e6
export const round = ({ lat, lng }: Spot): Spot => ({ lat: six(lat), lng: six(lng) })
export type MapProps = { point: Spot | null; start?: Spot; pick: (p: Spot) => void }
