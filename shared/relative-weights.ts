/**
 * Goal shares set by relating activities to each other: "1 mile = 40 reps of Pushups".
 * The first activity is the anchor (rate 1). Every other activity states its worth per unit relative to one above it,
 * so the links always lead back to the anchor. Shares then follow from rate × target.
 */

export type Relation = { key: string; ref: string | null; ratio: number }

const RATIO_DIGITS = 6
const PERCENT = 100

/** Score per unit for each activity, relative to the anchor. NaN when a link is missing or not a positive number. */
export function relativeRates(relations: Relation[]): Map<string, number> {
  const byKey = new Map(relations.map((r) => [r.key, r]))
  const rates = new Map<string, number>()
  const rateOf = (key: string, seen: Set<string>): number => {
    const known = rates.get(key)
    if (known !== undefined) return known
    const relation = byKey.get(key)
    let rate = NaN
    if (relation && !seen.has(key)) {
      if (relation.ref === null) rate = 1
      else if (relation.ratio > 0) rate = relation.ratio * rateOf(relation.ref, seen.add(key))
    }
    rates.set(key, rate)
    return rate
  }
  for (const r of relations) rateOf(r.key, new Set())
  return rates
}

/** Each activity's fraction of the goal, or NaN for any activity whose rate or target is unusable. */
export function sharesFromRates(rows: { key: string; target: number }[], rates: Map<string, number>): Map<string, number> {
  const points = new Map(rows.map((r) => [r.key, (rates.get(r.key) ?? NaN) * r.target]))
  const usable = [...points.values()].filter((p) => Number.isFinite(p) && p > 0)
  const total = usable.reduce((sum, p) => sum + p, 0)
  return new Map([...points].map(([key, p]) => [key, Number.isFinite(p) && p > 0 ? p / total : NaN]))
}

/** Rates implied by stored weights: a share's score per unit is weight / target. */
export const ratesFromWeights = (components: { target: number; weight: number }[]) => components.map((c) => c.weight / c.target)

/** Trims float noise so a ratio reads cleanly in an input. */
export const formatRatio = (ratio: number) => (Number.isFinite(ratio) && ratio > 0 ? String(Number(ratio.toPrecision(RATIO_DIGITS))) : '')

export type ComponentRelation = { target: number; relativeTo: number | null; ratio: number | null }

/**
 * Stored weights (percent of the goal) for components listed in order, each relative to an earlier one by index.
 * A lone component, or any first component, is the anchor and gets its weight from the rest; on its own that is 100%.
 */
export function weightsFromRelations(components: ComponentRelation[]): number[] {
  const key = (i: number) => String(i)
  const rates = relativeRates(components.map((c, i) => ({ key: key(i), ref: c.relativeTo === null ? null : key(c.relativeTo), ratio: c.ratio ?? NaN })))
  const shares = sharesFromRates(components.map((c, i) => ({ key: key(i), target: c.target })), rates)
  return components.map((_, i) => shares.get(key(i))! * PERCENT)
}
