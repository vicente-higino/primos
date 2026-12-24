// Kept apart from door.ts, which imports the orders that print the slips.
const site = { domain: "", open: false }
/** Told by the listener whenever it opens, closes or changes its name. */
export const setSite = (change: Partial<typeof site>) => { Object.assign(site, change) }
/** The address customers use, without reading the settings, for work inside a transaction. Empty while the store is not being served. */
export const publicOrigin = () => site.open && site.domain ? "https://" + site.domain : ""
