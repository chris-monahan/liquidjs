import { getPerformance } from './performance'
import { ResourceLimitError } from './error'

export class Limiter {
  private message: string
  private base = 0
  protected limit: number
  constructor (resource: string, limit: number) {
    this.message = `${resource} limit exceeded`
    this.limit = limit
  }
  use (count: number) {
    if (+count > 0) {
      if (this.base + +count > this.limit) throw new ResourceLimitError(this.message)
      this.base += +count
    }
  }
  check (count: number) {
    if (+count > 0) {
      if (+count > this.limit) throw new ResourceLimitError(this.message)
    }
  }
}

export class TimeLimiter extends Limiter {
  check (now?: number) {
    if (this.limit !== Infinity) super.check(now ?? getPerformance().now())
  }
}
