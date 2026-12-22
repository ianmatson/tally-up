const HOUR_MS = 60 * 60_000
const hourOf = (now: number) => Math.floor(now / HOUR_MS)

/** Counts one email against an hourly allowance. False when the allowance is used up. */
export async function reserveSend(db: D1Database, bucket: string, limit: number, now = Date.now()): Promise<boolean> {
  const slot = await db
    .prepare(`INSERT INTO send_budget (bucket, hour, sends) VALUES (?1, ?2, 1)
      ON CONFLICT (bucket, hour) DO UPDATE SET sends = sends + 1 WHERE sends < ?3 RETURNING sends`)
    .bind(bucket, hourOf(now), limit)
    .first()
  return slot !== null
}

export const purgeSendBudget = (db: D1Database, now = Date.now()) =>
  db.prepare('DELETE FROM send_budget WHERE hour < ?').bind(hourOf(now)).run()
