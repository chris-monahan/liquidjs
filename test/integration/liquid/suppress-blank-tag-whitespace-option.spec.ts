import { Liquid } from '../../../src'

describe('LiquidOptions#suppressBlankTagWhitespace', function () {
  const liquid = new Liquid({ suppressBlankTagWhitespace: true, templates: { p: 'P' } })
  const render = (tpl: string) => liquid.parseAndRenderSync(tpl)

  it('is off by default', function () {
    expect(new Liquid().parseAndRenderSync('[{% if true %}\n  {% assign a = 1 %}\n{% endif %}]')).toBe('[\n  \n]')
  })

  it('drops whitespace in blank if, unless, case and for tags', function () {
    expect(render('[{% if true %}\n  {% assign a = 1 %}\n{% endif %}]')).toBe('[]')
    expect(render('[{% unless false %}\n  {% assign a = 1 %}\n{% endunless %}]')).toBe('[]')
    expect(render('[{% case 1 %}\n{% when 1 %}\n  {% assign a = 1 %}\n{% else %} \n{% endcase %}]')).toBe('[]')
    expect(render('[{% for i in (1..2) %}\n  {% assign a = i %}\n{% else %}\n{% endfor %}]')).toBe('[]')
  })

  it('counts every branch', function () {
    expect(render('[{% if false %}\n  {% assign a = 1 %}\n{% else %}\n  \n{% endif %}]')).toBe('[]')
    expect(render('[{% if x %}\n  {% assign a = 1 %}\n{% elsif true %}\n{% endif %}]')).toBe('[]')
    expect(render('[{% if true %}\n  {% assign a = 1 %}\n{% else %}\n x \n{% endif %}]')).toBe('[\n  \n]')
  })

  it('treats assign, capture, comments, blank liquid tags and empty raw as blank', function () {
    expect(render('[{% if true %}\n  {% capture c %} x {% endcapture %}\n{% endif %}]{{ c }}')).toBe('[] x ')
    expect(render('[{% if true %}\n  {% comment %} x {% endcomment %}\n  {% # note %}\n{% endif %}]')).toBe('[]')
    expect(render('[{% if true %}\n  {% liquid\n assign a = 1\n %}\n{% endif %}]')).toBe('[]')
    expect(render('[{% if true %}\n  {% raw %}{% endraw %}\n{% endif %}]')).toBe('[]')
  })

  it('keeps whitespace next to output and other tags', function () {
    expect(render('[{% if true %}\n  {{ nil }}\n{% endif %}]')).toBe('[\n  \n]')
    expect(render('[{% if true %}\n  {% raw %} {% endraw %}\n{% endif %}]')).toBe('[\n   \n]')
    expect(render('[{% if true %}\n  {% increment n %}\n{% endif %}]')).toBe('[\n  0\n]')
    expect(render('[{% if true %}\n  {% render "p" %}\n{% endif %}]')).toBe('[\n  P\n]')
    expect(render('[{% for i in (1..2) %}\n  {% break %}\n{% endfor %}]')).toBe('[\n  ]')
  })

  it('applies to nested tags on their own', function () {
    expect(render('[{% if true %}\n  {% if true %}\n    {% assign a = 1 %}\n  {% endif %}\n{% endif %}]')).toBe('[]')
    expect(render('[{% for i in (1..1) %} y {% if true %}\n  {% assign a = 1 %}\n{% endif %} {% endfor %}]')).toBe('[ y  ]')
  })

  it('leaves other blocks and the top level alone', function () {
    expect(render('\n{% assign a = 1 %}\n[{% capture c %}\n  {% assign a = 1 %}\n{% endcapture %}]({{ c }})')).toBe('\n\n[](\n  \n)')
  })

  it('counts only ASCII whitespace as blank', function () {
    expect(render('[{% if true %}\f\v{% endif %}]')).toBe('[]')
    expect(render('[{% if true %} {% assign a = 1 %} {% endif %}]')).toBe('[  ]')
  })
})
