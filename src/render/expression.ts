import { QuotedToken, RangeToken, OperatorToken, Token, PropertyAccessToken, OperatorType, operatorTypes, FilteredValueToken } from '../tokens'
import { isRangeToken, isPropertyAccessToken, isFilteredValueToken, isNumberToken, UndefinedVariableError, isOperatorToken, assert, LiquidRuntimeError, toValue, isPromise, isIterator } from '../util'
import type { Context } from '../context'
import type { UnaryOperatorHandler } from '../render'
import { isTruthy } from './boolean'
import { Drop } from '../drop'
import { Filter } from '../template/filter'
import { IdentifierToken } from '../tokens/identifier-token'
import type { ValueToken } from '../tokens'
import { LiquidRange } from '../util/liquid-range'

interface Clause {
  postfix: Token[];
  conditionPostfix: Token[];
  unknownOperator?: string;
  nextOp?: 'and' | 'or';
}

function isUnaryOperator (token: Token | undefined): token is OperatorToken {
  return !!token && isOperatorToken(token) && operatorTypes[token.operator] === OperatorType.Unary
}

function detectUnknownOperator (tokens: Token[]): string | undefined {
  let i = 0
  while (isUnaryOperator(tokens[i])) i++
  const token = tokens[i + 1]
  if (!token) return undefined
  if (isOperatorToken(token)) return isUnaryOperator(token) ? token.getText() : undefined
  const match = /^[=!<>a-z_]+/.exec(token.getText())
  return match ? match[0] : undefined
}

function conditionTokens (tokens: Token[]): Token[] {
  let end = 0
  while (isUnaryOperator(tokens[end])) end++
  const operator = tokens[end + 1]
  if (operator && isOperatorToken(operator) && !isUnaryOperator(operator)) {
    end += 2
    while (isUnaryOperator(tokens[end])) end++
  }
  return tokens.slice(0, end + 1)
}

function buildClause (tokens: Token[], nextOp?: 'and' | 'or'): Clause {
  return {
    postfix: [...toPostfix(tokens)],
    conditionPostfix: [...toPostfix(conditionTokens(tokens))],
    unknownOperator: detectUnknownOperator(tokens),
    nextOp
  }
}

function buildClauses (tokens: Token[]): Clause[] {
  const clauses: Clause[] = []
  let current: Token[] = []
  for (const token of tokens) {
    if (isOperatorToken(token) && (token.operator === 'and' || token.operator === 'or')) {
      clauses.push(buildClause(current, token.operator))
      current = []
    } else {
      current.push(token)
    }
  }
  clauses.push(buildClause(current))
  return clauses
}

function evalStep (token: Token, operands: any[], ctx: Context, lenient?: boolean): unknown {
  if (!isOperatorToken(token)) return evalToken(token, ctx, lenient)
  const r = operands.pop()
  if (operatorTypes[token.operator] === OperatorType.Unary) {
    return (ctx.opts.operators[token.operator] as UnaryOperatorHandler)(r, ctx)
  }
  const l = operands.pop()
  return ctx.opts.operators[token.operator](l, r, ctx)
}

function * resumePostfix (pending: unknown, postfix: Token[], operands: any[], start: number, ctx: Context, lenient?: boolean): Generator<unknown, unknown, unknown> {
  operands.push(yield pending)
  for (let i = start; i < postfix.length; i++) {
    operands.push(yield evalStep(postfix[i], operands, ctx, lenient))
  }
  return operands[0]
}

function evalPostfix (postfix: Token[], ctx: Context, lenient?: boolean): unknown {
  if (postfix.length === 1) return evalToken(postfix[0], ctx, lenient)
  const operands: any[] = []
  for (let i = 0; i < postfix.length; i++) {
    const result = evalStep(postfix[i], operands, ctx, lenient)
    if (isPromise(result) || isIterator(result)) return resumePostfix(result, postfix, operands, i + 1, ctx, lenient)
    operands.push(result)
  }
  return operands[0]
}

