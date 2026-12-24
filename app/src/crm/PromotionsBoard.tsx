import type { ReactNode } from "react"
import Board from "./Board"
import Calendar from "./Calendar"
import Campaigns from "./Campaigns"
import Coupons from "./Coupons"
import type { PromotionSection } from "./context"
import type { BoardProps } from "./CustomersBoard"
import Limits from "./Limits"
import OfferList from "./OfferList"
import Results from "./Results"
import { promotionGroups } from "./sections"
import Simulator from "./Simulator"

const show: Record<PromotionSection, () => ReactNode> = {
  offers: () => <OfferList />,
  calendar: () => <Calendar />,
  coupons: () => <Coupons />,
  campaigns: () => <Campaigns />,
  simulator: () => <Simulator />,
  results: () => <Results />,
  limits: () => <Limits />,
}
export default function PromotionsBoard(props: BoardProps) {
  return <Board title="Promoções" name="promocoes" groups={promotionGroups} show={show} {...props} />
}
