# Lists and tables

## Read first

`DESIGN.md` section 8: **C** (all of it), **T4, T5, T10, T11, T12**, **G4, G13**, **M1, M2, M7, M10**,
**F3, F4, F16**. Component cards in `COMPONENTS.md`: `Ui::TableComponent`, `Ui::TableToolbarComponent`,
`Ui::PaginationComponent`, `Ui::RowMenuComponent`, `Ui::RowActionsFormComponent`.
Lookbook templates: `spec/components/previews/ui/table_component_preview/*.html.erb`.

## Shape

One white panel holds everything, in this order (C27, C50, T4): toolbar → headers → rows → footer.

- Nothing at all yet → `Ui::EmptyStateComponent` with `framed: true`, no panel, no toolbar (G1).
- Filters on and no match → the panel stays, toolbar included (C36); `Ui::NoResultsComponent` in place
  of the table, under the toolbar. Do not use the table's `with_state(kind: :no_results)`: it lacks
  the remembered-filters reset (CYRA-694). Decided 2026-10-01; C51 in DESIGN.md is not aligned yet.
- "Add" sits in the page header actions (C61, see `page-header.md`). Never in the toolbar, never in the
  table panel.
- The toolbar is ALWAYS inside the panel (`framed: true`), on every list, also when results live in
  a Turbo frame. A bar on the page ground above a separate panel is the most repeated mistake.

## Toolbar: what goes where (decided 2026-10-01)

The bar has three places, and nothing else is ever always visible:

| Thing | Where | Never |
|---|---|---|
| Search | the field, left | — |
| Period, status, project, level… | a chip added from **"+ Filters"** (`with_filter`) | pills, segmented buttons, `with_control` |
| Show as (cards / table, board / list) | **"View ▾"**, `view_sections:` "Show as" above Group by; a saved preference is a `form:` choice, a separate page an `href:` one | a segmented switch in the bar |
| Card order (views with no column headers) | **"View ▾"**, `view_sections:` "Sort cards by", only in the cards view | a sort select in the bar |
| Group by (grouped / one list, by project…) | **"View ▾"**, `group_by:` on the toolbar | a toggle, a pill "Groups / List", buttons |
| Saved views | **"View ▾"**, `with_views`, below Group by | the Filters menu |
| Upload / Add on a list inside a detail page (a project tab: documents, milestones) | beside the section title (T5); on an index page it sits in the page header (C61) | the bar, `with_trailing` |
| List count on a detail page | beside the section title, as text; or the page's counts line if it has one (C63) | the bar |

- **Order, left to right**: search, filter chips, "+ Filters", "Clear filters", then **"View ▾" as
  the rightmost item** (the component forces it with `order-last`). Nothing after View.
- **No sort menu**: the column headers sort (C9). A "Sort ▾" select in the bar repeats them: drop it.
  The bar keeps the current `sort` by itself; never put `sort:` in `hidden:`.
- **No count in the bar**: never `count:`, never "12 issues" next to the search. Counts live only in
  the counts line of the page header (C63, T12). No other data in the bar either.
- **Period**: in monitoring, `render "member/monitoring/range_filter", range:, range_set:, test_prefix:`
  inside `with_filter(key: "range", active: range_set)`; `range_set` = custom or not the default.
  Do not add `range` to `hidden:`: the chip's select carries it.
- **Group by**: `group_by: [{ label:, hint:, href:, active:, test_id: }]`, one link per choice, the
  active one checked. Labels name what it groups by ("Similar message", "None" + hint "one list").
- **Saved views**: the param that groups (`view`, `grouped`) and `range` go in
  `SavedView::FILTER_KEYS`; the grouping param also in `SavedView.view_keys`, so a view saved with
  "Save the filters too" unticked still keeps how the list looks.

## Rows beyond the basic

| Need | How |
|---|---|
| Grouped list | ONE table; each group is a `GroupRowComponent` (`key:, label:, colspan:, count:`), rows carry `group:`; `href:` makes the name a link, `with_actions` puts a button or ⋯ on the right |
| Selection | `RowComponent select: { … }` (`:none` on a row that cannot be picked), header select cell first (C56) |
| Row inside a Turbo frame | `RowComponent frame: "_top"`, or the detail opens inside the frame |
| Extra line under a row (invite link, preview) | `DetailRowComponent colspan:` right after the row |
| Empty state, filtered no-match | outside the table, as today (see Shape); never the table's `with_state` |

