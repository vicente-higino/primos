import { useState } from "react"
import Button from "@mui/material/Button"
import { ApiError, request } from "./api"
import { usePayments } from "./usePayments"
import type { CartPreview, CheckoutIntent } from "./guide"
import { money } from "./ticketLabels"
import type { Menu } from "./catalog"
import { suggestItems, type Proposal } from "./messageSuggestions"
import type { Draft } from "./recipes"
import { actionLine, reviewContent } from "./styles"
import { ChoiceGroup, Modal, Stepper } from "./ui"

export type AssistSource = { id: number; body: string; voice: boolean }
type Analysis = {
  checkout?: CheckoutIntent
  preview?: CartPreview
  proposal: Proposal
  action: "checkout" | "suggest" | "clarify" | "handoff"
  audioSeconds: number
  context?: string
  budget: { total: number; limit: number; microUsd: number; repeated: boolean }
}
const usd = (micro: number) => "US$ " + (micro / 1e6).toFixed(6).replace(".", ",")
const labels = { checkout: "Finalização", suggest: "Sugestão", clarify: "Pedir detalhes", handoff: "Atendimento humano" }

type Props = {
  checkout: (intent: CheckoutIntent) => void
  canRecover: boolean
  applyAi: (data: object) => Promise<boolean>
  alreadyApplied: boolean
  saveError: string
  conversationId: string
  version: number
  source: AssistSource
  menu: Menu
  disabled: boolean
  existing: number
  canAsk: boolean
  close: () => void
  transfer: () => Promise<boolean>
  ask: (question: string) => void
  addLines: (lines: Draft[]) => void
  newId: () => string
}

