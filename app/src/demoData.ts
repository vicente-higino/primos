import type { RestaurantOrder } from "./domain"

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

export const demoOrders: RestaurantOrder[] = [
  {
    id: "demo-1048",
    number: "1048",
    source: "iFood",
    customer: "Marina Costa",
    orderType: "Delivery",
    status: "preparing",
    createdAt: minutesAgo(8),
    promisedAt: minutesFromNow(14),
    total: 53,
    lines: [
      { id: "1048-a", name: "Smash burger", quantity: 1, notes: "No onion", stations: ["Grill", "Packing"] },
      { id: "1048-b", name: "Fries", quantity: 1, stations: ["Fryer", "Packing"] },
      { id: "1048-c", name: "House lemonade", quantity: 1, stations: ["Drinks", "Packing"] },
    ],
  },
  {
    id: "demo-1049",
    number: "1049",
    source: "Counter",
    customer: "Table 6",
    orderType: "Dine in",
    status: "new",
    createdAt: minutesAgo(3),
    promisedAt: minutesFromNow(12),
    total: 42,
    lines: [{ id: "1049-a", name: "Cheeseburger combo", quantity: 1, stations: ["Grill", "Fryer", "Drinks", "Packing"] }],
  },
  {
    id: "demo-1050",
    number: "1050",
    source: "WhatsApp",
    customer: "Rafael Lima",
    orderType: "Pickup",
    status: "ready",
    createdAt: minutesAgo(16),
    promisedAt: minutesAgo(2),
    total: 41,
    lines: [
      { id: "1050-a", name: "Chicken sandwich", quantity: 1, stations: ["Fryer", "Packing"] },
      { id: "1050-b", name: "Fries", quantity: 1, stations: ["Fryer", "Packing"] },
    ],
  },
  {
    id: "demo-1051",
    number: "1051",
    source: "Kiosk",
    customer: "Walk-in",
    orderType: "Dine in",
    status: "preparing",
    createdAt: minutesAgo(5),
    promisedAt: minutesFromNow(9),
    total: 41,
    lines: [{ id: "1051-a", name: "Chicken sandwich", quantity: 1, stations: ["Fryer", "Packing"] }, { id: "1051-b", name: "House lemonade", quantity: 1, stations: ["Drinks", "Packing"] }],
  },
]