## Rule → component

| Need | How | Codes |
|---|---|---|
| Panel | `<div class="rounded-lg border border-stone-200 bg-white">` around toolbar, table, pagination | C50 |
| Toolbar | `Ui::TableToolbarComponent` with `framed: true`, `url:`, `query: params[:q]`, `search_placeholder:`; no `count:`, no sort select, no `with_control` | C61, C63 |
| Filter | `toolbar.with_filter(key:, label:)` + `Ui::SelectComponent` `multiple: true, summary: true` | C4, C33, C46 |
| Saved views | `toolbar.with_views` + `Ui::SavedViewsComponent` (resource in `SavedView::FILTER_KEYS`) | C24, C37 |
| Sort | every header `HeaderComponent` with `sort: "key"`; dates and counts `initial: :desc`; controller `SORT_COLUMNS` + `sorted(...)` | C9, C31, C49 |
| Sort rows built in Ruby | `sorted_rows(rows, columns: { "key" => ->(row) { … } })` (Sortable): computed figures, payload values, top-N previews (sort the shown slice, keep the selection) | C9 |
| Two tables on one page | each its own `param:` (`containers_sort`, `processes_sort`), on the header too; a paged one also `page_param:` | C9 |
| Multi-valued column (projects, tags, phases) | no sort on that column only | C9 |
| Pagination | controller `paginate(...)`; `Ui::PaginationComponent` inside the panel | C11, C12 |
| Phone | `Ui::TableComponent` `stacked: true`; every non-name cell has `label:` | C26, C73 |
| Screen readers | `Ui::TableComponent` `label:` | C32 |
| Row opens detail | `RowComponent` `href:` + `link_label:`, plus a last `HeaderComponent.new(label: t("ui.table.open_column"), label_hidden: true)` | C49, C55 |
| Row actions | last cell `CellComponent actions: true` → `Ui::ButtonGroupComponent` of `size: :sm` buttons with `form_id:`; one `Ui::RowActionsFormComponent` per page | C21, C45, C54 |
| Add | in the page header: `h.with_actions` + `Ui::ButtonComponent variant: :primary, size: :sm, icon: "plus"`, only when `can?` allows it | C61, B12, F13 |
| Delete / Archive | `Ui::RowMenuComponent` in the actions cell, items `item_class(:danger)`; Delete opens `Ui::ConfirmDialogComponent` (see `confirm-dialog.md`) | C21, F4, F16 |
| Column with nothing to say here | `visible: false` on both `HeaderComponent` and `CellComponent` | C76 |
| Disabled / suspended row | `RowComponent faded: true`; the state cell says why | C79 |
| Numbers | `CellComponent mono: true, align: :right` | A7, M7 |
| State | `Ui::BadgeComponent` with `dot: true`; never a tinted row or cell | A5, C67, C78 |
| Dates | `mono: true` cell; the domain's existing helper (`error_time_ago`, …: no shared one yet, M11) with the full `l(...)` date in `title:`; never `strftime` | A7, M1, M2, M10, M11 |
| Secondary text | `text-gray-500`; `gray-400` only for hints and placeholders, never `gray-300` | A23 |
| Missing value | "—" in `text-gray-500`, never "0" or an empty cell | D12 |

## Never

- The toolbar on the page ground above a separate panel: it is always inside, `framed: true` (C50, T5).
- A count in the toolbar (`count:`, "12 issues"): counts live in the header counts line (C63, T12).
- A "Sort ▾" select or `sort:` in `hidden:`: the column headers sort (C9).
- Period, status or grouping as always-visible pills or segmented buttons: they go in "+ Filters" or "View ▾" (C4, C33).
- The table's `with_state(kind: :no_results)`: use `Ui::NoResultsComponent`, it resets remembered filters (G4, G13).
- A tinted row or cell for a state: a badge with a dot (A5, C67, C78).
- `strftime` for a date: through the locale (M10). `spec/config/table_dates_spec.rb` fails on it in any view with table rows.
- A count or a Board/List switch in `with_trailing`: "Show as" is a `view_sections:` choice (`board_list_view_sections` in
  `TicketsHelper` for Board/List pages), the count sits in the counts line or beside the section title (C62, C63).
