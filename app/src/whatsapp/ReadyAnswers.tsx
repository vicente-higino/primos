import { Dialog } from "../financial/parts"
import { Empty } from "../ui"
import { readyAsk, type Ready } from "./answers"

/** The team's answers for common questions, to put in the reply. Nothing is sent from here. */
export function ReadyAnswers({ answers, asked, room, close, choose }: { answers: Ready[]; /** The customer's last message. */ asked: string; /** Characters the reply still takes. */ room: number; close: () => void; choose: (text: string) => void }) {
  const fits = new Set(readyAsk(asked, answers)?.found.map(a => a.id)), rows = [...answers.filter(a => fits.has(a.id)), ...answers.filter(a => !fits.has(a.id))]
  return <Dialog title="Respostas prontas" close={close}>
    <ul className="m-0 grid list-none gap-2 p-0">{rows.map(a => <li key={a.id}>
      <button type="button" disabled={a.text.length > room} onClick={() => choose(a.text)}
        className="grid min-h-12 w-full cursor-pointer touch-manipulation gap-1 rounded-md border border-solid border-rule bg-white px-3 py-2 text-left text-ink hover:bg-chip focus-visible:outline-2 disabled:cursor-default disabled:text-muted">
        <span className="flex flex-wrap items-center gap-2"><strong>{a.title}</strong>{fits.has(a.id) && <small className="rounded bg-[#d9eee0] px-2 py-0.5 font-semibold text-ok">Combina com a pergunta</small>}{a.text.length > room && <small>Não cabe na resposta</small>}</span>
        <span className="line-clamp-3 text-sm whitespace-pre-wrap">{a.text}</span>
      </button></li>)}</ul>
    {!rows.length && <Empty>Nenhuma resposta pronta ligada.</Empty>}
  </Dialog>
}
