import type { Access } from "../permissions"
import Board, { type Group } from "./Board"
import Contact from "./Contact"
import type { CustomerSection, Focus, PromotionSection } from "./context"
import Duplicates from "./Duplicates"
import Insights from "./Insights"
import Overview from "./Overview"
import People from "./People"
import Programs from "./Programs"
import Referrals from "./Referrals"
import Reviews, { EventHistory } from "./Reviews"
import Rewards from "./Rewards"
import SegmentList from "./SegmentList"
import SheetImport from "./SheetImport"
import TagsPanel from "./Tags"

const groups: Group[] = [
  { label: "Visão geral", sections: [{ key: "overview", label: "Visão geral", any: ["customers.view"], show: () => <Overview /> }] },
  { label: "Cadastro", sections: [
    { key: "people", label: "Clientes", any: ["customers.view"], show: () => <People /> },
    { key: "duplicates", label: "Repetidos", any: ["customers.merge"], show: () => <Duplicates /> },
    { key: "sheets", label: "Planilhas", any: ["customers.export"], show: () => <SheetImport /> },
  ] },
  { label: "Segmentos", sections: [{ key: "segments", label: "Segmentos", any: ["customers.view"], show: () => <SegmentList /> }, { key: "tags", label: "Etiquetas", any: ["customers.view"], show: () => <TagsPanel /> }] },
  { label: "Indicadores", sections: [{ key: "insights", label: "Indicadores", any: ["customers.insights"], show: () => <Insights /> }] },
  { label: "Fidelidade", sections: [
    { key: "loyalty", label: "Programas", any: ["customers.view"], show: () => <Programs /> },
    { key: "rewards", label: "Recompensas", any: ["customers.view"], show: () => <Rewards /> },
    { key: "referrals", label: "Indicações", any: ["customers.view"], show: () => <Referrals /> },
  ] },
  { label: "Contato", sections: [{ key: "contact", label: "Contato", any: ["customers.consent", "campaigns.manage"], show: () => <Contact /> }] },
  { label: "Conferência", sections: [{ key: "reviews", label: "Casos", any: ["crm.review"], show: () => <Reviews /> }, { key: "history", label: "Alterações", any: ["crm.audit"], show: () => <EventHistory /> }] },
]
export type BoardProps = { access: Access; start?: { section: CustomerSection | PromotionSection; focus?: Focus }; leave: (section: CustomerSection | PromotionSection, focus?: Focus) => void }
export default function CustomersBoard(props: BoardProps) {
  return <Board title="Clientes" name="clientes" groups={groups} {...props} />
}
