import { expect, it } from 'vitest'
import { parseGoalTemplate, templateDates } from '../shared/goal-template'

const parse = (query: string) => parseGoalTemplate(new URLSearchParams(query))

it('reads a goal from a link', () => {
  expect(parse('name=January+mix&days=31&activity=Pushups|reps|4500|day|2&activity=Running|miles|150.5|week')).toEqual({
    name: 'January mix',
    days: 31,
    start: null,
    activities: [
      { name: 'Pushups', unit: 'reps', target: 4500, period: 'day', share: 2 },
      { name: 'Running', unit: 'miles', target: 150.5, period: 'week', share: 1 },
    ],
  })
})

it('ignores a link with anything missing or out of range', () => {
  const activity = 'activity=Pushups|reps|100|day'
  for (const query of [
    '',
    'name=A&days=30',
    `days=30&${activity}`,
    `name=${'a'.repeat(61)}&days=30&${activity}`,
    `name=A&days=0&${activity}`,
    `name=A&days=1.5&${activity}`,
    `name=A&days=400&${activity}`,
    'name=A&days=30&activity=Pushups|reps|-5|day',
    'name=A&days=30&activity=Pushups|reps|many|day',
    'name=A&days=30&activity=Pushups|reps|100|hourly',
    'name=A&days=30&activity=Pushups|reps|100|day|0',
    'name=A&days=30&activity=Pushups',
    `name=A&days=30&start=soon&${activity}`,
    `name=A&days=30&${Array(21).fill(activity).join('&')}`,
  ]) expect([query, parse(query)]).toEqual([query, null])
})

it('starts today, or keeps to the dates in the link until they are over', () => {
  const dates = (query: string) => templateDates(parse(`name=A&days=31&activity=Pushups|reps|100|day${query}`)!, '2027-01-05')
  expect(dates('')).toEqual({ startDate: '2027-01-05', endDate: '2027-02-04' })
  expect(dates('&start=2027-01-01')).toEqual({ startDate: '2027-01-05', endDate: '2027-01-31' })
  expect(dates('&start=2027-02-01')).toEqual({ startDate: '2027-02-01', endDate: '2027-03-03' })
  expect(dates('&start=2026-01-01')).toEqual({ startDate: '2027-01-05', endDate: '2027-02-04' })
})
