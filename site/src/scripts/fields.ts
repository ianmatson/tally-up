const input = (id: string) => document.getElementById(id) as HTMLInputElement

/** The number in a field, or NaN when it is empty or not above zero. */
export function positive(id: string) {
  const value = input(id).valueAsNumber
  return value > 0 ? value : NaN
}

export const text = (id: string) => input(id).value.trim()

export const show = (id: string, value: string) => {
  document.getElementById(id)!.textContent = value
}

/** Runs now, and again on every change. */
export function live(form: string, update: () => void) {
  const element = document.getElementById(form)!
  element.addEventListener('input', update)
  element.addEventListener('submit', (event) => event.preventDefault())
  update()
}
