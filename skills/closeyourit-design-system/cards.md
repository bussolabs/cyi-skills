# Pages of cards

## Read first

`DESIGN.md` section 8: **D** (all of it), **T1, T3, T4, T10**, **A2, A5, A12**, **C50, C61, C62**, **G4, G13**.
Component cards in `COMPONENTS.md`: `Ui::CardGridComponent` and `Ui::EntityCardComponent`,
`Ui::TableToolbarComponent`, `Ui::BadgeComponent`, `Ui::NoResultsComponent`, `Ui::EntityMarkComponent`.
Lookbook: `spec/components/previews/ui/card_grid_component_preview/`.

## Shape

Page header (see `page-header.md`, "New" is its primary action) → ONE panel (T1, D19): the search and
filter bar as its toolbar → the groups, each headed by mark, name, Mono count and actions, split by a
hairline (D20, T3) → the sections to set up, small and dashed (D11) → "Show more" as its footer (D23).
Nothing sits outside a panel except the page footer (T1). The cards are items of the panel (A12).

## Rule → component

| Need | How | Codes |
|---|---|---|
| The panel | `Ui::CardGridComponent.new(test_id:, setup_test_id:)` | T1, D19 |
| Toolbar | `grid.with_toolbar { render Ui::TableToolbarComponent.new(framed: true, …) }` | C50, C61 |
| Grouping | `group_by:` on the toolbar, "By group" (default) and "None" (`grouped=none`); never always on | D20, C62 |
| A group | `grid.with_group(title:, href:, count_label:, muted:, test_id:, title_test_id:)` with `with_mark` and `with_actions`; the cards as its block | D20 |
| No grouping | one `grid.with_group(test_id:)` without `title:` | D20 |
| A card | `Ui::EntityCardComponent.new(href:, title:, key:, description:, open_label:, test_id:)` | D1, D2, D24 |
| Card states | `card.with_badges` + `Ui::BadgeComponent dot: true`: green fine, red wrong, grey unknown | A5, D3, D22 |
| Card counters | `card.with_footer` (Mono counters), `card.with_footer_end` (replaced by `open_label` on hover) | D4 |
| Hover | nothing to do: the group fades the other cards, the card lights border and name | D21, A2 |
| Sort | a "Sort cards" section in "View ▾" (`view_sections:`): cards have no column headers | C9, C62 |
| 12 at a time | controller: `limit(@card_limit + 1)`, `@more_cards`; view: `grid.with_more(href:)` with `limit` + 12, query kept | D23 |
| Filtered, nothing found | `grid.with_no_results { Ui::NoResultsComponent … }`: toolbar stays | G4, G13, C36 |
| Nothing yet | `Ui::EmptyStateComponent framed: true` instead of the panel | G1 |
| Sections not used yet | `grid.with_setup_item(label:, href:, test_id:) { mark }` | D11 |

## Never

- A group, a card or the toolbar outside the panel: only the page footer is outside (T1, D19).
- A hand-written grid, card, chip or group heading: the two components (D19, D24).
- State chips with hand-written colors: `Ui::BadgeComponent dot: true` (A5, D22).
- A shadow on hover: border and name light up (A2, D21).
- All the cards at once: 12, then "Show more" (D23).
- Grouping always on, or a toggle outside "View ▾" (D20, C62).
- A hand-written "no match" box: `Ui::NoResultsComponent` with its reset (G4, G13).
- Empty groups as full sections: dashed items at the bottom (D11).

## Example

From `member/projects/_cards.html.erb` (grouped branch, trimmed):

```erb
<%= render Ui::CardGridComponent.new(test_id: "projects-cards", setup_test_id: "projects-empty-groups") do |grid| %>
  <% grid.with_toolbar { render "toolbar" } %>
  <% if @projects.empty? %>
    <% grid.with_no_results do %>
      <%= render Ui::NoResultsComponent.new(title: t("member.projects.no_match"), query: params[:q].presence,
            reset_href: member_projects_path, test_id: "projects-no-match", reset_test_id: "projects-reset-filters") %>
    <% end %>
  <% else %>
    <% @projects.group_by(&:group).each do |group, projects| %>
      <% grid.with_group(title: group&.name || t("member.groups.ungrouped"), muted: group.nil?,
           count_label: t("member.groups.projects_count", count: projects.size),
           test_id: group ? "projects-group-#{group.id}" : "projects-ungrouped") do |section| %>
        <% section.with_mark { render Ui::EntityMarkComponent.new(record: group, size: :xs) if group } %>
        <%= render partial: "card", collection: projects, as: :project, locals: { health: @card_health } %>
      <% end %>
    <% end %>
  <% end %>
  <% if @more_cards %>
    <% grid.with_more(href: member_projects_path(request.query_parameters.merge("limit" => @card_limit + 12)), test_id: "projects-more") %>
  <% end %>
<% end %>
```

The card (from `member/projects/_card.html.erb`):

```erb
<%= render Ui::EntityCardComponent.new(href: member_project_path(project), title: project.name, key: project.key,
      description: project.description, open_label: t("member.projects.card.open"), test_id: "project-card-#{project.id}") do |card| %>
  <% card.with_mark { render Ui::EntityMarkComponent.new(record: project) } %>
  <% card.with_badges do %>
    <%= render Ui::BadgeComponent.new(label: t("member.projects.card.no_errors"), color: :green, dot: true, test_id: "project-health-errors") %>
  <% end %>
  <% card.with_footer do %>
    <span><span class="font-medium text-amber-600"><%= todo %></span> <%= t("member.projects.card.todo") %></span>
  <% end %>
<% end %>
```

## Reference page and what not to copy

`app/views/member/projects/index.html.erb` with `_cards`, `_card` and `_toolbar`, and the controller's
`index` for `@card_limit` and `@more_cards`. Do not copy the other card pages yet: Todo lists, Ideas,
area overviews and Vault still draw their grids by hand (D19, D24).

## Checklist

- [ ] One panel: toolbar, groups, sections to set up, "Show more"; nothing outside but the page footer (T1, D19)
- [ ] Grouping in "View ▾", by group by default, "None" drops the headings (D20, C62)
- [ ] 12 cards, "Show more" keeps filters, sort and grouping (D23)
- [ ] Every card is `Ui::EntityCardComponent`, states as badges with a dot (D22, D24)
- [ ] Filtered with no match → `Ui::NoResultsComponent` under the toolbar (G4, G13)
- [ ] Every `data-test` id of the page before the rebuild still exists (P14)
- [ ] Checked at desktop width and at 390px, in English and in Italian (N6, M6)
