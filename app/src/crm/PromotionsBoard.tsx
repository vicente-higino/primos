import Board, { type Group } from "./Board"
import Calendar from "./Calendar"
import Campaigns from "./Campaigns"
import Coupons from "./Coupons"
import type { BoardProps } from "./CustomersBoard"
import Limits from "./Limits"
import OfferList from "./OfferList"
import Results from "./Results"
import Simulator from "./Simulator"

const groups: Group[] = [
  { label: "Promoções", sections: [{ key: "offers", label: "Promoções", any: ["promotions.view"], show: () => <OfferList /> }, { key: "calendar", label: "Calendário", any: ["promotions.view"], show: () => <Calendar /> }] },
  { label: "Cupons", sections: [{ key: "coupons", label: "Cupons", any: ["coupons.manage", "promotions.view"], show: () => <Coupons /> }] },
  { label: "Campanhas", sections: [{ key: "campaigns", label: "Campanhas", any: ["promotions.view", "campaigns.manage"], show: () => <Campaigns /> }] },
  { label: "Simulador", sections: [{ key: "simulator", label: "Simulador", any: ["promotions.view"], show: () => <Simulator /> }] },
  { label: "Resultados", sections: [{ key: "results", label: "Resultados", any: ["promotions.results"], show: () => <Results /> }] },
  { label: "Limites", sections: [{ key: "limits", label: "Limites", any: ["promotions.override"], show: () => <Limits /> }] },
]
export default function PromotionsBoard(props: BoardProps) {
  return <Board title="Promoções" name="promocoes" groups={groups} {...props} />
}
