/** Enough of `cloudflare:workers` to load the Worker in Node. */
export class DurableObject {
  constructor(
    protected ctx: unknown,
    protected env: unknown,
  ) {}
}
