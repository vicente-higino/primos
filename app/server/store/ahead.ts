// What the payment provider can take now, kept apart from the settings so that work inside a transaction can ask. charges.ts
// keeps it current, every few seconds and whenever it reads the settings.
const ready = { cards: false, pix: false }
export const cardsReady = () => ready.cards, pixReady = () => ready.pix
export const setProvider = (value: typeof ready) => { Object.assign(ready, value) }
