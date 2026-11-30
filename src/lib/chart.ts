type Point = readonly [number, number]

const sign = (n: number) => (n < 0 ? -1 : 1)

/**
 * A smooth SVG path through every point that never overshoots between them (monotone cubic, like d3's curveMonotoneX),
 * so cumulative lines stay flat where nothing was logged and never dip.
 */
export function smoothPath(points: Point[]): string {
  const n = points.length
  if (n === 0) return ''
  const fmt = (x: number, y: number) => `${x.toFixed(1)},${y.toFixed(1)}`
  if (n < 3) return points.map(([x, y], i) => `${i ? 'L' : 'M'}${fmt(x, y)}`).join('')

  const secant = points.slice(0, -1).map(([x0, y0], i) => {
    const [x1, y1] = points[i + 1]
    return x1 === x0 ? 0 : (y1 - y0) / (x1 - x0)
  })
  const tangents = points.map(([x], i) => {
    if (i === 0 || i === n - 1) return 0
    const h0 = x - points[i - 1][0]
    const h1 = points[i + 1][0] - x
    const [s0, s1] = [secant[i - 1], secant[i]]
    if (s0 * s1 <= 0 || h0 + h1 === 0) return 0
    const p = (s0 * h1 + s1 * h0) / (h0 + h1)
    return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p))
  })
  const endTangent = (i: number, neighbor: number, s: number) => {
    const t = (3 * s - tangents[neighbor]) / 2
    return s === 0 || t * s <= 0 ? 0 : t
  }
  tangents[0] = endTangent(0, 1, secant[0])
  tangents[n - 1] = endTangent(n - 1, n - 2, secant[n - 2])

  let d = `M${fmt(...points[0])}`
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i]
    const [x1, y1] = points[i + 1]
    const h = (x1 - x0) / 3
    d += `C${fmt(x0 + h, y0 + tangents[i] * h)} ${fmt(x1 - h, y1 - tangents[i + 1] * h)} ${fmt(x1, y1)}`
  }
  return d
}