- A visible "Actions" or "Open" header: use `label_hidden: true` (screen readers only, no side padding;
  `classes: "w-10"` keeps a fixed width), never `<th><span class="sr-only">` by hand (C49).
- A hand-written `<th>`: a static header is `HeaderComponent` too, `test_id:` lands on the `<th>` (C49).
- "Add" in the toolbar or in the table panel: it sits in the page header (C61).
- `turbo_confirm` on Delete: `Ui::ConfirmDialogComponent` (F16, C77).

## Example

Controller (`include Listable` comes from `Member::BaseController`):

```ruby
SORT_COLUMNS = {
  "name" => "LOWER(webhooks.name)",
  "last_delivery" => :last_delivered_at
}.freeze

remembers_filters :result, :q, :sort, only: :index

def index
  scope = visible.webhooks
  scope = scope.where(last_result: filter_ids(:result)) if filter_ids(:result).any?
  scope = scope.where("webhooks.name ILIKE ?", "%#{Webhook.sanitize_sql_like(search_q)}%") if search_q.present?
  @pagination = paginate(sorted(scope.ordered, columns: SORT_COLUMNS))
  @webhooks = @pagination.records
  @saved_views = saved_views_for("webhooks")
end
```

View body (page header omitted, see `page-header.md`):

```erb
<% filtering = params[:q].present? || params[:result].present? %>
<% if @webhooks.empty? && !filtering %>
  <%= render Ui::EmptyStateComponent.new(title: t(".empty"), body: t(".empty_body"), example: t(".empty_example"),
        icon: "paper-plane", framed: true, test_id: "webhooks-empty") %>
<% else %>
  <%= render Ui::RowActionsFormComponent.new(id: "webhook-row-actions", test_id: "webhook-row-actions") %>
  <div class="rounded-lg border border-stone-200 bg-white" data-test="webhooks-table">
    <%= render(Ui::TableToolbarComponent.new(framed: true, url: member_webhooks_path, query: params[:q],
          search_placeholder: t(".search"),
          search_test_id: "webhooks-search", test_id: "webhooks-toolbar")) do |toolbar| %>
      <% toolbar.with_filter(key: "result", label: t(".filter_result")) do %>
        <div class="w-40"><%= render Ui::SelectComponent.new(name: "result", multiple: true, summary: true,
          options: [ [ t(".ok"), "ok", "emerald" ], [ t(".failed"), "failed", "red" ] ],
          selected: params[:result], placeholder: t(".filter_result"), test_id: "filter-result") %></div>
      <% end %>
      <% toolbar.with_views do %>
        <%= render Ui::SavedViewsComponent.new(resource_type: "webhooks", views: @saved_views,
              index_helper: :member_webhooks_path, current_filters: params) %>
      <% end %>
    <% end %>
    <% if @webhooks.empty? %>
      <%= render Ui::NoResultsComponent.new(query: params[:q].presence, reset_href: member_webhooks_path,
            test_id: "webhooks-no-match", reset_test_id: "webhooks-reset") %>
    <% else %>
      <%= render(Ui::TableComponent.new(stacked: true, label: t(".title"))) do |t| %>
        <% t.with_head do %>
          <%= render Ui::TableComponent::HeaderComponent.new(label: t(".col_name"), sort: "name") %>
          <%= render Ui::TableComponent::HeaderComponent.new(label: t(".col_last_delivery"), sort: "last_delivery", initial: :desc, classes: "w-36") %>
          <%= render Ui::TableComponent::HeaderComponent.new(label: t(".col_actions"), label_hidden: true, classes: "w-28") %>
          <%= render Ui::TableComponent::HeaderComponent.new(label: t("ui.table.open_column"), label_hidden: true) %>
        <% end %>
        <%= render partial: "member/webhooks/row", collection: @webhooks, as: :webhook %>
      <% end %>
      <%= render Ui::PaginationComponent.new(pagination: @pagination, test_id: "webhooks-pagination") %>
    <% end %>
  </div>
<% end %>
```

Row partial:

