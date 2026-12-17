# Boards (kanban)

## Read first

`DESIGN.md` section 8: **K** (all of it), **T1, T3, T4**, **C50, C61, C62**, **G4, G13**, **F1**.
Component cards in `COMPONENTS.md`: `Ui::KanbanComponent`, `Ui::TableToolbarComponent`,
`Ui::NoResultsComponent`, `Ui::ButtonComponent`.
Lookbook: `spec/components/previews/ui/kanban_component_preview/`.

## Shape

Page header (see `page-header.md`, "New" is its primary action) → ONE white panel (T1, K9): the search
and filter bar as its toolbar → the columns side by side, light grey with white cards, scrolling sideways
inside the panel (K10). Board and list are two views of the same list, switched from "View ▾" (K1, C62).

## Rule → component

| Need | How | Codes |
|---|---|---|
| The panel | `Ui::KanbanComponent.new(controller: "<page>-board", test_id:)`; the page wrapper keeps `data-controller` and the live region | T1, K9 |
| Toolbar | `board.with_toolbar { render Ui::TableToolbarComponent.new(framed: true, …) }`; the filters of the list, never the column axis | C50, K1 |
| A column | `board.with_column(key:, label:, color:, total:, test_prefix:, list_id:, count_id:, has_cards:, data:)`; the cards as its block | K2, K10 |
| Count with a search on | `found:` = cards matching the search; `total:` = with the filters but without the search | K11 |
| Column without a match | `auto_collapsed: found.zero?` while a search is on; the controller never saves it | K12 |
| Collapsed by choice | `collapsed:` from the saved preference | K4, K8 |
| Searched words | card title through `board_card_title(title, params[:q])`, also in the "Show more" stream | K13 |
| Empty column | `column.with_empty { … }`; with a search on `Ui::NoResultsComponent.new(compact: true, …)` | K14, G4 |
| Note under the name | `column.with_note { … }` (e.g. "last 14 days" on done columns) | K2 |
| Show more | `column.with_footer { … Ui::ButtonComponent … }` inside a container with a stable id | K14, F1 |
| Drag, keyboard, collapse | the page controller (extends `BoardKeyboardController`): targets `column` and `card`, action `toggleCollapse`, `[data-board-list]`, `[data-board-empty]` | K3, K4 |
| Counts after a drag | the controller moves `[data-test^='<prefix>-count-']`, `[data-board-collapsed-count]` and `[data-board-total]` by ±1 | K11 |

## Never

- The bar or the columns on the page ground: one panel (T1, K9).
- A hand-written column, collapse button or "Show more": the component and `Ui::ButtonComponent` (K10, F1).
- The total alone while a search is on: it reads "found / total" (K11).
- Saving a collapse caused by the search as the person's choice (K12).
- "Nothing here" in a column while a search is on: no match, with the way to reset it (K14, G4).
- Counting cards in the DOM when a column is paginated: the total comes from the server (K11).

## Example

```erb
<%# From member/tickets/_board.html.erb. %>
<%= render Ui::KanbanComponent.new(controller: "ticket-board", test_id: "board-panel") do |board| %>
  <% board.with_toolbar { render "member/tickets/board_toolbar" } %>
  <% @columns.each do |column| %>
    <% status = column.status %>
    <% board.with_column(key: status.code, label: status.display_label, color: status.color, total: column.total,
          found: @found_counts&.fetch(status.id, 0), test_prefix: "board",
          list_id: "board_column_#{status.id}", count_id: "board_count_#{status.id}", has_cards: column.tickets.any?,
          collapsed: @collapsed_status_codes.include?(status.code), auto_collapsed: @auto_collapsed_ids.include?(status.id),
          data: { status_id: status.id, status_label: status.display_label, status_code: status.code }) do |slot| %>
      <% slot.with_empty { render "member/tickets/board_empty", status: status } %>
      <% slot.with_footer { render "member/tickets/board_column_footer", column: column } %>
      <% column.tickets.each do |ticket| %>
        <%= render "member/tickets/board_card", ticket: ticket, can_manage: can_manage, highlight: params[:q] %>
      <% end %>
    <% end %>
  <% end %>
<% end %>
```

In the controller, while a search is on:

```ruby
@found_counts = (scope.unscope(:order).where(status_id: ids).group(:status_id).count if search_q.present?)
@auto_collapsed_ids = @found_counts ? ids.reject { |id| @found_counts[id].to_i.positive? }.to_set : Set.new
```

## Reference page and what not to copy

`app/views/member/tickets/_board.html.erb` (and `member/workload/actions/_board.html.erb`). Do not copy:
- The card itself is still hand-written in `_board_card.html.erb` (priority chip, warning icons, avatar):
  there is no board card component yet (D15).
- The empty column without a search is a hand-written icon and line, not `Ui::EmptyStateComponent` (G1).
- "View all in the list" on done columns is a hand-styled link (F1).

## Checklist

- [ ] Bar and columns inside one white panel; nothing outside a panel except the page footer (T1, K9)
- [ ] Columns light grey, cards white; head with dot, name, Mono count, collapse button (K10)
- [ ] With a search on: "found / total", columns without a match collapsed and not saved, words highlighted (K11, K12, K13)
- [ ] Empty column: no-results with reset while a search is on (K14, G4)
- [ ] Drag works by mouse and by keyboard, and a collapsed column opens before taking a card (K3, K4)
- [ ] Every text from `t(...)`, in `it` and `en` (O3, O7)
- [ ] Checked at desktop width and at 390px, in English and in Italian (N6, M6)
