import { challengeRecap, crewAwards } from './recap'
import { describe, expect, it } from 'vitest'
import type { Component, Entry, Member } from '$shared/api'
import { creditEntries, cumulativeByMember, dailyComponentTotals, dailyGroupProgress, dateRange, entryLines, goalProgress, memberScores, periodRange, rankBy } from './progress'

const pushups: Component = { id: 'p', name: 'Pushups', unit: 'reps', target: 10000, weight: 50, period: 'day', relativeTo: null, ratio: null }
const miles: Component = { id: 'm', name: 'Run', unit: 'miles', target: 50, weight: 50, period: 'day', relativeTo: null, ratio: null }
const period = { startDate: '2026-12-01', endDate: '2026-12-31' }
const goal = (components: Component[], entries: Entry[] = []) => ({ ...period, components, entries })

let nextId = 0
const entry = (userId: string, componentId: string, amount: number, date = '2026-12-02'): Entry => ({
  id: String(nextId++),
  userId,
  amounts: [{ componentId, amount }],
  date,
  note: null,
  occurredAt: 0,
  createdAt: 0,
  photoUrl: null,
  reactions: [],
  comments: [],
})

describe('goalProgress', () => {
  it('reports days behind from the weighted overall progress', () => {
    const noonDec16 = new Date('2026-12-16T12:00:00Z')
    const progress = goalProgress(goal([pushups, miles], [entry('a', 'p', 5000), entry('a', 'm', 10)]), 'UTC', noonDec16)

    expect(progress.phase).toBe('active')
    expect(progress.dayNumber).toBe(16)
    expect(progress.daysLeft).toBe(16)
    expect(progress.elapsedFraction).toBeCloseTo(15.5 / 31)
    expect(progress.overallFraction).toBeCloseTo(0.35)
    expect(progress.daysAhead).toBeCloseTo(0.35 * 31 - 15.5)
    expect(progress.components[1].aheadBy).toBeCloseTo(10 - 25)
    expect(progress.components[1].neededPerDay).toBeCloseTo(40 / 16)
  })

  it('marks the goal complete when every component reaches its target, whatever the shares', () => {
    const shares = [20, 70, 10].map((weight, i) => ({ ...pushups, id: String(i), target: 10, weight }))
    const progress = goalProgress(goal(shares, shares.map((c) => entry('a', c.id, 10))), 'UTC', new Date('2026-12-16T12:00:00Z'))
    expect(progress.complete).toBe(true)
  })

  it('caps each component at its target in the overall progress', () => {
    const progress = goalProgress(goal([pushups, miles], [entry('a', 'p', 20000)]), 'UTC', new Date('2026-12-10T00:00:00Z'))
    expect(progress.overallFraction).toBeCloseTo(0.5)
    expect(progress.components[0].fraction).toBe(2)
  })

  it('treats many decimal logs that add up to the target as complete', () => {
    const mile = { ...miles, target: 1 }
    const tenths = Array.from({ length: 10 }, () => entry('a', 'm', 0.1))
    const progress = goalProgress(goal([mile], tenths), 'UTC', new Date('2026-12-10T00:00:00Z'))
    expect(progress.complete).toBe(true)
  })

  it('uses the group time zone to decide the day', () => {
    const lateDec31InLosAngeles = new Date('2027-01-01T05:00:00Z')
    expect(goalProgress(goal([miles]), 'America/Los_Angeles', lateDec31InLosAngeles).phase).toBe('active')
    expect(goalProgress(goal([miles]), 'UTC', lateDec31InLosAngeles).phase).toBe('finished')
  })

  it('expects nothing before the goal starts', () => {
    const progress = goalProgress(goal([miles]), 'UTC', new Date('2026-11-20T00:00:00Z'))
    expect(progress.phase).toBe('upcoming')
    expect(progress.daysAhead).toBe(0)
    expect(progress.daysLeft).toBe(31)
  })
})

describe('dailyGroupProgress', () => {
  it('tracks weighted, capped group progress for each day through today', () => {
    const entries = [entry('a', 'p', 5000, '2026-12-01'), entry('b', 'm', 100, '2026-12-03'), entry('a', 'p', 9000, '2026-12-03')]
    expect(dailyGroupProgress(goal([pushups, miles], entries), '2026-12-04')).toEqual([0.25, 0.25, 1, 1])
    expect(dailyGroupProgress(goal([pushups, miles], entries), '2026-11-30')).toEqual([])
    expect(dailyGroupProgress(goal([pushups, miles], entries), '2027-01-09')).toHaveLength(31)
  })
})

