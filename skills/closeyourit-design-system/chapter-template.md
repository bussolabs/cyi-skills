# <Kind of page or part>

## Read first

`DESIGN.md` section 8: **<letter>** (all of it), **<other codes>**.
Component cards in `COMPONENTS.md`: `Ui::<Name>Component`.
Lookbook: `spec/components/previews/ui/<name>_component_preview/`.

## Shape

<The parts from top to bottom, in two or three lines, each with its code.>

## Rule → component

| Need | How | Codes |
|---|---|---|
| <what the page needs> | `Ui::<Name>Component.new(<arguments>)` | <codes> |

## Never

- <A mistake already made, and what to do instead> (<code>).

## Example

```erb
<%# Taken from the reference page, renders as written. %>
```

## Reference page and what not to copy

`app/views/<path>`. Do not copy:
- <what it still gets wrong> (<code>).

## Checklist

- [ ] <A check you can tick by looking at the page or the diff> (<code>)
- [ ] Nothing outside a panel except the page footer (T1)
- [ ] Every text from `t(...)`, in `it` and `en` (O3, O7)
- [ ] Checked at desktop width and at 390px, in English and in Italian (N6, M6)
