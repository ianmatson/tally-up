const COMPACT_FROM = 100_000
const compactFormat = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
const preciseFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const tenthsFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
const wholeFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })

/** A number for a narrow table cell: two decimals under 10, one under 100, whole after that, "1.2M" once it would crowd the row. */
export function tight(n: number, compactFrom = COMPACT_FROM): string {
  const size = Math.abs(n)
  return (size >= compactFrom ? compactFormat : size >= 100 ? wholeFormat : size >= 10 ? tenthsFormat : preciseFormat).format(n)
}