describe('dailyComponentTotals', () => {
  it('keeps a running total per component, uncapped, and ignores logs outside the days so far', () => {
    const entries = [entry('a', 'p', 5000, '2026-12-01'), entry('b', 'm', 100, '2026-12-03'), entry('a', 'p', 9000, '2026-12-03'), entry('a', 'm', 5, '2026-12-09')]
    const totals = dailyComponentTotals(goal([pushups, miles], entries), '2026-12-04')
    expect(totals.get('p')).toEqual([5000, 5000, 14000, 14000])
    expect(totals.get('m')).toEqual([0, 0, 100, 100])
    expect(dailyComponentTotals(goal([pushups], entries), '2026-11-30').get('p')).toEqual([])
  })
})

describe('memberScores and rankBy', () => {
  const members: Member[] = [
    { id: 'a', name: 'Ana', avatarUrl: null, joinedAt: 0, isAdmin: false },
    { id: 'b', name: 'Ben', avatarUrl: null, joinedAt: 0, isAdmin: false },
    { id: 'c', name: 'Cy', avatarUrl: null, joinedAt: 0, isAdmin: false },
  ]

  const score = (components: Component[], entries: Entry[]) =>
    rankBy(memberScores(members, components, creditEntries(goal(components, entries))), (s) => s.contribution)

  it('ranks by share of the goal, so each component counts by its weight rather than its size', () => {
    const tinyPushupGoal = { ...pushups, target: 10, weight: 1 }
    const hugeRunGoal = { ...miles, target: 1000, weight: 1 }
    const board = score([tinyPushupGoal, hugeRunGoal], [entry('a', 'p', 10), entry('b', 'm', 1000)])

    expect(board.map((r) => [r.item.member.id, r.value, r.rank])).toEqual([
      ['a', 0.5, 1],
      ['b', 0.5, 1],
      ['c', 0, 3],
    ])
  })

  it('credits only logs that fill a component target, in date order, line by line', () => {
    const smallPushups = { ...pushups, target: 100, weight: 75 }
    const smallRun = { ...miles, target: 10, weight: 25 }
    const entries = [
      entry('c', 'p', 10, '2026-12-03'),
      entry('b', 'p', 60, '2026-12-02'),
      { ...entry('a', 'p', 60, '2026-12-01'), amounts: [{ componentId: 'p', amount: 60 }, { componentId: 'm', amount: 5 }] },
      entry('c', 'm', 5, '2026-11-30'),
    ]
    const board = score([smallPushups, smallRun], entries)

    expect(board.map((r) => [r.item.member.id, r.value])).toEqual([
      ['a', 0.575],
      ['b', expect.closeTo(0.3)],
      ['c', 0],
    ])
    expect(board[1].item.byComponent.p).toEqual({ amount: 60, contribution: expect.closeTo(0.3) })
    expect(board[2].item.byComponent.m).toEqual({ amount: 0, contribution: 0 })
    expect(board.reduce((sum, r) => sum + r.value, 0)).toBeCloseTo(goalProgress(goal([smallPushups, smallRun], entries), 'UTC').overallFraction)
  })
})

describe('chart series', () => {
  it('builds cumulative totals per member per day, folding out-of-range entries into the ends', () => {
    const days = dateRange('2026-12-01', '2026-12-03')
    const series = cumulativeByMember(
      [{ id: 'a', name: 'Ana', avatarUrl: null, joinedAt: 0, isAdmin: false }],
      entryLines([entry('a', 'p', 10, '2026-12-01'), entry('a', 'p', 5, '2026-12-03'), entry('a', 'p', 99, '2026-11-30'), entry('a', 'p', 1, '2026-12-09')]),
      days,
      (e) => e.amount,
    )
    expect(days).toEqual(['2026-12-01', '2026-12-02', '2026-12-03'])
    expect(series.get('a')).toEqual([109, 109, 115])
  })

  it('limits the recent period to the last seven loggable days', () => {
    expect(periodRange(period, '2026-12-20', 'recent')).toEqual({ start: '2026-12-14', end: '2026-12-20' })
    expect(periodRange(period, '2026-12-03', 'recent')).toEqual({ start: '2026-12-01', end: '2026-12-03' })
    expect(periodRange(period, '2027-01-05', 'all')).toEqual({ start: '2026-12-01', end: '2026-12-31' })
  })
})

