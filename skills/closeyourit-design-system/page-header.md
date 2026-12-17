# Page header

## Read first

`DESIGN.md` section 8: **B** (all of it), **T1, T2, T12**, **F2, F12, F13, F21**, **O1, O9, O11**.
Component card: `Ui::PageHeaderComponent` and `Ui::StatLabelComponent` in `COMPONENTS.md`.
Lookbook: `spec/components/previews/ui/page_header_component_preview/`.

## Shape

One panel (T2): breadcrumb (only when it leads somewhere, B6) → title row with actions on the right
(B2) → one subtitle line (B1, B7) → bottom row with tabs and, at its right end, the counts (B3, T12).

## Rule → component

| Need | How | Codes |
|---|---|---|
| Header | `Ui::PageHeaderComponent.new(title:, subtitle:, breadcrumb:, counts_test_id:)`; always pass `breadcrumb:`, the component hides it on index pages | B1, B6, B20 |
| Breadcrumb | index `[{label: Resource}]`; show `[{Resource, href: index}, {item}]`; new/edit per `COMPONENTS.md` | B20, B22 |
| Counts | `h.with_counts` + `Ui::StatLabelComponent` (one per metric, `value_color:` by state); a filtering count gets `href:`; the component draws the middle dots, never add them | B3, B4, B5, B19, T12 |
| Actions | `h.with_actions` + `Ui::ButtonComponent size: :sm`; at most one `variant: :primary`, the others `:secondary_muted` with an icon | B12, F2, F21 |
| "New" on a list | `h.with_actions` + `Ui::ButtonComponent variant: :primary, size: :sm, icon: "plus"`, only when `can?` allows it | C61, F13 |
| Rare or dangerous actions | `Ui::RowMenuComponent` inside `with_actions` (the ⋯ menu) | B13, F4 |
| Object page | `h.with_mark` (entity mark) + `h.with_badges` (Mono code) | B11 |
| Tabs | `h.with_tab(...)`; least used through `h.with_more_tab(...)` | B14, B15 |
| Submit a form below | button with `form: "<form-id>"` in `with_actions` | B24 |
| Permissions | render a button only when `can?(...)` allows it | F13 |

## Never

- "New" in the toolbar or in the table panel: on a list it is the primary action of the header (C61).
- A second line under the title, prose, pills, an info bubble or a guide link (B7, B8, B10, B23).
- State, priority or due date in the header of an object page: they live in Details (E2).
- A button bar at the bottom of the page (F12).
- `title_tooltip:` on member pages: Valhalla only (V1).

## Example

Index page (from `member/environments/index.html.erb`):

```erb
<%= render Ui::PageHeaderComponent.new(
      title: t("member.environments.title"),
      subtitle: t("member.environments.help_title"),
      breadcrumb: [ { label: t("member.environments.title") } ],
      counts_test_id: "environments-counts") do |h| %>
  <% h.with_counts do %>
    <%= render Ui::StatLabelComponent.new(label: t("stats.environments"), value: @pagination.total, test_id: "environments-stat-total") %>
  <% end %>
  <% if can_manage %>
    <% h.with_actions do %>
      <%= render Ui::ButtonComponent.new(label: t("member.environments.new"), href: new_member_environment_path,
            variant: :primary, size: :sm, icon: "plus", test_id: "environments-new") %>
    <% end %>
  <% end %>
<% end %>
```

Object page (from `member/ideas/_header.html.erb`): secondary actions, one primary, the ⋯ menu last.

```erb
<%= render Ui::PageHeaderComponent.new(
      title: @idea.title,
      breadcrumb: [ { label: t("member.ideas.title"), href: member_ideas_path }, { label: @idea.title } ]) do |h| %>
  <% h.with_actions do %>
    <% if @can_edit %>
      <%= render Ui::ButtonComponent.new(label: t("member.ideas.show.edit"), href: edit_member_idea_path(@idea),
            variant: :secondary_muted, size: :sm, icon: "pen", test_id: "idea-edit") %>
    <% end %>
    <% if @can_convert %>
      <%= render Ui::ButtonComponent.new(label: t("member.ideas.show.convert"), href: new_member_idea_conversion_path(@idea),
            variant: :primary, size: :sm, icon: "wand-magic-sparkles", test_id: "idea-convert") %>
    <% end %>
    <% if @can_edit %>
      <%= render Ui::RowMenuComponent.new(test_id: "idea-menu-trigger", aria_label: t("member.ideas.show.more_menu")) do %>
        <%= button_to t("member.ideas.show.archive"), archive_member_idea_path(@idea), method: :patch,
              class: Ui::RowMenuComponent.item_class, form: { class: "block" }, data: { test: "idea-archive" } %>
      <% end %>
    <% end %>
  <% end %>
<% end %>
```

A form page puts Cancel + Submit in `with_actions`, with the form around header and panel (see `form.md`).

## Reference page and what not to copy

`app/views/member/environments/index.html.erb` (index) and `app/views/member/ideas/_header.html.erb`
(object page, with the ⋯ menu for Archive and Delete). Do not copy:
- `turbo_confirm` on the ideas Delete: it opens `Ui::ConfirmDialogComponent` (F3, F16).

## Checklist

- [ ] Title + one subtitle line + counts line (B1, B19)
- [ ] One primary button at most; header buttons `size: :sm` (B12, F2)
- [ ] Delete / Archive in the ⋯ menu (B13)
- [ ] Every text from `t(...)`, in `it` and `en` (O3, O7)
