# Detail page

## Read first

`DESIGN.md` section 8: **E** (all of it), **B11, B13**, **T3, T8, T9**, **A10, A12, A15**, **M1, M2**.
Component cards in `COMPONENTS.md`: the layout building blocks (`Ui::GridComponent`, `Ui::StackComponent`,
`Ui::SectionComponent`), `Ui::DetailsComponent`, `Ui::AuditMetaComponent`, `Ui::MarkdownComponent`.
Lookbook: `spec/components/previews/ui/details_component_preview/`.

## Shape

Page header (see `page-header.md`) → two columns from `lg`: content on the left (2/3), Details and
references on the right (1/3) (E1). One topic per panel (T3); never a panel inside a panel (A12).
The Details box: one row per fact, grey label left, value right, label above the value on phones (E23).

## Rule → component

| Need | How | Codes |
|---|---|---|
| Two columns | `Ui::GridComponent cols: 1, lg: 3, gap: 6`; left `Ui::StackComponent class: "lg:col-span-2"` | E1, T8 |
| Panel | `Ui::SectionComponent title:` (`body_class: nil` for lists that touch the edge) | T1, T3 |
| Details box | `Ui::DetailsComponent.new(title:, test_id:)` | E1, E2, E23 |
| A fact | `d.with_row(label:, value:)`; a composed value (link, badges) as the row block | E23 |
| A fact that may be missing | pass `value: nil` or skip the row: it is not drawn, never "—" | E7, E23 |
| A small action on a fact ("Manage tokens") | `with_row(action: link_to(...))`, built only when `can?` allows it | E23, F13 |
| State, priority, due date | only in Details, as a badge with a dot; changed from there | E2, E4 |
| A state banner | a row in Details, not a banner over the page | E10 |
| Long text | one panel with sections, through `Ui::MarkdownComponent` | E6, E19 |
| Links to other objects | one "Links" panel | E9 |
| Created / updated | `Ui::AuditMetaComponent` + the history dialog; inside Details via `d.with_footer` | E22 |
| Empty box | not rendered: `Ui::DetailsComponent` with no rows draws nothing | E7 |
| Broken right now | red border on that card (`highlighted` is indigo = selected) | A15 |
| Rarely needed | a collapsible panel whose subtitle says what it holds | T9 |

## Never

- Rows written by hand (`flex justify-between px-4 py-2.5`) or the ticket `_detail_row` partial: `Ui::DetailsComponent` (E23).
- Small uppercase Mono labels in the Details box: they are plain grey (A10, E23).
- A "—" row for a missing fact: no row (E7, E23).
- State, priority or dates as pills in the header (E2).
- The same value twice on the page, for example the project both under the title and in Details (E3).
- A banner over the columns for a state (E10).
- `strftime` for a date: through the locale (M10).

## Example

Details box (from `member/projects/_about_panel.html.erb`):

```erb
<%= render Ui::DetailsComponent.new(title: t("member.projects.show.about"), test_id: "project-about") do |details| %>
  <% if @project.group %>
    <% details.with_row(label: t("member.projects.show.group")) do %>
      <span class="h-2.5 w-2.5 shrink-0 rounded-[3px] <%= Ui::Colors.swatch(@project.group.color) %>"></span>
      <%= link_to @project.group.name, member_group_path(@project.group), class: "truncate text-zinc-900 hover:text-indigo-600", data: { test: "project-group" } %>
    <% end %>
  <% end %>

  <% if @project.platforms.any? %>
    <% details.with_row(label: t("member.projects.show.platforms"), test_id: "project-platforms") do %>
      <% @project.platforms.ordered.each do |platform| %>
        <%= render Ui::BadgeComponent.new(label: platform.label, color: platform.color, dot: true) %>
      <% end %>
    <% end %>
  <% end %>

  <% manage_tokens = can_manage ? link_to(t("member.projects.show.manage_tokens"), member_project_tokens_path(@project), class: "text-[11px] font-medium text-indigo-600 hover:text-indigo-700", data: { test: "project-manage-tokens" }) : nil %>
  <% details.with_row(label: t("member.projects.show.environments"), action: manage_tokens, test_id: "project-environments") do %>
    <%# the environment badges %>
  <% end %>

  <% details.with_footer do %>
    <%= render Ui::AuditMetaComponent.new(created_at: @project.created_at, created_by: @project.created_by&.name,
          updated_at: (@last_activity&.created_at || @project.updated_at), updated_by: activity_actor_name(@last_activity),
          test_id: "project-audit", data: { controller: "ui--dialog" }) do |c| %>
      <% c.with_action do %>
        <%= render Ui::ButtonComponent.new(label: t("ui.audit.view_history"), variant: :ghost, size: :sm,
              icon: "clock-rotate-left", test_id: "project-history", data: { action: "ui--dialog#open" }) %>
        <%= render "member/shared/activity_modal", subtitle: @project.name,
              history_url: history_member_project_path(@project), history_frame: Member::ProjectsController::HISTORY_FRAME %>
      <% end %>
    <% end %>
  <% end %>
<% end %>
```

Two columns of the page (from `member/projects/show.html.erb`):

```erb
<%= render Ui::GridComponent.new(cols: 1, lg: 3, gap: 6) do %>
  <%= render Ui::StackComponent.new(gap: 3, class: "lg:col-span-2") do %>
    <%# content %>
  <% end %>
  <%= render Ui::StackComponent.new(gap: 6) do %>
    <%= render "member/projects/about_panel", can_manage: can_manage %>
  <% end %>
<% end %>
```

## Reference page and what not to copy

`app/views/member/projects/_about_panel.html.erb` for the Details box; `app/views/member/ideas/show.html.erb`
with `_header` for the whole page. Do not copy:
- the Details boxes of ideas, tickets, error groups, metric groups, milestones and workload actions:
  they still use `DescriptionListComponent` or `_detail_row` (E23);
- the archived banner above the ideas columns (E10: it is a row in Details);
- `strftime` for the ideas author date (M10: through the locale, the format present in `it.yml`).

## Checklist

- [ ] Details box built with `Ui::DetailsComponent`, no hand-written rows (E23)
- [ ] No "—" row: a missing fact has no row; an empty box is not drawn (E7, E23)
- [ ] Created, updated and "View history" close the Details box, not the page (E22)
- [ ] Each value appears once on the page (E3)
- [ ] State, priority and dates only in Details (E2)
- [ ] Read first, decide after: actions follow the content they act on (E5)
- [ ] Every `data-test` id of the page before the rebuild still exists (P14)
- [ ] Checked at 390px: the right column drops below, labels sit above values (N1, N6)