describe('challenge recap', () => {
  it('finds the completion date, counts distinct days and caps credit for oversized logs', () => {
    const recap = challengeRecap(goal([pushups, miles], [
      entry('b', 'm', 100, '2026-12-04'),
      entry('a', 'p', 5000),
      entry('a', 'p', 5000),
      entry('a', 'p', 10000, '2026-12-05'),
      entry('c', 'm', 50, '2026-11-30'),
    ]))
    expect(recap.completedOn).toBe('2026-12-04')
    expect(recap.mvp).toEqual({ ids: ['a', 'b'], value: 0.5 })
    expect(recap.bestDay).toEqual({ ids: ['2026-12-02', '2026-12-04'], value: 0.5 })
    expect(recap.consistent).toEqual({ ids: ['a'], value: 2 })
    expect([recap.activeDays, recap.contributors]).toEqual([3, 2])
  })

  it('counts personal logs and streaks independently of capped group credit', () => {
    const combined = entry('a', 'p', 4000, '2026-12-03')
    combined.amounts.push({ componentId: 'm', amount: 10 })
    const challenge = goal([pushups, miles], [
      combined,
      entry('b', 'p', 10000),
      entry('a', 'm', 5, '2026-12-04'),
      entry('a', 'm', 5, '2026-12-04'),
      entry('a', 'm', 5, '2026-12-06'),
      entry('a', 'm', 50, '2026-11-30'),
    ])
    const { personal } = challengeRecap(challenge, 'a')
    expect(personal).toMatchObject({
      logs: 4, activeDays: 3, longestStreak: 2,
      amounts: new Map([['p', 4000], ['m', 25]]),
    })
    expect(personal.contribution).toBeCloseTo(0.25)
    expect(challengeRecap(challenge, 'c').personal).toEqual({
      logs: 0, activeDays: 0, longestStreak: 0, contribution: 0, amounts: new Map(), bestDay: { ids: [], value: 0 },
    })
  })

  it('assigns event-wide titles once while preserving tied overall leaders', () => {
    const recap = challengeRecap(goal([pushups, miles], [
      entry('a', 'p', 4000), entry('b', 'p', 4000),
      entry('c', 'p', 10), entry('c', 'p', 10, '2026-12-03'), entry('c', 'p', 10, '2026-12-04'),
      entry('d', 'p', 1), entry('d', 'm', 1),
      entry('e', 'm', 0.5, period.endDate), entry('final-second', 'm', 0.25, period.endDate),
      entry('stretch', 'm', 2, '2026-12-24'), entry('f', 'm', 2),
      entry('outside', 'p', 50, '2027-01-01'),
    ]), 'c')
    expect(recap.titles.size).toBe(8)
    expect(recap.titles.get('a')?.name).toBe('The Pace Setter')
    expect(recap.titles.get('b')?.name).toBe('The Pace Setter')
    expect(recap.titles.get('e')?.name).toBe('Run · 0.5 miles')
    expect(recap.titles.get('stretch')?.name).toBe('The Home Stretch')
    expect(recap.titles.get('c')?.reason).toBe('Logged 3 days in a row')
    expect(recap.personal.bestDay.ids).toEqual(['2026-12-02', '2026-12-03', '2026-12-04'])
    expect(recap.titles.has('outside')).toBe(false)
  })

  it('recognizes activity leadership, standout days, and distinct participation patterns', () => {
    const recap = challengeRecap(goal([pushups, miles], [
      entry('pace', 'p', 1750, '2026-12-02'), entry('pace', 'p', 1750, '2026-12-03'),
      entry('specialist', 'm', 6), entry('power', 'p', 1900),
      entry('steady', 'p', 1, '2026-12-07'), entry('steady', 'p', 1, '2026-12-09'),
      entry('steady', 'p', 1, '2026-12-11'), entry('steady', 'p', 1, '2026-12-13'),
      entry('comeback', 'p', 1), entry('comeback', 'p', 1, '2026-12-10'),
      entry('weekend', 'p', 1, '2026-12-06'), entry('weekend', 'p', 1, '2026-12-12'),
      entry('opening', 'p', 1, period.startDate),
      entry('same-weekend', 'p', 1, '2026-12-05'), entry('same-weekend', 'p', 1, '2026-12-06'),
      entry('other-runner', 'm', 2),
    ]))
    expect(recap.titles.get('specialist')?.name).toBe('The Run Specialist')
    expect(recap.titles.get('power')?.name).toBe('The Power Shift')
    expect(recap.titles.get('comeback')?.name).toBe('The Comeback')
    expect(recap.titles.get('steady')?.name).toBe('Pushups · 4 reps')
    expect(recap.titles.get('specialist')?.reason).toBe('Led Run by 8 percentage points of the activity goal (6 miles logged)')
    expect(recap.titles.get('power')?.reason).toContain('9.5% of the goal in one day')
    expect(recap.titles.get('comeback')?.reason).toBe('Logged again after 7 days away')
  })

  it('picks one specialist by margin over the runner-up after awarding Pace Setter', () => {
    const plank = { ...pushups, id: 'plank', name: 'Plank', unit: 'minutes', target: 100 }
    const entries = [
      entry('push-leader', 'p', 3500), entry('other', 'p', 1500),
      entry('run-leader', 'm', 26), entry('other', 'm', 6),
      entry('runner-a', 'm', 4), entry('runner-b', 'm', 4),
      entry('pace', 'plank', 85),
    ]
    for (const ordered of [entries, [...entries].reverse()]) {
      const recap = challengeRecap(goal([pushups, miles, plank], ordered))
      expect(recap.titles.get('pace')?.name).toBe('The Pace Setter')
      const specialists = [...recap.titles].filter(([, title]) => title.name.endsWith(' Specialist'))
      expect(specialists).toEqual([['run-leader', {
        name: 'The Run Specialist', reason: 'Led Run by 40 percentage points of the activity goal (26 miles logged)',
      }]])
    }
  })

  it('awards Specialist to the widest activity-goal lead regardless of overall rank', () => {
    const run = { ...miles, target: 100, weight: 10 }
    const push = { ...pushups, target: 1000, weight: 90 }
    const recap = challengeRecap(goal([push, run], [
      entry('pace', 'p', 350), entry('second', 'p', 250), entry('third', 'p', 200),
      entry('runner-up', 'm', 15), entry('fourth', 'm', 40),
    ]))
    expect(recap.titles.get('pace')?.name).toBe('The Pace Setter')
    expect(recap.titles.get('fourth')).toEqual({
      name: 'The Run Specialist', reason: 'Led Run by 25 percentage points of the activity goal (40 miles logged)',
    })
    expect([...recap.titles.values()].filter(({ name }) => name.endsWith(' Specialist'))).toHaveLength(1)
  })

  it('awards streak and single-day titles to the best remaining candidates in order', () => {
    const recap = challengeRecap(goal([pushups], [
      entry('pace', 'p', 4000, '2026-12-02'),
      ...['03', '04', '05', '06'].map((day) => entry('pace', 'p', 10, `2026-12-${day}`)),
      ...['02', '03', '04'].map((day) => entry('streak', 'p', 1000, `2026-12-${day}`)),
      entry('power', 'p', 900, '2026-12-02'),
    ]))
    expect(recap.titles.get('pace')?.name).toBe('The Pace Setter')
    expect(recap.titles.get('streak')?.name).toBe('The Metronome')
    expect(recap.titles.get('power')?.name).toBe('The Power Shift')
  })

  it('gives every contributor a title and bases personal highlights on their logged totals', () => {
    const entries = Array.from({ length: 30 }, (_, i) => entry(`member-${i}`, 'p', i + 1))
    const recap = challengeRecap(goal([pushups], entries))
    const titles = [...recap.titles.values()].map(({ name }) => name)
    expect(titles).toHaveLength(30)
    expect(new Set(titles).size).toBe(30)
    expect(recap.titles.get('member-4')?.name).toBe('Pushups · 5 reps')
  })

  it('awards Daily Finisher by completed days, then capped average across days with daily targets', () => {
    const daily = { ...pushups, target: 1200, weight: 90 }
    const weekly = { ...miles, period: 'week' as const, weight: 10 }
    const challenge = {
      ...goal([daily, weekly], [
        entry('pace', 'p', 250), entry('power', 'p', 200, '2026-12-05'),
        entry('a', 'p', 100), entry('a', 'p', 100, '2026-12-03'), entry('a', 'm', 10),
        entry('b', 'p', 80), entry('b', 'p', 65, '2026-12-03'), entry('b', 'p', 30, '2026-12-05'),
      ]),
      startDate: '2026-12-02', endDate: '2026-12-05',
    }
    const recap = challengeRecap(challenge, 'b', 4)
    expect(recap.titles.get('pace')?.name).toBe('The Pace Setter')
    expect(recap.titles.get('power')?.name).toBe('The Power Shift')
    expect(recap.titles.get('b')).toEqual({
      name: 'The Daily Finisher', reason: 'Hit the daily goal 2 times · 54.9% average daily completion',
    })
    expect(recap.titles.get('a')?.name).not.toBe('The Daily Finisher')
    const fewerCompletedDays = { ...challenge, entries: challenge.entries.map((log) =>
      log.userId === 'b' && log.date === '2026-12-03' ? { ...log, amounts: [{ componentId: 'p', amount: 64 }] } : log,
    ) }
    expect(challengeRecap(fewerCompletedDays, 'a', 4).titles.get('a')?.name).toBe('The Daily Finisher')
    const weeklyOnly = { ...challenge, components: [{ ...daily, period: 'week' as const }, weekly] }
    expect([...challengeRecap(weeklyOnly, 'b', 4).titles.values()].some(({ name }) => name === 'The Daily Finisher')).toBe(false)
  })

  it('requires every activity and avoids empty awards', () => {
    expect(challengeRecap(goal([pushups, miles], [entry('a', 'p', 20000)])).completedOn).toBeNull()
    const empty = challengeRecap(goal([pushups]))
    expect([empty.mvp.ids, empty.consistent.ids, empty.bestDay.ids]).toEqual([[], [], []])
  })
})


