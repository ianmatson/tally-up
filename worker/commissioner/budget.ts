import { addDays, todayIn } from '../../shared/dates'

// At Luna's short-context rates one input token costs 0.1 microdollars and one
// output token costs five times that. $9.50 × 1.05 leaves room under $10.
export const LIMITS = {
  memberRuns: 15, groupRuns: 50, inputPerDay: 500_000, outputPerDay: 30_000,
  monthlyUnits: 95_000_000, rounds: 6, tools: 12, outputPerRound: 650,
} as const

export type Scope = { groupId: string; goalId: string; actor: string; session: string; timezone: string }
export class BudgetExceeded extends Error {}

// Each reservation is a single conditional write. Concurrent Workers cannot
// both take the same remaining allowance. Never refund an ambiguous failure.
export async function reserve(db: D1Database, scope: Scope, runId: string, round: number, input: number, now = new Date()) {
  const day = todayIn(scope.timezone, now)
  const utc = now.toISOString().slice(0, 10)
  const result = await db.prepare(`
    INSERT OR IGNORE INTO commissioner_usage
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8
    WHERE EXISTS (SELECT 1 FROM commissioner_groups WHERE group_id=?3 AND session=?9)
      AND EXISTS (SELECT 1 FROM memberships WHERE group_id=?3 AND user_id=?4)
      AND (SELECT coalesce(sum(input_tokens + 5*output_tokens),0) FROM commissioner_usage
           WHERE utc_day >= ?10) + ?7 + 5*?8 <= ?11
      AND (SELECT coalesce(sum(input_tokens),0) + ?7 <= ?12
              AND coalesce(sum(output_tokens),0) + ?8 <= ?13
              AND (?2 > 0 OR (count(*) FILTER (WHERE round=0) < ?14
                   AND count(*) FILTER (WHERE round=0 AND actor=?4) < ?15))
           FROM commissioner_usage WHERE group_id=?3 AND local_day=?5)
  `).bind(runId, round, scope.groupId, scope.actor, day, utc, input, LIMITS.outputPerRound, scope.session,
    utc.slice(0, 7) + '-01', LIMITS.monthlyUnits, LIMITS.inputPerDay, LIMITS.outputPerDay,
    LIMITS.groupRuns, LIMITS.memberRuns).run()
  if (!result.meta.changes) throw new BudgetExceeded()
  if (round === 0) await db.prepare('DELETE FROM commissioner_usage WHERE utc_day < ?').bind(addDays(utc, -35)).run()
}

export async function settle(db: D1Database, id: string, round: number, input: number, output: number) {
  if (!Number.isSafeInteger(input) || input <= 0 || !Number.isSafeInteger(output) || output < 0) throw new Error('Missing usage')
  await db.prepare('UPDATE commissioner_usage SET input_tokens=?,output_tokens=? WHERE run_id=? AND round=?')
    .bind(input, output, id, round).run()
}
