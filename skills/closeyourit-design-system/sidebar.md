# Sidebar

## Read first

`DESIGN.md` section 8: **I** (all of it), **A1, A19**, **B22**, **N2**, **O9, O13**, **V1**; the
"Sidebar (signature)" and "Mobile nav" notes in the components part of `DESIGN.md`.
Component card in `COMPONENTS.md`: `Ui::NavLinkComponent`, `Ui::ChangelogComponent`.
Lookbook: `spec/components/previews/ui/nav_link_component_preview/`.

## Shape

One white panel, the same on every page (A1, I12), top to bottom: the brand → the pinned entries
(Home, My work, Approvals, Conversations, To do) with a count where something waits (I1, I2) → the
sections Work, System, Account under mono labels, each with its groups and simple entries → Guides
(I4) → version and "What's new" (I18) → the button that shrinks it to icons on desktop (I5).
Below 768px it is a drawer opened from the bottom bar (N2, I13).

The sidebar is data, not markup: `Navigation::Group` (`app/models/navigation/group.rb`) says which
nodes exist and in which section; the `Member::Nav*ItemsHelper` modules declare each node's entries;
`member/_nav_sidebar`, `_nav_tree` and `_nav_group` only draw them. Adding a page never touches the views.

## Rule → component

| Need | How | Codes |
|---|---|---|
| A page inside an existing group | one hash in that group's `*_items` method (`nav_work_items_helper.rb`, `nav_system_items_helper.rb`, `nav_account_items_helper.rb`): `label:` (i18n key), `path:`, `icon:`, `test:`, `visible:`, `active:` | I3, I12 |
| Who sees it | `visible:` from a permission or feature check; a group whose leaves are all hidden disappears by itself | I6, F13 |
| It lights up | `active:` from `controller.controller_path`; the group opens by itself when it holds the page | I12 |
| Its area in the breadcrumb | the controller path in `Navigation::Group::MEMBERSHIP` under its node | B22 |
| A new group | `REGISTRY` entry (`icon:`, `section:`, `children: true`), its `*_items` method, the line in `node_definitions`, its landing in `GROUP_OVERVIEWS`, the label `member.nav.group_<id>` in `it` and `en` | I3, I10, A19 |
| A group with one page | `children: false`: the name goes straight to the page | I10 |
| An area whose pages list their own sections | `subnav: true` (Administration) | I17 |
| A pinned entry | only the five of I1; its count through `nav_item_badge` (heavy counts in a lazy frame) | I1, I2 |
| The label | the same word as the title of the page it opens; an Italian name | O9, O13 |
| One row | `Ui::NavLinkComponent` with `size: :top`, `:leaf`, `:flyout`, `:footer` or `:account`; never a hand-written link | I19 |
| Icon-only mode | nothing to do: `Ui::NavLinkComponent` keeps the name for screen readers and as a hover title | I5, I19 |

## Never

- A page with no entry and no `MEMBERSHIP` line: the breadcrumb loses its area and `group_coverage_spec` fails (B22).
- A sidebar that changes with the page: there is one, the same everywhere (I12).
- A group left with only its overview: it is not rendered, do not force it (I6).
- A group with one page: make it a simple entry (I10).
- A label that differs from the page title, or an English area name (O9, O13).
- A sixth pinned entry (I1).
- A hand-written `<a>` row in the views: `Ui::NavLinkComponent` (I19).
- Indigo for anything but the current item and the current-area mark (A3, A19).

## Example

A page inside the Product group (from `app/helpers/member/nav_work_items_helper.rb`):

```ruby
# app/helpers/member/nav_work_items_helper.rb, product_items
{ label: "member.nav.ideas", path: member_ideas_path, icon: "lightbulb",
  test: "member-nav-ideas", visible: true, active: cp.start_with?("member/ideas") },
```

Its area for the breadcrumb (from `app/models/navigation/group.rb`, `MEMBERSHIP`), and the label in
`config/locales/member/it.yml` and `en.yml` under `member.nav`:

```ruby
"product" => %w[member/tickets member/ideas ...],
```

How the views draw a leaf (from `member/_nav_group.html.erb`), for reference only:

```erb
<%= render Ui::NavLinkComponent.new(label: item.label, path: item.path, active: item.active, size: :leaf,
      test_id: item.test) %>
```

## Reference page and what not to copy

`app/helpers/member/nav_work_items_helper.rb` (`product_items`) for a group's entries,
`app/models/navigation/group.rb` for nodes and membership, `member/_nav_sidebar.html.erb` for the
frame. Do not copy:
- the Valhalla sidebar (`layouts/valhalla.html.erb`): a dark rail with its own rules, Valhalla only (V1);
- the group mark: A19 wants a small colored square beside each group name, the sidebar does not draw it yet.

## Checklist

- [ ] The new page has its entry, or a link where it is needed when it lives outside the sidebar (I11)
- [ ] Its controller path is in `MEMBERSHIP`: `spec/models/navigation/group_coverage_spec.rb` is green (B22)
- [ ] `visible:` follows the permission of the page it opens (F13)
- [ ] The label equals the page title, in `it` and `en`: `spec/i18n/nav_page_titles_spec.rb` is green (O9, O13)
- [ ] Checked expanded, icon-only and as a drawer at 390px (I5, I19, N2)
