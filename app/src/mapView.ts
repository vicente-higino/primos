import type { Area } from "./areas"

const colors = ["#08755e", "#365eac", "#8952a0", "#a36210", "#13778d"]
export const areaColor = (area: Area, index: number) => area.active ? colors[index % colors.length] : "#707670"
