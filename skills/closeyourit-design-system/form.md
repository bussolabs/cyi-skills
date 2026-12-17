# Forms

## Read first

`DESIGN.md` section 8: **H** (all of it), **B24**, **F3, F6, F9, F10, F19, F22**, **O5, O7**, **N7**.
Component cards in `COMPONENTS.md`: `Ui::InputComponent`, `Ui::SelectComponent`, `Ui::SwitchComponent`,
`Ui::ButtonComponent`, the dialog note under `Ui::TableComponent`.

## Shape

Page header with Cancel + Submit on the right (B24) → one white panel with a two-column grid that
becomes one column on phones (H3). Full width (H4); only sign-in pages are a narrow centered box (H16).

## Rule → component

| Need | How | Codes |
|---|---|---|
| Submit in the header | `form_with ... id:` around header + panel, or `form: "<id>"` on the header button | B24, F12 |
| Grid | `grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5` (or `Ui::GridComponent cols: 1, md: 2`) | H3 |
| Long field | `wrapper_class: "md:col-span-2"` | H17 |
| Text field | `Ui::InputComponent` with `required:`, `error:`, `hint:`, `test_id:` | H2, H13 |
| Choice | `Ui::SelectComponent` (single = picker); never a native `<select>`, not even transparent under an icon | H1, H14, H15 |
| Date | no design-system date picker exists yet and `type="date"` is forbidden: stop and ask before adding a date field | H12 |
| Color / icon | partials `member/shared/_color_field` and `member/shared/_icon_field` (`ui--picker`) | H8, H19 |
| On/off that saves at once | `Ui::SwitchComponent` (no Save button) | F10, F19 |
| Short action on one thing | `<dialog>` with `ui--dialog`; with a Select inside, add `overflow-visible` | F6, N7 |
| Errors | `error:` on the field, our own words, saying what to do | O5 |
| Required | `required: true` (red asterisk); never write "(optional)" | H2 |

## Never

- A native `<select>`, also transparent under an icon: `Ui::SelectComponent` (H1, H14).
- `type="date"`: no date picker exists yet, stop and ask (H12).
- Cancel and Submit at the bottom of the page: they live in the header (B24, F12).
- "(optional)" next to a label: required fields carry the asterisk, the rest nothing (H2).
- A Save button for an on/off setting that saves at once: `Ui::SwitchComponent` (F10, F19).
- A narrow centered form outside sign-in pages (H4, H16).
- An error message written by the framework: our own words, saying what to do (O5).

## Example

From `member/environments/_form.html.erb`:

```erb
<%= form_with url: url, method: method, class: "space-y-6", data: { test: "environment-form" } do %>
  <%= render Ui::PageHeaderComponent.new(title: title, breadcrumb: breadcrumb) do |h| %>
    <% h.with_actions do %>
      <%= render Ui::ButtonComponent.new(label: t("member.environments.form.cancel"), href: member_environments_path, variant: :secondary_muted, size: :sm) %>
      <%= render Ui::ButtonComponent.new(label: submit_label, type: "submit", icon: "check", test_id: "environment-submit", size: :sm) %>
    <% end %>
  <% end %>

  <div class="rounded-lg border border-stone-200 bg-white">
    <div class="p-6">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
        <%= render Ui::InputComponent.new(name: "label", label: t("member.environments.form.label"), required: true,
              value: environment.label, test_id: "environment-label", error: @errors&.dig(:label)&.first) %>
        <%= render Ui::InputComponent.new(name: "code", label: t("member.environments.form.code"), required: true,
              value: environment.code, hint: t("member.environments.form.code_hint"), test_id: "environment-code",
              error: @errors&.dig(:code)&.first) %>
        <%= render "member/shared/color_field", record: environment, prefix: "environment", scope: "member.environments.form" %>
      </div>
    </div>
  </div>
<% end %>
```

## Reference page and what not to copy

`app/views/member/environments/_form.html.erb`: header with Cancel + Submit, one panel, two-column grid,
`InputComponent` with `error:`. Do not copy its hand-written checkboxes: for a setting that saves at
once use `Ui::SwitchComponent`; for a field submitted with the form, check whether a component exists
first (P8). `project_milestones/_form` and `project_settings/_token_form` use a native date input: do
not copy it (H12).

## Checklist

- [ ] Cancel + Submit in the header, nothing at the bottom (B24, F12)
- [ ] Two columns from 768px, one below; long fields span both (H3, H17)
- [ ] No native select or date picker (H1, H12, H14)
- [ ] Required marked with the asterisk only (H2)
- [ ] Every field has `autocomplete` / `inputmode` where it applies (H13)
- [ ] Every label, hint, placeholder and error from `t(...)` (O7)
