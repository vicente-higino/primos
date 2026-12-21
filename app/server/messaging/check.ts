import "dotenv/config"
import { checkConnection } from "../http/actionConnect.ts"

try {
  await checkConnection(process.env)
  console.log("Chave, conta e perfil conferidos. Verifique a autorização e a coexistência no painel da Meta.")
} catch {
  console.error("Não foi possível verificar a conta e o perfil na Action Connect.")
  process.exitCode = 1
}
