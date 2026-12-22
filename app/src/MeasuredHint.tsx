import Button from "@mui/material/Button"
import { minimumSample, minutes, orders, suggestion, type TimeFigure, type TimingIssue } from "./times"

const doubts = {
  together: "Iniciar e Pronto tocados juntos", unstarted: "preparos sem hora de início",
  dropped: "prontos marcados com atraso", bursts: "prontos marcados em lote",
}

/** Measured time under a Preparo or Trajeto field, with a button that copies the suggestion into it. */
export default function MeasuredHint({ figure, current, doubtful, apply, disabled, className = "" }: {
  figure?: TimeFigure; current: number | null | undefined; doubtful?: Exclude<TimingIssue, "few">; apply: (minutes: number) => void
  disabled?: boolean; className?: string
}) {
  if (!figure) return null
  const next = suggestion(figure, current, !!doubtful)
  return <div className={`flex flex-wrap items-center justify-between gap-2 rounded-md bg-chip px-3 py-2 ${className}`}>
    <small className="text-muted">
      Medido em 28 dias: {minutes(figure.median)} em geral, 9 em 10 até {minutes(figure.p90)} · {orders(figure.count)}
      {figure.count < minimumSample ? " · poucos dados para sugerir" : ""}
      {doubtful ? " · " + doubts[doubtful] + ", sem sugestão" : ""}
    </small>
    {next !== null && <Button type="button" variant="outlined" className="min-h-12" disabled={disabled} onClick={() => apply(next)}>Usar {next} min</Button>}
  </div>
}
