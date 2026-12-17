# Empty, no-results, loading and error states

## Read first

`DESIGN.md` section 8: **G** (all of it), **C12, C36, C51**, **D12**, **F21**.
Component cards in `COMPONENTS.md`: `Ui::EmptyStateComponent`, `Ui::EmptyNoteComponent`,
`Ui::NoResultsComponent`.

## Shape

Three different answers to "there is nothing here" (G4): the page has nothing yet → one framed empty
state in place of the panel; a filter found nothing → the panel and its toolbar stay, the no-results
line under the toolbar (C36); a panel has nothing → one line inside it (G10).

## Rule → component

| Situation | Component | Codes |
|---|---|---|
| The page has nothing yet | `Ui::EmptyStateComponent` with `title:`, `body:` (what it is for), `example:`, `framed: true`, an action slot only for who can act | G1, G2, G11, G12 |
| A panel or section has nothing | `Ui::EmptyNoteComponent` (one line; `hint:` only if it says what to do) | G10 |
| A search or filter found nothing | `Ui::NoResultsComponent` under the toolbar, with `query:`, `reset_href:` and a `body:` saying how many exist | G4, G13, C36 |
| Content loading | grey skeleton blocks | G7 |
| Action in progress | follow the timing checklist below, using measured progress from the operation | G7 |
| Action result | reserve success language for a confirmed result. A queued request is still waiting | G15 |
| Loading failed | an error with "Retry" | G14 |
| A value that does not exist | "—", never "0" | D12 |
| Outcome of an action | a toast bottom right, gone after 5 s; never for notifications | G15 |

Inside a table, `Ui::TableComponent` `with_state(kind: :loading | :error)` draws the last two under
the headers (C51). For empty and no results keep `EmptyStateComponent` and `NoResultsComponent`
(decided 2026-10-01: `NoResultsComponent` carries the remembered-filters reset).

## Never

- The empty welcome page when a filter is on (G4).
- Two messages that contradict each other (G3).
- A hand-drawn dashed box (G11).
- "0–0 of 0" under an empty list (C12).
- An example or a button for someone who cannot do that thing (G12).

## Example

From `member/environments/index.html.erb`: nothing yet, then filtered no-match inside the panel.

```erb
<% filtering = params[:q].present? || params[:status].present? %>
<% if @environments.empty? && !filtering %>
  <%= render Ui::EmptyStateComponent.new(title: t("member.environments.empty"), body: t("member.environments.empty_body"),
        icon: "layer-group", framed: true, test_id: "environments-empty") do |empty| %>
    <% if can_manage %>
      <% empty.with_action do %>
        <%= render Ui::ButtonComponent.new(label: t("member.environments.new"), href: new_member_environment_path,
              variant: :primary, size: :sm, icon: "plus", test_id: "environments-empty-new") %>
      <% end %>
    <% end %>
  <% end %>
<% else %>
  <div class="rounded-lg border border-stone-200 bg-white">
    <%# the toolbar, see table.md %>
    <% if @environments.empty? %>
      <%= render Ui::NoResultsComponent.new(query: params[:q].presence, reset_href: member_environments_path,
            icon: "layer-group", test_id: "environments-no-match", reset_test_id: "environments-reset-filters") %>
    <% else %>
      <%# the table %>
    <% end %>
  </div>
<% end %>
```

## Reference page and what not to copy

`app/views/member/environments/index.html.erb`. Do not copy:
- the `NoResultsComponent` without `body:`: it says how many exist in all (G13, C36);
- the empty state without `example:`: show what one looks like (G2).

## Checklist

- [ ] Empty and filtered-empty are two different branches (G4)
- [ ] The filter bar stays when there are no rows (C36)
- [ ] Every async area has empty, error and loading (G14)

- [ ] Verify each claim against the result. A skipped check reads “Check not run”. Only a completed, successful check may say “verified”. Test a failure and a pending request too (G15).
- [ ] Check the elapsed time. Show no indicator under 100 ms. Disable the trigger from 100 ms to 1 s. Add a small spinner over 1 s through 3 s. For waits over 3 s, show the actual phase in words. During a six-second agent launch, use the latest reported step or “Waiting for the agent” until a step arrives. Never invent progress. Prevent duplicate requests from the first click and restore controls when the action finishes or fails (G7).
- [ ] Cancel and Close stay quiet, with no accent color or visible shortcut (F21).
