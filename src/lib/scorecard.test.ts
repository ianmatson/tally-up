import { describe, expect, it } from 'vitest'
import type { Component, ComponentPeriod, Entry, GoalDetail } from '$shared/api'
import { calendarPages, isCalendarMonth, prioritize, score, trainingLog } from './scorecard'
import { withLogs } from './testing'

const component = (id: string, target: number, period: ComponentPeriod = 'day', weight = 1): Component =>
  ({ id, name: id, unit: 'reps', target, weight, period, relativeTo: null, ratio: null })
const entry = (componentId: string, amount: number, date: string, userId = 'a'): Entry => ({
  id: `${componentId}-${date}-${userId}-${amount}`, amounts: [{ componentId, amount }], date, userId,
  note: null, occurredAt: 0, createdAt: 0, photoUrl: null, reactions: [], comments: [],
})
// Monday 2 Nov to Sunday 29 Nov 2026: four whole weeks.
const goal = (components: Component[], entries: Entry[] = [], endDate = '2026-11-29'): GoalDetail =>
  withLogs({ id: 'g', name: 'Goal', startDate: '2026-11-02', endDate, archived: false, components }, entries)

describe('score', () => {
  it('caps each activity so extra in one cannot cover another', () => {
    const rows = [{ component: component('a', 1), logged: 300, target: 100 }, { component: component('b', 1), logged: 0, target: 10 }]
    expect(score(rows)).toBe(0.5)
  })
  it('ignores activities with nothing left to do', () => {
    expect(score([{ component: component('a', 1), logged: 5, target: 10 }, { component: component('b', 1), logged: 0, target: 0 }])).toBe(0.5)
    expect(score([])).toBe(0)
  })
})

describe('prioritize', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ component: component(`c${i}`, 1, 'day', i + 1), logged: i === 0 ? 0 : 10, target: 10 }))
  it('keeps goal order for short lists', () => {
    const short = rows(4)
    expect(prioritize(short)).toBe(short)
  })
  it('puts unfinished activities first in long lists', () => {
    expect(prioritize(rows(6))[0].component.id).toBe('c0')
  })
})

