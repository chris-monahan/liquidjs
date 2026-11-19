import { isBlank, Arguments } from '../template'
import { isValueToken, toEnumerable, toValue } from '../util'
import { LiquidRange } from '../util/liquid-range'
import { createScope } from '../context/scope'
import { ValueToken, Liquid, Tag, evalToken, Emitter, Hash, TagToken, TopLevelToken, Context, Template, ParseStream, FilteredValueToken } from '..'
import { TablerowloopDrop } from '../drop/tablerowloop-drop'
import { Parser } from '../parser'

export default class extends Tag {
  get blank () { return isBlank(this.templates) }
  variable: string
  args: Hash
  templates: Template[]
  collection: ValueToken | FilteredValueToken
  constructor (tagToken: TagToken, remainTokens: TopLevelToken[], liquid: Liquid, parser: Parser) {
    super(tagToken, remainTokens, liquid)
    const variable = this.tokenizer.readIdentifier()
    this.tokenizer.skipBlank()

    const predicate = this.tokenizer.readIdentifier()
    const collectionToken = this.tokenizer.readValue()
    if (predicate.content !== 'in' || !collectionToken) {
      throw new Error(`illegal tag: ${tagToken.getText()}`)
    }

    this.variable = variable.content
    this.collection = collectionToken
    this.args = new Hash(this.tokenizer, liquid.options.keyValueSeparator)
    this.templates = []

    let p
    const stream: ParseStream = parser.parseStream(remainTokens)
      .on('start', () => (p = this.templates))
      .on('tag:endtablerow', () => stream.stop())
      .on('template', (tpl: Template) => p.push(tpl))
      .on('end', () => {
        throw new Error(`tag ${tagToken.getText()} not closed`)
      })

    stream.start()
  }

  * render (ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
    const val = yield toValue(yield evalToken(this.collection, ctx))
    if (val instanceof LiquidRange) ctx.memoryLimit.use(val.length)
    let collection = toEnumerable(val)
    const args = (yield this.args.render(ctx)) as Record<string, any>
    const offset = args.offset || 0
    const end = (args.limit === undefined) ? collection.length : Math.max(offset + args.limit, 0)

    collection = collection.slice(Math.max(offset, 0), end)
    const cols = args.cols || collection.length

    const r = this.liquid.renderer
    const tablerowloop = new TablerowloopDrop(collection.length, cols, this.collection.getText(), this.variable)
    const scope = createScope({ tablerowloop })
    ctx.push(scope)
    try {
      for (let idx = 0; idx < collection.length; idx++, tablerowloop.next()) {
        scope[this.variable] = collection[idx]
        if (tablerowloop.col0() === 0) {
          if (tablerowloop.row() !== 1) emitter.write('</tr>')
          emitter.write(`<tr class="row${tablerowloop.row()}">`)
        }
        emitter.write(`<td class="col${tablerowloop.col()}">`)
        ctx.continueCalled = ctx.breakCalled = false
        yield r.renderTemplates(this.templates, ctx, emitter)
        emitter.write('</td>')
        if (ctx.breakCalled) break
      }
      if (collection.length) emitter.write('</tr>')
    } finally {
      ctx.continueCalled = ctx.breakCalled = false
      ctx.pop()
    }
  }

  public * children (): Generator<unknown, Template[]> {
    return this.templates
  }

  public * arguments (): Arguments {
    yield this.collection

    for (const v of Object.values(this.args.hash)) {
      if (isValueToken(v)) {
        yield v
      }
    }
  }

  public blockScope (): string[] {
    return [this.variable, 'tablerowloop']
  }
}
