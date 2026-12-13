export const QUICK_REACTIONS = ['👍', '🔥', '💪', '👏', '🎉', '😂', '❤️', '😮'] as const

const REDUNDANT_VARIATION_SELECTOR = /^(\p{Emoji_Presentation})️$/u

export const normalizeReaction = (emoji: string) => emoji.replace(REDUNDANT_VARIATION_SELECTOR, '$1')

export const mentionsCommissioner = (body: string) => /(?:^|[^\p{L}\p{N}_@])@(?:commissioner|commish)(?![\p{L}\p{N}_@])/iu.test(body)
