import "dotenv/config"
import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "../generated/prisma/client.ts"

const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error("Set DATABASE_URL in app/.env before starting Primos.")
// Prisma sends offset-free UTC timestamps and reads timestamp components as UTC.
const adapter = new PrismaPg({ connectionString, options: "-c timezone=UTC", max: 16, connectionTimeoutMillis: 8000 })
// Orders and payments wait in line for the stock and the drawer. With Prisma's own two seconds, a rush of eight people
// saving at once had some refused. The screens give up later than this, so whoever waits still gets the real answer.
export const db = new PrismaClient({ adapter, errorFormat: "minimal", transactionOptions: { maxWait: 8000, timeout: 10_000 } })
