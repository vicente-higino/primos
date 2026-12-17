import "dotenv/config"
import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "../generated/prisma/client.ts"

const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error("Set DATABASE_URL in app/.env before starting Primos.")
// Prisma sends offset-free UTC timestamps and reads timestamp components as UTC.
const adapter = new PrismaPg({ connectionString, options: "-c timezone=UTC", max: 8, connectionTimeoutMillis: 5000 })
export const db = new PrismaClient({ adapter, errorFormat: "minimal" })
