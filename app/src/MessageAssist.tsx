import { useState } from "react"
import Button from "@mui/material/Button"
import type { Menu } from "./catalog"
import { suggestItems, type Proposal } from "./messageSuggestions"
import type { Draft } from "./recipes"
import { actionLine, reviewContent } from "./styles"
import { ChoiceGroup, Modal, Stepper } from "./ui"

export type AssistSource = { id: number; body: string; voice: boolean }
type Props = {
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

export default function MessageAssist({ source, menu, existing, disabled, canAsk, close, transfer, ask, addLines, newId }: Props) {
  const [proposal, setProposal] = useState<Proposal>()
  const [checked, check] = useState(false)
  const rows = proposal?.rows ?? []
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
          <Button variant="contained" disabled={disabled} onClick={() => setProposal(suggestItems(source.body, menu.items))}>
            Autorizar e analisar
          </Button>
        </div>
      </> : <>
        <strong role="status">{rows.length ? "Confira os itens sugeridos" : "Nenhum item seguro para sugerir"}</strong>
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
      <Button disabled={disabled} onClick={async () => { if (await transfer()) close() }}>Encaminhar à equipe</Button>
    </div>
  </Modal>
}
