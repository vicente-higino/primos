import { useState } from "react"
import Button from "@mui/material/Button"
import type { Option } from "./catalog"
import { channels } from "./channelPrices"
import type { OrderSource } from "./domain"
import { sourceLabels } from "./ticketLabels"
import { ChoiceGroup } from "./ui"

const hasOwn = (options: Option[]) => options.some(o => o.prices)

/** Whose prices an option editor shows: the normal ones, or those of one channel. Lists with prices by channel start with the choice open. */
export function useChannelView(options: Option[]) {
  const [open, setOpen] = useState(() => hasOwn(options)), [source, setSource] = useState<OrderSource>()
  return { open, source, setOpen, setSource }
}

/** `lists` holds the options as each product has them. */
export default function ChannelSwitch({ lists, view: { open, source, setOpen, setSource } }: { lists: Option[][]; view: ReturnType<typeof useChannelView> }) {
  const count = (channel: OrderSource) => new Set(lists.flatMap(list => list.flatMap((o, i) => o.prices?.[channel] === undefined ? [] : [i]))).size
  return <>
    <Button type="button" className="min-h-12" aria-expanded={open} onClick={() => { setOpen(!open); setSource(undefined) }}>Preços por canal</Button>
    {open && <ChoiceGroup<OrderSource | "normal"> className="order-last basis-full" label="Mostrar preços de" value={source ?? "normal"} change={value => setSource(value === "normal" ? undefined : value)}
      options={[["normal", "Normal"], ...channels.map(channel => {
        const own = count(channel)
        return [channel, sourceLabels[channel], { detail: own ? own + (own === 1 ? " próprio" : " próprios") : undefined }] as const
      })]} />}
  </>
}
