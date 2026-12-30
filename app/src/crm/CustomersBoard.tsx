import type { ReactNode } from "react"
import type { Access } from "../permissions"
import Board from "./Board"
import Contact from "./Contact"
import type { CustomerSection, Focus, PromotionSection } from "./context"
import Duplicates from "./Duplicates"
import Insights from "./Insights"
import LoyaltyResults from "./LoyaltyResults"
import Opportunities from "./Opportunities"
import Overview from "./Overview"
import People from "./People"
import Programs from "./Programs"
import Referrals from "./Referrals"
import Reviews, { EventHistory } from "./Reviews"
import Rewards from "./Rewards"
import { customerGroups } from "./sections"
import SegmentList from "./SegmentList"
import SheetImport from "./SheetImport"
import TagsPanel from "./Tags"

const show: Record<CustomerSection, () => ReactNode> = {
  overview: () => <Overview />,
  people: () => <People />,
  duplicates: () => <Duplicates />,
  sheets: () => <SheetImport />,
  segments: () => <SegmentList />,
  tags: () => <TagsPanel />,
  insights: () => <Insights />,
  opportunities: () => <Opportunities />,
  loyalty: () => <Programs />,
  rewards: () => <Rewards />,
  referrals: () => <Referrals />,
  loyaltyResults: () => <LoyaltyResults />,
  contact: () => <Contact />,
  reviews: () => <Reviews />,
  history: () => <EventHistory />,
}
export type BoardProps = { access: Access; start?: { section: CustomerSection | PromotionSection; focus?: Focus }; leave: (section: CustomerSection | PromotionSection, focus?: Focus) => void; menu?: () => void }
export default function CustomersBoard(props: BoardProps) {
  return <Board title="Clientes" name="clientes" groups={customerGroups} show={show} {...props} />
}