describe('training log', () => {
  it('holds a daily target while that day is logged against it', () => {
    const first = entry('p', 100, '2026-11-02', 'b')
    const base = goal([component('p', 5600)], [first])
    const logged = goal([component('p', 5600)], [first, entry('p', 60, '2026-11-03'), entry('p', 500, '2026-11-03', 'b')])
    for (const snapshot of [base, logged]) {
      // 5,500 left on day 2, over 27 days and 2 members.
      expect(trainingLog(snapshot, 'a', 2, '2026-11-03').days[1].cells[0].due).toBe(102)
    }
    expect(trainingLog(logged, 'a', 2, '2026-11-03').days[1]).toMatchObject({ full: false, missed: false })
  })

  it('logs the whole group against its full targets when no member is given', () => {
    const entries = [entry('p', 60, '2026-11-02'), entry('p', 40, '2026-11-02', 'b'), entry('p', 250, '2026-11-04', 'b')]
    const { days } = trainingLog(goal([component('p', 5600)], entries), null, 2, '2026-11-04')
    // 200 a day for the group; 5,500 left over 26 days from day 3.
    expect(days[0].cells[0]).toMatchObject({ due: 200, soFar: 100 })
    expect(days.map((d) => d.fraction)).toEqual([0.5, 0, 1])
    expect(days.map((d) => d.missed)).toEqual([false, true, false])
    expect(days[2]).toMatchObject({ full: true, cumulative: 350 / 5600 })
  })

  it('marks past days with nothing logged as missed, but not today', () => {
    const { days, missed, full } = trainingLog(goal([component('p', 5600)], [entry('p', 200, '2026-11-03')]), 'a', 2, '2026-11-04')
    expect(days.map((d) => d.missed)).toEqual([true, false, false])
    expect(days.map((d) => d.full)).toEqual([false, true, false])
    expect([missed, full]).toEqual([1, 1])
  })

  it('judges a weekly activity on pace through its week', () => {
    // 56 miles, 2 members, 4 weeks: 7 a week each, so a mile a day.
    const run = component('m', 56, 'week')
    const { days } = trainingLog(goal([run], [entry('m', 3, '2026-11-02'), entry('m', 1, '2026-11-06')]), 'a', 2, '2026-11-08')
    expect(days.map((d) => d.cells[0].due)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(days.map((d) => d.cells[0].soFar)).toEqual([3, 3, 3, 3, 4, 4, 4])
    expect(days.map((d) => d.full)).toEqual([true, true, true, false, false, false, false])
    expect(days[3].fraction).toBe(0.75)
    expect(days.some((d) => d.missed)).toBe(false)
  })

  it('resets a weekly target from what the group had left on Monday', () => {
    const run = component('m', 56, 'week')
    const { days } = trainingLog(goal([run], [entry('m', 14, '2026-11-04', 'b')]), 'a', 2, '2026-11-09')
    // 42 left over 3 weeks and 2 members.
    expect(days[7].cells[0]).toMatchObject({ due: 1, soFar: 0 })
    expect(days[6].cells[0].due).toBe(7)
  })

  it('clips periods to the goal and handles a goal that ends midweek', () => {
    const { days } = trainingLog(goal([component('m', 10, 'month')], [], '2026-11-11'), 'a', 1, '2026-11-20')
    expect(days).toHaveLength(10)
    expect(days.at(-1)!.cells[0].due).toBe(10)
  })

  it('drops an activity for the days after the group finished it', () => {
    const { days } = trainingLog(goal([component('p', 100), component('s', 2800)], [entry('p', 100, '2026-11-02', 'b')]), 'a', 2, '2026-11-03')
    expect(days[0].cells).toHaveLength(2)
    expect(days[1].cells.map((c) => c.component.id)).toEqual(['s'])
  })

  it('ignores other members, removed activities and entries outside the goal', () => {
    const entries = [entry('gone', 50, '2026-11-02'), entry('p', 999, '2026-11-01'), entry('p', 40, '2026-11-02', 'b')]
    const { days } = trainingLog(goal([component('p', 5600)], entries), 'a', 2, '2026-11-02')
    expect(days[0]).toMatchObject({ fraction: 0, cumulative: 0 })
    expect(days[0].cells[0].due).toBe(100)
  })

  it('projects each activity separately', () => {
    // Pushups are already done for the goal; situps have not started. Extra pushups cannot fill in.
    const entries = [entry('p', 3000, '2026-11-02'), entry('p', 3000, '2026-11-03')]
    const log = trainingLog(goal([component('p', 5600), component('s', 5600)], entries), 'a', 2, '2026-11-04')
    expect(log.projection).toBe(0.5)
  })

  it('extends the recent rate to the end', () => {
    const entries = ['02', '03', '04', '05'].map((d) => entry('p', 100, `2026-11-${d}`))
    // 400 of a 2,800 share so far, then 100 a day for the 23 days after today.
    expect(trainingLog(goal([component('p', 5600)], entries), 'a', 2, '2026-11-06').projection).toBeCloseTo(27 / 28)
  })

  it('has no projection before a full day is behind us, except on a one-day goal', () => {
    expect(trainingLog(goal([component('p', 5600)]), 'a', 2, '2026-11-02').projection).toBeNull()
    expect(trainingLog(goal([component('p', 100)], [entry('p', 25, '2026-11-02')], '2026-11-02'), 'a', 2, '2026-11-02').projection).toBe(0.5)
  })

  it('reports the final result once the goal is over', () => {
    const log = trainingLog(goal([component('p', 400)], [entry('p', 50, '2026-11-02'), entry('p', 50, '2026-11-29')]), 'a', 2, '2027-01-15')
    expect(log.days).toHaveLength(28)
    expect(log.projection).toBe(0.5)
    expect(log.days.at(-1)!.cumulative).toBe(0.5)
  })

  it('is empty before the goal starts', () => {
    expect(trainingLog(goal([component('p', 400)]), 'a', 2, '2026-10-30')).toMatchObject({ days: [], projection: null, best: 0 })
  })

  it('counts the longest run of full days', () => {
    const entries = ['02', '03', '05', '06', '07'].map((d) => entry('p', 2000, `2026-11-${d}`))
    expect(trainingLog(goal([component('p', 56000)], entries), 'a', 2, '2026-11-08').best).toBe(3)
  })
})

describe('calendar', () => {
  it('shows a short goal on one page, across a month boundary', () => {
    const [page, ...rest] = calendarPages('2026-11-25', '2026-12-08')
    expect(rest).toHaveLength(0)
    expect(page.weeks).toHaveLength(3)
    expect(page.weeks[0]).toEqual([null, null, '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'])
    expect(page.weeks[2].filter(Boolean)).toEqual(['2026-12-07', '2026-12-08'])
  })
  it('handles a single day', () => {
    expect(calendarPages('2026-11-25', '2026-11-25')[0].weeks).toEqual([[null, null, '2026-11-25', null, null, null, null]])
  })
  it('pages a long goal by calendar month', () => {
    const pages = calendarPages('2026-01-15', '2027-01-15')
    expect(pages).toHaveLength(13)
    expect(pages[0].weeks.flat().filter(Boolean)).toHaveLength(17)
    expect(pages[1].weeks.flat().filter(Boolean)).toHaveLength(28)
    expect(pages.at(-1)!.weeks.flat().filter(Boolean).at(-1)).toBe('2027-01-15')
  })
  it('recognises a calendar month', () => {
    expect(isCalendarMonth('2026-12-01', '2026-12-31')).toBe(true)
    expect(isCalendarMonth('2026-02-01', '2026-02-28')).toBe(true)
    expect(isCalendarMonth('2026-12-01', '2026-12-30')).toBe(false)
    expect(isCalendarMonth('2026-12-02', '2027-01-01')).toBe(false)
  })
})
