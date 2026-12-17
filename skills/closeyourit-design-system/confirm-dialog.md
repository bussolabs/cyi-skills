# Confirming a gesture that cannot be undone

## Read first

`DESIGN.md` section 8: **F3, F4, F6, F16**, **C21, C77**, **B13**, **O5**.
Component card in `COMPONENTS.md`: `Ui::ConfirmDialogComponent`, `Ui::RowMenuComponent`.
Lookbook: `spec/components/previews/ui/confirm_dialog_component_preview/`.

## Shape

The trigger (a row ⋯ item, a header ⋯ item) → a native dialog over the page: a title that names the
thing, one short text that says what disappears with it, then "Cancel" and the red button on the
right (F16). Always a dialog: never the browser box, never a separate confirmation page.

## Rule → component

| Need | How | Codes |
|---|---|---|
| The dialog | `Ui::ConfirmDialogComponent.new(title:, url:, confirm_label:, method: :delete, test_id:)` around the trigger | F3, F16, C77 |
| Title | names the thing: `t(".delete_dialog.title", label: record.label)` → "Delete the Staging environment?" | F16 |
| What disappears | `dialog.with_body { t(".delete_dialog.body") }`: what goes with it, and that it cannot be undone | F16, O5 |
| Trigger in a ⋯ menu | `<%= dialog.menu_trigger(label:, icon: "trash", test_id:) %>` inside `Ui::RowMenuComponent`, the menu inside the dialog block | C21, F1, F4 |
| Trigger as a visible row button | `<%= dialog.button_trigger(label:, icon:, test_id:) %>`: the button keeps its place on the row (Revoke, Restore, Unlink); `method:` on the dialog for a non-delete gesture (user's choice, 2026-10-02) | F16, P2 |
| Archive (it can be undone) | no dialog: the menu item sends the gesture directly | F3 |
| Tests | the red button is `data-test="<test_id>-confirm"`; under rack_test reach it with `visible: :all` | P14 |
| Several gestures in one ⋯ menu (one Restore per version) | each dialog gets `dialog_id:` and renders outside the menu (a partial next to it); the item is `Ui::ConfirmDialogComponent::RemoteTriggerComponent.new(dialog_id:, label:, test_id:)`. Example: `member/shared_secrets/_rollback_dialogs` | F16, C77 |
| Extra fields the server checks | `params:` on the dialog, e.g. `params: { confirmation_digest: impact["digest"] }`; `confirm=1` is added for you | F16 |
| Server confirmation | the red button already sends `confirm=1` (CYRA-728): never add `params: { confirm: 1 }` to the trigger | F16 |

## Never

- `turbo_confirm` or `data-turbo-confirm`: the browser box (F16).
- A separate confirmation page (F16, decided 2026-10-01).
- A title that does not name the thing ("Are you sure?") (F16).
- The dialog inside the ⋯ menu: a closed `<details>` hides it; the menu goes inside the dialog block (C77).
- A hand-written `<dialog>` for a confirmation: `Ui::ConfirmDialogComponent` (F16).
- A hand-written `<button>` as the trigger: `dialog.menu_trigger`; `design_system_guards_spec` fails otherwise (F1).

## Example

From `member/environments/index.html.erb`, the actions cell of a row:

```erb
<%= render Ui::ConfirmDialogComponent.new(title: t("member.environments.delete_dialog.title", label: environment.label),
      url: member_environment_path(environment), confirm_label: t("member.environments.delete"),
      test_id: "environment-delete-dialog-#{environment.id}") do |dialog| %>
  <% dialog.with_body { t("member.environments.delete_dialog.body") } %>
  <%= render Ui::RowMenuComponent.new(test_id: "environment-menu-#{environment.id}") do %>
    <%= dialog.menu_trigger(label: t("member.environments.delete"), icon: "trash", test_id: "environment-delete-#{environment.id}") %>
  <% end %>
<% end %>
```

## Reference page and what not to copy

`app/views/member/environments/index.html.erb`. Copy this page, not the other deletes: the views listed by
`grep -rl turbo_confirm app/views` and the separate confirmation pages under
`app/views/member/project_moves` and `app/views/member/monitoring/server_tokens` are the old pattern (F16).

## Checklist

- [ ] Every delete opens `Ui::ConfirmDialogComponent`, no `turbo_confirm` left in the diff (F3, F16)
- [ ] The title names the thing; the body says what disappears and that it cannot be undone (F16)
- [ ] Delete sits in the ⋯ menu, the menu inside the dialog block (C21, C77)
- [ ] Title and body from `t(...)`, in `it` and `en` (O3, O7)
- [ ] A test opens nothing and clicks `<test_id>-confirm` (P14)