export default function MessageAssist({ canRecover, checkout, applyAi, alreadyApplied, saveError, conversationId, version, source, menu, existing, disabled, canAsk, close, transfer, ask, addLines, newId }: Props) {
  const { methodName } = usePayments()
  const [proposal, setProposal] = useState<Proposal>()
  const [analysis, setAnalysis] = useState<Analysis>()
  const [busy, setBusy] = useState(false)
  const [scenario, simulateFailure] = useState<"normal" | "timeout" | "limited">("normal")
  const [failure, setFailure] = useState("")
  const [attempted, attempt] = useState(false)
  const command = { conversationId, version, messageId: source.id, menuVersion: menu.version,
    stockVersion: menu.stockVersion, consent: true }
  async function simulate() {
    setBusy(true)
    setFailure("")
    try {
      const result = await request<Analysis | { paused: string }>("/api/messaging/ai", {
        method: "POST", body: JSON.stringify({ ...command, failure: scenario === "normal" ? undefined : scenario }),
      })
      if ("paused" in result) { close(); return }
      setAnalysis(result)
      setProposal(result.proposal)
    } catch (error) {
      setFailure(error instanceof ApiError ? error.message : "Simulação indisponível. Use a análise no navegador.")
    } finally {
      setBusy(false)
    }
  }
  const intent = analysis?.checkout
  const [checked, check] = useState(false)
  const rows = analysis ? [] : proposal?.rows ?? []
  const chosen = rows.filter(row => row.selected && row.selected !== "skip")
  const unresolved = rows.some(row => !row.selected)
  const over = existing + chosen.length > 100
  function apply() {
    addLines(chosen.map(row => {
      const { id, name, changes } = row.options.find(option => option.id === row.selected)!
      return { id: newId(), productId: id, name, changes, quantity: row.quantity }
    }))
  }
  return <Modal aria-labelledby="assist-title" onCancel={close}>
    <div className={reviewContent}>
      <div className={actionLine}>
        <h2 className="text-xl font-bold" id="assist-title">{source.voice ? "Transcrição fictícia" : "Mensagem do cliente"}</h2>
        <Button onClick={close}>Fechar</Button>
      </div>
      <blockquote className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg bg-canvas p-3" tabIndex={0}>{source.body}</blockquote>
      {!proposal ? <>
        <p>O cliente autoriza comparar só esta mensagem com o cardápio local?</p>
        <p className="text-sm text-muted">Simulação no navegador. A mensagem fica no histórico. Fechar descarta as sugestões. Nenhum áudio é gravado.</p>
        <div className={actionLine}>
          <Button onClick={close}>Recusar</Button>
          <Button variant="contained" disabled={disabled || busy} onClick={() => setProposal(suggestItems(source.body, menu.items))}>
            Autorizar e analisar
          </Button>
        </div>
        <p className="border-t border-rule pt-3">A simulação local consulta o rascunho e pode usar o texto anterior do cliente. Confira as mudanças antes de salvar.</p>
        {canRecover && !alreadyApplied && <details>
          <summary className="min-h-12 cursor-pointer py-3">Simular falha de IA</summary>
          <ChoiceGroup label="Resposta simulada" disabled={busy} value={scenario} change={simulateFailure}
            options={[["normal", "Normal"], ["timeout", "Sem resposta"], ["limited", "Limite de solicitações"]]} />
        </details>}
        {alreadyApplied && <p role="status">Mensagem já aplicada ao rascunho.</p>}
        <Button variant="outlined" disabled={disabled || busy || alreadyApplied} onClick={simulate}>
          {busy ? "Analisando…" : "Autorizar e simular OpenAI"}
        </Button>
        {failure && <p role="alert">{failure}</p>}
      </> : <>
        {analysis && <div className="grid gap-1 text-sm">
          <strong>OpenAI · Simulação local · {labels[analysis.action]}</strong>
          {analysis.context && <p>Item anterior usado · {analysis.context}</p>}
          {!!analysis.audioSeconds && <p>Áudio fictício · cerca de {analysis.audioSeconds} s</p>}
          <p>Estimativa sem cobrança · {usd(analysis.budget.microUsd)}{analysis.budget.repeated && " (já registrada)"}</p>
          <p>Mês · {usd(analysis.budget.total)} de {usd(analysis.budget.limit)}</p>
        </div>}
        {intent ? <>
          <strong>Confira no pedido guiado</strong>
          {intent.repeat && <p>{existing ? "Já há itens no rascunho. Confira com o cliente antes de repetir." :
            "Repita os itens após conferir a identidade e os preços atuais."}</p>}
          {intent.type && <p>{intent.type === "Pickup" ? "Retirada" : "Entrega"}{intent.saved && " · confirmar endereço salvo"}</p>}
          {intent.address && <p>{intent.address}</p>}
          {intent.method && <p>Pagamento · {methodName(intent.method)}</p>}
          <Button variant="contained" disabled={disabled || (intent.repeat && !!existing)}
            onClick={() => checkout(intent)}>Revisar no pedido guiado</Button>
        </> : analysis?.preview ? <>
          <strong role="status">Confira as alterações no rascunho</strong>
          {analysis.preview.changes.map((line, index) => <div key={index} className="border-t border-rule pt-2">
            <div className="flex flex-wrap justify-between gap-2 font-bold">
              <span>{line.name}</span>
              <span>{line.before} → {line.after || "Remover"}</span>
            </div>
            {line.details.map(detail => <p className="text-sm" key={detail}>{detail}</p>)}
          </div>)}
          <p>Subtotal dos itens · {money(analysis.preview.before)} → {money(analysis.preview.after)}</p>
          <Button variant="contained" disabled={disabled} onClick={async () => {
            attempt(true)
            if (await applyAi({ ...command, apply: true })) close()
          }}>Aplicar ao rascunho</Button>
          {attempted && saveError && <p role="alert">{saveError}</p>}
        </> : analysis ? <p>{proposal.question}</p> :
          <strong role="status">{rows.length ? "Confira os itens sugeridos" : "Nenhum item seguro para sugerir"}</strong>}
        {rows.map((row, index) => {
          const option = row.options.find(o => o.id === row.selected)
          function change(patch: Partial<typeof row>) {
            setProposal({ ...proposal!, rows: rows.map((r, i) => i === index ? { ...r, ...patch } : r) })
          }
          return <div key={index} className="grid gap-2 border-t border-rule pt-3">
            <ChoiceGroup label={"Item " + (index + 1) + (row.selected ? "" : " · escolha uma opção")}
              maxButtons={6} value={row.selected} change={selected => change({ selected })}
              options={[...row.options.map(o => [o.id, o.name] as const), ["skip", "Ignorar"]]} />
            {option && <div className={actionLine}>
              <span>{option.removal ? "Sem " + option.removal.toLowerCase() : "Quantidade"}</span>
              <Stepper name={option.name} value={row.quantity} canDecrease={row.quantity > 1} canIncrease={row.quantity < 99}
                decrease={() => change({ quantity: row.quantity - 1 })} increase={() => change({ quantity: row.quantity + 1 })} />
            </div>}
          </div>
        })}
        {proposal.warnings.map(w => <p key={w} className="text-danger">{w}</p>)}
        {!!proposal.warnings.length && !!chosen.length &&
          <Button aria-pressed={checked} variant={checked ? "contained" : "outlined"} onClick={() => check(!checked)}>Conferi os trechos pendentes</Button>}
        {over && <p role="alert">O pedido comporta até 100 linhas. Ignore alguns itens.</p>}
        {!!chosen.length && <Button variant="contained" color="primary" disabled={disabled || over || unresolved || (!!proposal.warnings.length && !checked)}
          onClick={apply}>{existing ? "Acrescentar ao rascunho" : "Revisar no pedido guiado"}</Button>}
        <p className="text-sm text-muted">Confira as opções e os preços no pedido guiado. A equipe ainda precisa aceitar o pedido.</p>
        <Button variant="outlined" disabled={disabled || !canAsk} onClick={() => { ask(proposal.question); close() }}>
          Preparar pergunta ao cliente
        </Button>
        {!canAsk && <p>Termine a mensagem em edição antes de preparar uma pergunta.</p>}
      </>}
      <Button disabled={disabled || busy} onClick={async () => { if (await transfer()) close() }}>Encaminhar à equipe</Button>
    </div>
  </Modal>
}
