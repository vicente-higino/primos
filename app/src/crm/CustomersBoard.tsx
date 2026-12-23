import type { Access } from "../permissions"
import Board, { type Group } from "./Board"
import type { CustomerSection, Focus, PromotionSection } from "./context"
import Programs from "./Programs"
import Rewards from "./Rewards"

const groups: Group[] = [
  { label: "Fidelidade", sections: [{ key: "loyalty", label: "Programas", any: ["customers.view"], show: () => <Programs /> }, { key: "rewards", label: "Recompensas", any: ["customers.view"], show: () => <Rewards /> }] },
]
export type BoardProps = { access: Access; start?: { section: CustomerSection | PromotionSection; focus?: Focus }; leave: (section: CustomerSection | PromotionSection, focus?: Focus) => void }
export default function CustomersBoard(props: BoardProps) {
  return <Board title="Clientes" name="clientes" groups={groups} {...props} />
}