```erb
<%= render Ui::TableComponent::RowComponent.new(href: member_webhook_path(webhook), link_label: webhook.name, test_id: "webhook-#{webhook.id}") do %>
  <%= render Ui::TableComponent::CellComponent.new(header: true) do %>
    <span class="block text-[13px] font-semibold text-zinc-900"><%= webhook.name %></span>
    <span class="block truncate text-[12px] text-gray-500"><%= webhook.url %></span>
  <% end %>
  <%= render Ui::TableComponent::CellComponent.new(label: t(".col_last_delivery"), mono: true, class: "text-gray-500") do %>
    <span title="<%= l(webhook.last_delivered_at, format: :long) %>"><%= error_time_ago(webhook.last_delivered_at) %></span>
  <% end %>
  <%= render Ui::TableComponent::CellComponent.new(actions: true) do %>
    <%= render Ui::ButtonGroupComponent.new(class: "border border-stone-200 bg-white divide-x divide-stone-200") do |group| %>
      <% group.with_button(label: t(".send_test"), variant: :ghost, size: :sm, icon: "paper-plane", icon_only: true,
           href: test_member_webhook_path(webhook), method: :post, form_id: "webhook-row-actions") %>
    <% end %>
    <%= render Ui::ConfirmDialogComponent.new(title: t(".delete_dialog.title", name: webhook.name), url: member_webhook_path(webhook),
          confirm_label: t(".delete"), test_id: "webhook-delete-dialog-#{webhook.id}") do |dialog| %>
      <% dialog.with_body { t(".delete_dialog.body") } %>
      <%= render Ui::RowMenuComponent.new(test_id: "webhook-menu-#{webhook.id}") do %>
        <%= dialog.menu_trigger(label: t(".delete"), icon: "trash", test_id: "webhook-delete-#{webhook.id}") %>
      <% end %>
    <% end %>
  <% end %>
<% end %>
```

The example's names (`webhooks`) are placeholders: check each key and route exists before copying.
A date format used with `l(...)` must exist in
`config/locales/it.yml`, or the page is a 500 in Italian.

## Reference page and what not to copy

`app/views/member/environments/index.html.erb`: "New" in the page header, one panel with the toolbar inside,
Edit as a row button, Delete from ⋯ through `Ui::ConfirmDialogComponent`. Do not copy its status cell:
the dot and label are written by hand, use `Ui::BadgeComponent dot: true` (A5, C67).

Some detail-page tables still have columns that do not sort: allowed, see the checklist.

## Checklist

- [ ] One panel: toolbar, headers, rows, pagination (C27, C50); toolbar `framed: true`, inside it
- [ ] Period and every narrowing choice are "+ Filters" chips; nothing always-visible but search (C61)
- [ ] Bar: no count, no sort menu, "View ▾" is the rightmost item (C9, C62, C63)
- [ ] Grouping is in "View ▾" via `group_by:`, saved views below it; grouping param saved with the view (C37, C62)
- [ ] Every column sorts except actions and multi-valued ones; dates and counts start descending (C9, C31).
      Allowed to stay unsorted (decided 2026-10-01): registers (date only, both directions), tables with fixed
      rows, and secondary columns of small tables inside a detail page.
      The sort test reads the order inside the table rows, never the whole page: filters list the same names A–Z
- [ ] Filters as chips added from "+ Filters", in the address, back to page 1, sort kept (C4, C28, C29, C35)
- [ ] Empty → `EmptyStateComponent`; filtered empty → toolbar + `NoResultsComponent` (G1, G4, C36)
- [ ] `stacked: true` and `label:` on every cell (C26, C73)
- [ ] Row opens its detail; actions in one sm button group; Delete/Archive in ⋯ (C21, C54, C55)
- [ ] Row buttons use `form_id:` + one `Ui::RowActionsFormComponent`, never a `button_to` per row (C45)
- [ ] Delete opens `Ui::ConfirmDialogComponent`, never `turbo_confirm` (F16, C77)
- [ ] "Add" in the page header, nowhere else (C61)
- [ ] No hand-written `<table>`, `<th>` styles, padding on cells or tinted rows (C48, C49, C52, C78)
- [ ] Numbers and dates in Mono; dates through the locale (A7, M10)
- [ ] Checked at 390px and in Italian (N6, M6)
