import type { Group } from "./catalog.ts"

export function allowsDefault({ min = 1, max = 1, extraPrice }: Pick<Group, "min" | "max" | "extraPrice">) {
  return max === 1 || (extraPrice !== undefined && min > 0)
}

/** Ordinary groups still share limits. A quantity group never takes or replaces a sibling's serving size or fee. */
export function linkedRules(source: Group, target: Group, switching = false) {
  const local = !source.halves && !target.halves && (switching || source.extraPrice !== undefined || target.extraPrice !== undefined)
  const { min, max, extraPrice, defaultLabel } = local ? target : source
  const id = local && defaultLabel ? target.options.find(o => o.label === defaultLabel)?.id : undefined
  const updated = id ? source.options.find(o => o.id === id)?.label : defaultLabel
  return { min, max, extraPrice, defaultLabel: allowsDefault({ min, max, extraPrice }) ? updated : undefined }
}
