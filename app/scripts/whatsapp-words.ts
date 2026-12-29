// Lists the words customers use on WhatsApp that the agent does not know. Run from app: npm run conversas
// Put chats exported without media in app/data/conversas. Nothing is sent anywhere, and Git ignores the folder.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { MenuItem } from "../src/catalog.ts"
import { menuItems } from "../tests/whatsapp-menu.ts"
import { readChat, report, restaurantIn, tokens } from "./chatWords.ts"

// Nothing below needs the network, and this makes sure of it.
globalThis.fetch = () => { throw new Error("Esta ferramenta não usa a internet.") }
const root = fileURLToPath(new URL("../data/", import.meta.url)), folder = join(root, "conversas"), out = join(folder, "resultado")
const option = (name: string) => { const at = process.argv.indexOf("--" + name); return at > 0 ? process.argv[at + 1] : undefined }
mkdirSync(out, { recursive: true })
const files = readdirSync(folder).filter(f => /\.txt$/i.test(f)), zips = readdirSync(folder).filter(f => /\.zip$/i.test(f))
if (zips.length) console.log(`${zips.length} arquivos .zip foram ignorados. Extraia cada um e deixe só o .txt nesta pasta.`)
if (!files.length) { console.log(`Nenhuma conversa em ${folder}\nNo celular: abra a conversa → Mais → Exportar conversa → Sem mídia. Copie os arquivos .txt para essa pasta.`); process.exit() }
const chats = files.map(f => readChat(readFileSync(join(folder, f), "utf8"))).filter(c => c.length)
if (!chats.length) { console.log("Não reconheci o formato dos arquivos. Exporte de novo, sem mídia."); process.exit(1) }
const restaurant = option("restaurante") ?? restaurantIn(chats)
if (!restaurant || !chats.some(c => c.some(m => m.who === restaurant))) { console.log('Não descobri qual nome é o do restaurante. Rode: npm run conversas -- --restaurante "Nome como aparece nas conversas"'); process.exit(1) }

const map = join(root, "maps", "streets.json"), streets: { street: string; district: string; city: string }[] = existsSync(map) ? JSON.parse(readFileSync(map, "utf8")) : []
const places = new Set(streets.flatMap(s => tokens([s.street, s.district, s.city].join(" "))).filter(w => w.length > 2))
const items = menuItems.map((p, i) => ({ ...p, id: "p" + i })) as unknown as MenuItem[]
const found = report(chats, restaurant, items, places), pad = (n: number) => String(n).padStart(4)
const lines = found.words.map(w => `${w.word}\n   ${pad(w.customers)} clientes · ${w.times} vezes${w.off ? ` · ${w.off} para tirar` : ""}${w.add ? ` · ${w.add} para incluir` : ""}\n${w.near.map(n => "      " + n).join("\n")}\n   Significa: \n`)
writeFileSync(join(out, "palavras.txt"), `Palavras dos clientes que o atendente não conhece.\nSó aparecem as usadas por 3 clientes ou mais. Escreva o significado ao lado das que importam.\nConfira se não sobrou nome, telefone ou endereço antes de mostrar a alguém.\n\n${lines.join("\n")}`)
writeFileSync(join(out, "mensagens.txt"), `Pedidos de clientes, sem dados pessoais. [?] é uma palavra escondida.\nConfira antes de mostrar a alguém.\n\n${found.samples.join("\n")}\n`)
console.log(`${found.chats} conversas, ${found.messages} linhas de clientes. ${found.words.length} palavras para conferir, ${found.samples.length} mensagens de exemplo. ${found.dropped} palavras raras foram escondidas.\nResultado em ${out}`)
if (found.chats < 10) console.log("Com menos de 10 conversas aparecem poucas palavras. O ideal são 20 a 30.")
