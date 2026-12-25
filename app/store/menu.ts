import { openWindow } from "../src/store/hours.ts"
import type { StoreItem } from "../src/store/model.ts"

export const servedNow = (item: StoreItem, now: number) => !item.hours?.length || !!openWindow({ periods: item.hours, special: [] }, now)
export const outOfStock = (item: StoreItem) => item.availability !== "active" || !!item.stockOut