describe('crew awards', () => {
  it('counts distinct posts, emoji, fans and photo days while excluding self-interactions and unrelated entries', () => {
    const post = (id: string, userId: string, date: string, photoUrl: string | null = null) =>
      ({ ...entry(userId, 'p', 1, date), id, photoUrl })
    const comment = (userId: string | null) => ({ id: String(userId), userId, body: 'Nice', createdAt: 0 })
    const a = post('a1', 'a', '2026-12-03', '/photo-a')
    a.comments = [comment('b'), comment('b'), comment('a'), comment(null), comment('c')]
    a.reactions = [{ emoji: '💪', userIds: ['a', 'b', 'c'] }, { emoji: '🔥', userIds: ['b'] }]
    const secondA = post('a2', 'a', '2026-12-03', '/photo-b')
    secondA.comments = [comment('b'), comment('c')]
    secondA.reactions = [{ emoji: '💪', userIds: ['c'] }]
    const thirdA = post('a3', 'a', '2026-12-04', '/photo-c')
    const b = post('b1', 'b', '2026-12-05', '/photo-d')
    b.reactions = [{ emoji: '🔥', userIds: ['c'] }]
    // Give b a wider emoji palette while c still reacts to the most posts.
    a.reactions.push({ emoji: '🎉', userIds: ['b'] })
    const outside = post('outside', 'c', '2026-11-30', '/photo-e')
    outside.comments = [comment('d')]
    outside.reactions = [{ emoji: '👀', userIds: ['d'] }]
    expect(crewAwards(goal([pushups], [a, secondA, thirdA, b, outside]))).toEqual([
      { name: 'The Chatterbox', ids: ['b', 'c'], reason: 'Commented on 2 different teammate posts' },
      { name: 'The Emoji Spammer', ids: ['b'], reason: 'Reacted with 3 different emojis' },
      { name: 'The Hype Man', ids: ['c'], reason: 'Reacted to 3 different teammate posts' },
      { name: 'The Fan Favorite', ids: ['a'], reason: 'Got reactions from 2 different teammates' },
      { name: 'The Paparazzi', ids: ['a'], reason: 'Posted workout photos on 2 different days' },
    ])
  })

  it('skips awards without activity', () => {
    expect(crewAwards(goal([pushups], [entry('a', 'p', 1)]))).toEqual([])
  })
})
