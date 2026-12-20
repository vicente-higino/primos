import type { Group } from "./catalog.ts"

/** Ordinary groups still share limits. A quantity group never takes or replaces a sibling's serving size or fee. */
export function linkedRules(source: Group, target: Group, switching = false) {
  const local = !source.halves && !target.halves && (switching || source.extraPrice !== undefined || target.extraPrice !== undefined)
  const { min, max, extraPrice, defaultLabel } = local ? target : source
  const id = local && defaultLabel ? target.options.find(o => o.label === defaultLabel)?.id : undefined
  const updated = id ? source.options.find(o => o.id === id)?.label : defaultLabel
  return { min, max, extraPrice, defaultLabel: (max ?? 1) === 1 ? updated : undefined }
}
