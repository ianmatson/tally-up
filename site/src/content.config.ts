import { glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { defineCollection, reference } from 'astro:content'

const article = {
  title: z.string().max(65),
  description: z.string().max(165),
}

const goals = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/goals' }),
  schema: z.object({
    ...article,
    /** The goal's name in the app. */
    goalName: z.string().max(60),
    days: z.number().int().min(1).max(366),
    /** Only for a goal tied to the calendar. */
    start: z.iso.date().optional(),
    people: z.number().int(),
    order: z.number(),
    activities: z
      .array(z.object({ name: z.string().max(60), unit: z.string().max(20), target: z.number().positive(), period: z.enum(['day', 'week', 'month']) }))
      .min(1),
  }),
})

const guides = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/guides' }),
  schema: z.object({ ...article, order: z.number(), goals: z.array(reference('goals')).default([]) }),
})

const compare = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/compare' }),
  schema: z.object({
    ...article,
    order: z.number(),
    name: z.string(),
    /** When its facts were last checked against the sources. */
    checked: z.string(),
    sources: z.array(z.object({ label: z.string(), url: z.url() })),
    rows: z.array(z.object({ what: z.string(), tally: z.string(), other: z.string() })),
  }),
})

export const collections = { goals, guides, compare }
