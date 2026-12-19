import { tick } from 'svelte'
import { activeMention, completeMention, startMention, type MentionOption } from './mentions'

type Field = HTMLInputElement | HTMLTextAreaElement
type Config = {
  element: () => Field | null | undefined
  text: () => string
  setText: (text: string) => void
  /** The field's character limit, so a tag is never inserted only to be cut off. */
  limit: number
  /** Who a typed query could mean. */
  options: (query: string) => MentionOption[]
}

/** Tag suggestions for a text field: tracks the tag being typed at the caret and writes the chosen handle in. */
export class MentionComposer {
  /** Where the caret sits while the field has focus and nothing is selected. */
  caret = $state<number | null>(null)
  /** The highlighted suggestion. */
  active = $state(0)
  #dismissedAt = $state<number | null>(null)
  #config: Config

  readonly mention = $derived.by(() => (this.caret === null ? null : activeMention(this.#config.text(), this.caret)))
  readonly options = $derived.by(() => (this.mention && this.mention.start !== this.#dismissedAt ? this.#config.options(this.mention.query) : []))

  constructor(config: Config) {
    this.#config = config
  }

  /** Call on anything that can move the caret: keyup, click, select, focus and blur. */
  sync = () => {
    const el = this.#config.element()
    this.caret = el && document.activeElement === el && el.selectionStart === el.selectionEnd ? el.selectionStart : null
    if (this.caret === null || !activeMention(el!.value, this.caret)) this.#dismissedAt = null
  }

  input = () => {
    this.active = 0
    this.sync()
  }

  pick = (option: MentionOption) => {
    if (!this.mention || this.caret === null) return
    return this.#apply(completeMention(this.#config.text(), this.mention.start, this.caret, option.handle, this.#config.limit))
  }

  /** Types an @ at the caret, or reopens the suggestions for a tag the caret is already on. */
  start = () => {
    const text = this.#config.text()
    const el = this.#config.element()
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? start
    if (start === end && activeMention(text, start)) return this.#apply({ text, caret: start })
    return this.#apply(startMention(text, start, end, this.#config.limit))
  }

  /** Lets the suggestions use the key. True when they did, so the field should not also act on it. */
  keydown(event: KeyboardEvent): boolean {
    if (event.isComposing || !this.options.length || !this.mention) return false
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step) {
      event.preventDefault()
      this.active = (this.active + step + this.options.length) % this.options.length
      return true
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
      event.preventDefault()
      void this.pick(this.options[this.active] ?? this.options[0])
      return true
    }
    if (event.key === 'Escape') {
      // Closes the suggestions only, not whatever holds the field.
      event.preventDefault()
      event.stopPropagation()
      this.#dismissedAt = this.mention.start
      return true
    }
    return false
  }

  async #apply(edit: { text: string; caret: number } | null) {
    if (!edit) return
    this.#config.setText(edit.text)
    this.#dismissedAt = null
    this.active = 0
    await tick()
    const el = this.#config.element()
    el?.focus()
    el?.setSelectionRange(edit.caret, edit.caret)
    this.caret = edit.caret
  }
}
