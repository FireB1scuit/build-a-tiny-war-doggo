// The accessories: small sculpts stored as height maps, made by tools/gear.
import list from './gear.json' with { type: 'json' }











const all = new Map((list).map((g) => [g.name, g]))
export const GEAR = [...all.values()].filter((g) => g.label)
export const gearInfo = (name) => all.get(name)
export const gearGroups = () => [...new Set(GEAR.map((g) => g.group))].map((g)=> [g, GEAR.filter((x) => x.group === g)])
/** Below this share of its sculpted size a piece's finest parts get too thin to print. */
export const GEAR_MIN = 0.75
