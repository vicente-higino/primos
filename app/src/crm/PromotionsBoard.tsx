import Board, { type Group } from "./Board"
import type { BoardProps } from "./CustomersBoard"

const groups: Group[] = []
export default function PromotionsBoard(props: BoardProps) {
  return <Board title="Promoções" name="promocoes" groups={groups} {...props} />
}