export class Expression {
  readonly postfix: Token[]
  private readonly clauses: Clause[]

  public constructor (tokens: Iterable<Token>) {
    const raw = [...tokens]
    this.postfix = [...toPostfix(raw)]
    this.clauses = buildClauses(raw)
  }
  /**
   * Returns the value, or a generator that finishes the evaluation when a Promise or iterator is met.
   */
  public evaluate (ctx: Context, lenient?: boolean, asCondition = false): unknown {
    assert(ctx, 'unable to evaluate: context not defined')
    for (let i = 0; i < this.clauses.length; i++) {
      const clause = this.clauses[i]
      if (asCondition && clause.unknownOperator !== undefined) {
        throw new LiquidRuntimeError(`Unknown operator ${clause.unknownOperator}`)
      }
      const val = evalPostfix(asCondition ? clause.conditionPostfix : clause.postfix, ctx, lenient)
      if (!clause.nextOp && this.clauses.length === 1) return val
      if (isPromise(val) || isIterator(val)) return this.resumeClauses(val, i, ctx, lenient, asCondition)
      const unwrapped = toValue(val)
      if (isPromise(unwrapped) || isIterator(unwrapped)) return this.resumeClauses(unwrapped, i, ctx, lenient, asCondition, true)
      const truthy = isTruthy(unwrapped, ctx)
      if (!clause.nextOp) return truthy
      if (clause.nextOp === 'or' && truthy) return true
      if (clause.nextOp === 'and' && !truthy) return false
    }
    return false
  }
  private * resumeClauses (pending: unknown, index: number, ctx: Context, lenient?: boolean, asCondition = false, alreadyUnwrapped = false): Generator<unknown, unknown, unknown> {
    let val = yield pending
    let clause = this.clauses[index]
    let truthy = isTruthy(alreadyUnwrapped ? val : yield toValue(val), ctx)
    if (!clause.nextOp) return truthy
    if (clause.nextOp === 'or' && truthy) return true
    if (clause.nextOp === 'and' && !truthy) return false
    for (let i = index + 1; i < this.clauses.length; i++) {
      clause = this.clauses[i]
      if (asCondition && clause.unknownOperator !== undefined) {
        throw new LiquidRuntimeError(`Unknown operator ${clause.unknownOperator}`)
      }
      val = yield evalPostfix(asCondition ? clause.conditionPostfix : clause.postfix, ctx, lenient)
      truthy = isTruthy(yield toValue(val), ctx)
      if (!clause.nextOp) return truthy
      if (clause.nextOp === 'or' && truthy) return true
      if (clause.nextOp === 'and' && !truthy) return false
    }
    return false
  }
  public valid () {
    return !!this.postfix.length
  }
}

/**
 * Evaluate `token`, preserving Drops.
 * Operators use this so `Comparable` drops (`empty`, `nil`, `blank`) and custom drops
 * are compared as drops rather than as their `valueOf()` result.
 */
export function evalToken (token: Token | undefined, ctx: Context, lenient = false): unknown {
  if (!token) return
  if (ctx.opts.rubyNumbers && isNumberToken(token)) return token.rubyValue
  if ('content' in token) return token.content
  if (isPropertyAccessToken(token)) return evalPropertyAccessToken(token, ctx, lenient)
  if (isRangeToken(token)) return evalRangeToken(token, ctx)
  if (isFilteredValueToken(token)) return evalFilteredValueToken(token, ctx, lenient)
}

function * evalFilteredValueToken (token: FilteredValueToken, ctx: Context, lenient: boolean): Generator<unknown, unknown, unknown> {
  assert(ctx.liquid, 'FilteredValueToken evaluation requires liquid instance in context')
  lenient = lenient || (ctx.opts.lenientIf && token.filters.length > 0 && token.filters[0].name === 'default')
  let val = yield token.initial.evaluate(ctx, lenient)

  for (const filterToken of token.filters) {
    const filterImpl = ctx.liquid.filters[filterToken.name]
    assert(filterImpl || !ctx.liquid.options.strictFilters, () => `undefined filter: ${filterToken.name}`)
    const filter = new Filter(filterToken, filterImpl, ctx.liquid)
    val = yield filter.render(val, ctx)
  }

  return val
}

