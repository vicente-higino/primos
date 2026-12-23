/** (21) 99999-0000, also while it is typed. */
export const phoneText = (value: string) => { const d = value.replace(/\D/g, "").slice(0, 11); return d.length <= 2 ? d : `(${d.slice(0, 2)}) ` + (d.length <= 6 ? d.slice(2) : d.length <= 10 ? d.slice(2, 6) + "-" + d.slice(6) : d.slice(2, 7) + "-" + d.slice(7)) }
