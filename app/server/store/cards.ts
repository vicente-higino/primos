// Whether cards can be paid now, kept apart from the settings so that work inside a transaction can ask. charges.ts keeps it
// current, every few seconds and whenever it reads the settings.
let ready = false
export const cardsReady = () => ready
export const setCardsReady = (value: boolean) => { ready = value }