/**
 * Evaluate `token` to the value filters and tags consume.
 * Awaits a promise returned by `Drop.valueOf()`.
 */
export function * evalTokenValue (token: Token | undefined, ctx: Context, lenient = false): Generator<unknown, unknown, unknown> {
  return yield toValue(yield evalToken(token, ctx, lenient))
}

function evalPropertyAccessToken (token: PropertyAccessToken, ctx: Context, lenient: boolean): unknown {
  if (!token.literalPath) return evalComputedPropertyAccessToken(token, ctx, lenient)
  try {
    const val = ctx._get(token.literalPath, token.literalCommands)
    return isIterator(val) ? catchUndefinedVariable(val, token, lenient) : val
  } catch (e) {
    return handleUndefinedVariable(e as Error, token, lenient)
  }
}

function * evalComputedPropertyAccessToken (token: PropertyAccessToken, ctx: Context, lenient: boolean): Generator<unknown, unknown, unknown> {
  const props: (string | number | Drop)[] = []
  const commands: boolean[] = []
  for (let i = 0; i < token.props.length; i++) {
    const prop = token.props[i]
    commands.push((!!token.variable || i > 0) && prop instanceof IdentifierToken)
    if ('content' in prop && !(prop.content instanceof Drop)) props.push(prop.content as string | number)
    else props.push((yield * evalTokenValue(prop, ctx, false)) as unknown as string | number | Drop)
  }
  try {
    if (token.variable) {
      const variable = yield evalToken(token.variable, ctx, lenient)
      return yield ctx._getFromScope(variable, props, ctx.strictVariables, commands)
    } else {
      return yield ctx._get(props, commands)
    }
  } catch (e) {
    return handleUndefinedVariable(e as Error, token, lenient)
  }
}

function * catchUndefinedVariable (lookup: unknown, token: PropertyAccessToken, lenient: boolean): Generator<unknown, unknown, unknown> {
  try {
    return yield lookup
  } catch (e) {
    return handleUndefinedVariable(e as Error, token, lenient)
  }
}

function handleUndefinedVariable (e: Error, token: PropertyAccessToken, lenient: boolean) {
  if (lenient && e.name === 'InternalUndefinedVariableError') return null
  throw (new UndefinedVariableError(e, token))
}

export function evalQuotedToken (token: QuotedToken) {
  return token.content
}

function coerceRangeBound (token: ValueToken, val: unknown): number {
  if (isNumberToken(token)) return Math.trunc(Number(token.content)) || 0
  if (val == null) return 0
  if (typeof val === 'number') {
    assert(Number.isInteger(val), 'invalid integer')
    return val || 0
  }
  if (typeof val === 'string') {
    const m = /^\s*[+-]?\d+/.exec(val)
    return m ? (Number(m[0]) || 0) : 0
  }
  assert(false, 'invalid integer')
  return 0
}

function * evalRangeToken (token: RangeToken, ctx: Context): Generator<unknown, unknown, unknown> {
  const low = coerceRangeBound(token.lhs, yield evalTokenValue(token.lhs, ctx))
  const high = coerceRangeBound(token.rhs, yield evalTokenValue(token.rhs, ctx))
  return new LiquidRange(low, high)
}

function * toPostfix (tokens: Iterable<Token>): IterableIterator<Token> {
  const ops: OperatorToken[] = []
  for (const token of tokens) {
    if (isOperatorToken(token)) {
      while (ops.length && ops[ops.length - 1].getPrecedence() > token.getPrecedence()) {
        yield ops.pop()!
      }
      ops.push(token)
    } else yield token
  }
  while (ops.length) {
    yield ops.pop()!
  }
}
