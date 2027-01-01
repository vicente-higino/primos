import { useState } from "react"
import Button from "@mui/material/Button"
import { ChoiceGroup, CloseButton, Field, FilterButton, FilterGroup, Modal } from "./ui"
import { useStations } from "./useStations"
import PrinterDestination from "./PrinterDestination"
import { networkIP, orderTypes, privateIPv4, printLabels, triggers, type PrintPanel, type PrinterConfig, type PrinterSettings } from "./printing"
import { Notice } from "./Shell"
import { typeLabels } from "./ticketLabels"

const initial: PrinterSettings = {
  name: "", target: "virtual", width: 80, copies: 1, large: false, spacing: 0, cut: true, enabled: true,
  stations: [], triggers: [], orderTypes: [...orderTypes], joined: false, backupId: null, simulation: "normal",
}

const simulations = [["normal", "Normal"], ["offline", "Sem rede"], ["paper", "Sem papel"],
  ["failure", "Falha"], ["unknown", "Envio incerto"]] as const

function toggle<T>(list: T[], key: T) {
  return list.includes(key) ? list.filter(v => v !== key) : [...list, key]
}

type Props = {
  data: PrintPanel; printer: PrinterConfig | null; close: () => void; busy: boolean; error: string
  submit: (command: object) => void
}
export default function PrinterEditor({ data, printer, close, busy, error, submit }: Props) {
  const { stations, stationName } = useStations()
  const { id, version, ...saved } = printer ?? { ...initial, id: null, version: 0 }
  const [form, set] = useState<PrinterSettings>(saved)
  const [submitted, setSubmitted] = useState<PrinterSettings>()
  const patch = (changes: Partial<PrinterSettings>) => set(current => ({ ...current, ...changes }))
  const available = data.printers.filter(p => p.enabled && p.id !== id && (form.target === "virtual" || p.target !== "virtual"))
  const save = () => {
    setSubmitted(form)
    submit({ action: "save", id, version, settings: form })
  }
  return <Modal aria-label="Configurar impressora" variant="panel" onClose={close} onCancel={e => { if (busy) e.preventDefault() }}
    className="max-h-[min(94dvh,var(--visible-height,100dvh))] w-[min(640px,96vw)] scroll-py-24 [overflow-wrap:anywhere]">
    <header className="flex items-center justify-between px-4 pt-3">
      <h2 className="text-xl font-bold">{id ? "Configurar impressora" : "Nova impressora"}</h2>
      <CloseButton disabled={busy} onClick={close} />
    </header>
    <div className="grid gap-5 p-4">
      <Field label="Nome da impressora" value={form.name} input={{ maxLength: 48 }} onChange={e => patch({ name: e.target.value })} />
      <ChoiceGroup label="Funcionamento" options={[["on", "Ativa"], ["off", "Pausada"]]} value={form.enabled ? "on" : "off"}
        change={value => patch({ enabled: value === "on" })} />
      <PrinterDestination target={form.target} original={saved.target} local={data.localSetup} agents={data.agents} change={target => patch({ target })} />
      {form.target === "virtual" && <ChoiceGroup label="Simulação" value={form.simulation} options={simulations}
        change={simulation => patch({ simulation })} />}
      <div>
        <h3 className="font-bold">Impressão automática</h3>
        <p className="my-2 text-sm text-muted">{id === 1 ? "Compartilhada. Recebe o que nenhuma outra impressora ativa atende."
          : "Cada impressora ativa que atender à regra recebe uma via. Sem seleção, só recebe testes e envios manuais."}</p>
        <FilterGroup label="Quando imprimir">
          {triggers.map(kind => <FilterButton className="min-h-12" key={kind} pressed={form.triggers.includes(kind)}
            onClick={() => patch({ triggers: toggle(form.triggers, kind) })}>{printLabels[kind]}</FilterButton>)}
        </FilterGroup>
      </div>
      <div>
        <h3 className="mb-2 font-bold">Tipos de pedido</h3>
        <FilterGroup label="Tipos de pedido">
          {orderTypes.map(type => <FilterButton className="min-h-12" key={type} pressed={form.orderTypes.includes(type)}
            onClick={() => patch({ orderTypes: toggle(form.orderTypes, type) })}>{typeLabels[type]}</FilterButton>)}
        </FilterGroup>
        {form.orderTypes.length ? <p className="mt-2 text-sm text-muted">Não muda comprovantes, devoluções, saídas para entrega e fechamentos.</p>
          : <p role="alert" className="mt-2 text-sm font-semibold text-danger">Escolha pelo menos um tipo de pedido.</p>}
      </div>
      <div>
        <h3 className="mb-2 font-bold">Estações atendidas</h3>
        <FilterGroup label="Estações atendidas">
          {stations.map(station => <FilterButton className="min-h-12" key={station} pressed={form.stations.includes(station)}
            onClick={() => patch({ stations: toggle(form.stations, station) })}>{stationName(station)}</FilterButton>)}
        </FilterGroup>
        <p className="mt-2 text-sm text-muted">Aplica-se a comandas, acréscimos, correções e cancelamentos. Para a conferência, marque {stationName("Packing")}.</p>
      </div>
      <ChoiceGroup label="Comandas da cozinha" value={form.joined ? "joined" : "split"} options={[["split", "Uma por estação"], ["joined", "Uma por pedido"]]}
        change={value => patch({ joined: value === "joined" })} />
      <ChoiceGroup label="Bobina" value={String(form.width)} options={[["58", "58 mm"], ["80", "80 mm"]]}
        change={value => patch({ width: value === "58" ? 58 : 80 })} />
      <ChoiceGroup label="Vias" value={String(form.copies)} options={[["1", "1"], ["2", "2"], ["3", "3"]]}
        change={value => patch({ copies: Number(value) })} />
      <ChoiceGroup label="Letra" value={form.large ? "large" : "normal"} options={[["normal", "Normal"], ["large", "Grande"]]}
        change={value => patch({ large: value === "large" })} />
      <ChoiceGroup label="Entrelinhas" value={String(form.spacing)} options={[["0", "Simples"], ["1", "Dupla"]]}
        change={value => patch({ spacing: Number(value) })} />
      {form.target.startsWith("tcp:") && <ChoiceGroup label="Corte automático" value={form.cut ? "on" : "off"}
        options={[["on", "Sim"], ["off", "Não"]]} change={value => patch({ cut: value === "on" })} />}
      <ChoiceGroup label="Impressora reserva" maxButtons={6} value={String(form.backupId ?? 0)}
        options={[["0", "Sem reserva"], ...available.map(p => [String(p.id), p.name] as const)]}
        change={value => patch({ backupId: Number(value) || null })}
        hint="Após três falhas confirmadas, envia para a reserva. Verifique se ela pode receber os mesmos dados." />
    </div>
    <footer className="sticky bottom-0 border-t border-rule bg-white p-4">
      {error && submitted === form && <Notice severity="error">{error}</Notice>}
      <Button variant="contained" color="success" className="min-h-12 w-full" disabled={busy || !form.name.trim() || !form.orderTypes.length || ["windows:", "agent:"].includes(form.target) || (form.target.startsWith("tcp:") && !privateIPv4(networkIP(form.target)))}
        onClick={save}>{busy ? "Salvando…" : "Salvar impressora"}</Button>
    </footer>
  </Modal>
}
