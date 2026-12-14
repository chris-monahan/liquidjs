---
title: Whitespace Control
---

To keep source code neat and indented, we're adding spaces to our templates. LiquidJS offers whitespace control capabilities to eliminate these unwanted whitespaces in output HTML.

## via Markups

By default, all tags and output markups lines will generate a NL (`\n`), and whitespaces if there's any indentation. For example:

```liquid
{%  author = "harttle" %}
{{ author }}
```

Outputs (note the blank line):

```

harttle
```

You can include hyphens in tag syntax (`{% raw %}{{-{% endraw %}`, `-}}`, `{% raw %}{%-{% endraw %}`, `-%}`) to strip whitespace from the left or right. For example:

```liquid
{% assign author = "harttle" -%}
{{ author }}
```

Outputs:

```
harttle
```

In this case, the `-%}` strips the whitespace from the right side of the `assign` tag.

## via Options

Alternatively, LiquidJS provides these per engine options to enable whitespace control without sweeping changes of your templates:

* `trimTagLeft`
* `trimTagRight`
* `trimOutputLeft`
* `trimOutputRight`

[LiquidJS][liquidjs] will **NOT** trim any whitespace by default, aka. above options all default to `false`. For details of these options, see the [options][options].

## Blank Tags

Shopify/liquid drops the whitespace inside an `if`, `unless`, `case` or `for` tag when every branch is blank: it holds only whitespace, `assign`, `capture`, comments, and blank `if`, `unless`, `case`, `for` or `liquid` tags. Set the `suppressBlankTagWhitespace` option to do the same:

```liquid
[{% if true %}
  {% assign author = "harttle" %}
{% endif %}]
```

Outputs `[]` with `suppressBlankTagWhitespace`, and `[\n  \n]` without. Only ASCII whitespace counts as blank, and text outside these tags is kept.

## Greedy Mode

In greedy mode (enabled by the [greedy option][greedy]), all consecutive whitespace chars (including `\n`) will be trimmed. Greedy mode is enabled by default to be compliant with [shopify/liquid][shopify/liquid].

[shopify/liquid]: https://github.com/Shopify/liquid
[liquidjs]: https://github.com/harttle/liquidjs
[options]: /api/interfaces/LiquidOptions.html
[greedy]: /api/interfaces/LiquidOptions.html#greedy
