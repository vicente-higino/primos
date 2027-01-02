import { useState, type FormEvent } from "react"
import { ApiError, request } from "../api"
import { Dialog, Submit } from "../financial/parts"
import { useLive } from "../live"
import { ChoiceGroup, Field } from "../ui"
import { exampleLimit, mistakeKinds, type MistakeKind } from "./model"

/** What a manager says the agent did wrong here, also when it left no correction behind, such as a question for nothing. */
export default function WhatsappMistake({ chatId, close, done }: { chatId: number; close: () => void; done: () => void }) {
  const { online } = useLive(), [kind, setKind] = useState<MistakeKind | "">(""), [example, setExample] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("")
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!kind || busy) return
    setBusy(true); setError("")
    try {
      await request("/api/whatsapp/mistake", { method: "POST", body: JSON.stringify({ chatId, kind, example: example.trim() }), signal: AbortSignal.timeout(20_000) })
      done()
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Tente de novo.") }
    finally { setBusy(false) }
  }
  return <Dialog title="O que o atendente errou?" busy={busy} close={close}>
    <form onSubmit={save} className="grid gap-3">
      <ChoiceGroup label="Tipo de erro" options={Object.entries(mistakeKinds) as [MistakeKind, string][]} value={kind} change={setKind} />
      <Field label="O que o cliente escreveu (opcional)" hint="Uma mensagem por linha, sem nome, telefone ou endereço." value={example} multiline maxRows={12} input={{ maxLength: exampleLimit }} onChange={event => setExample(event.target.value)} />
      <Submit busy={busy} disabled={!online || !kind} error={error} back={close}>Anotar erro</Submit>
    </form>
  </Dialog>
}
