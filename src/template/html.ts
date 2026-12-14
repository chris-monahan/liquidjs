import { TemplateImpl, Template } from '../template'
import { HTMLToken } from '../tokens'
import { Context } from '../context'
import { Emitter } from '../emitters'

export class HTML extends TemplateImpl<HTMLToken> implements Template {
  private str: string
  public constructor (token: HTMLToken) {
    super(token)
    this.str = token.getContent()
  }
  public get blank () {
    return /^[ \t\n\v\f\r]*$/.test(this.str)
  }

  public * render (ctx: Context, emitter: Emitter): IterableIterator<void> {
    emitter.write(this.str)
  }
}

export function removeHTML (templates: Template[] = []) {
  for (let i = templates.length - 1; i >= 0; i--) {
    if (templates[i] instanceof HTML) templates.splice(i, 1)
  }
}
