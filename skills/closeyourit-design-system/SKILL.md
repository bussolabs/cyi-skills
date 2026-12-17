---
name: closeyourit-design-system
description: "Design system for closeyourit-rails member and Valhalla pages: tables, cards, kanban boards, forms, detail pages, page headers, empty, loading and error states, Ui:: components. Use when creating, rebuilding or reviewing such a page or editing ERB under app/views; also «rifai la pagina»."
---

# CloseYourIt design system

Every path in this skill is relative to the `closeyourit-rails` repository
(`$CLOSEYOURIT_REPOS_ROOT/apps/closeyourit/closeyourit-rails`).

The rules live in `DESIGN.md` (repo root, symlink to `../closeyourit-docs/DESIGN.md`), section 8,
each with a code (A1…W1); this skill points to them. It says, per kind of page, which codes to
read, which `Ui::` piece implements each one, which page to start from, and what not to copy.

## Steps

1. **Pick the chapter** for what you are building and read it whole:

   | Building | Chapter |
   |---|---|
   | A list, a table, a matrix | `table.md` |
   | A page of cards with filters (projects, lists, areas) | `cards.md` |
   | A board with columns (tickets, workload actions) | `kanban.md` |
   | A new or edit form, a dialog with fields | `form.md` |
   | The top of any page (title, actions, tabs, counts) | `page-header.md` |
   | The page of one object | `detail.md` |
   | Nothing yet, no results, loading, error | `states.md` |
   | Delete or any gesture that cannot be undone | `confirm-dialog.md` |
   | A new page in the menu, a new area, anything in the sidebar | `sidebar.md` |

   A list page needs `page-header.md` + `table.md` + `states.md`; a form needs `page-header.md` + `form.md`;
   a card page needs `page-header.md` + `cards.md` + `states.md`; a board needs `page-header.md` + `kanban.md` + `states.md`.

2. **Read the DESIGN.md sections the chapter names**, in full. Codes are short: read every one,
   including those that seem not to apply.
3. **Everything sits in a panel.** Header, tables, cards, toolbars, groups; the page ground holds
   only the page footer with the signature (T1).
4. **Build only with `Ui::` components.** Signatures: the component's `.rb` and `app/components/COMPONENTS.md`;
   live examples: Lookbook previews in `spec/components/previews/ui/`.
5. **Tick the chapter checklist** and cite the codes you applied in the commit message.
6. **Look at the page** in development, at desktop width and at 390px, in English and in Italian
   (N6, M6). Browser: the `ego-browser` skill only.

**Fatto quando:** checklist ticked, codes cited in the commit, page seen at both widths in both languages.

## Every chapter has the same seven sections

All seven, in this order (`tests/test_design_system_chapters.py` in this repo checks it). Copy `chapter-template.md`.

| Section | Holds |
|---|---|
| `## Read first` | the `DESIGN.md` codes to read in full and the `COMPONENTS.md` cards |
| `## Shape` | the order of the parts, top to bottom, in two or three lines |
| `## Rule → component` | one row per need: which `Ui::` piece and which arguments, with its codes |
| `## Never` | the mistakes already made, each with its code |
| `## Example` | ERB that renders as written, taken from the reference page |
| `## Reference page and what not to copy` | the page to start from and what it still gets wrong |
| `## Checklist` | boxes to tick before the commit, each with its code |

## Adding a component or a kind of page

The work is done only when every piece exists, in this order:

1. **The rule** in `DESIGN.md` section 8, with a new code in the right letter (decided with the user).
2. **The component** under `app/components/ui/`, with its spec in `spec/components/ui/` written first.
3. **The Lookbook preview** in `spec/components/previews/ui/`, with real-looking Italian content.
4. **The card** in `app/components/COMPONENTS.md`: signature, arguments, what it never does.
5. **The chapter** in this skill (new file from `chapter-template.md`, or a row in an existing one),
   and its line in the Steps table above.
6. **The reference page** migrated to it, so the chapter can point to a page that is right.

**Fatto quando:** all six pieces exist and the new chapter is routed from the Steps table.

## Rebuilding an existing page

- First an artifact of yes/no ideas with a live sample of the page, then code (P1, P12).
- Every existing control stays where it is unless it got its own yes to be removed or moved (P2, P11).
- Keep every existing `data-test` id (P14).

**Fatto quando:** artifact answered, only controls with their own yes changed, every `data-test` id kept.

## When sources disagree

`DESIGN.md` section 8 > the component's `.rb` > `COMPONENTS.md` > `docs/regole-pagine.md` > any
existing page. Existing pages are examples, not truth: each chapter lists what its reference page
gets wrong.

Known drift. Find it with the search, since a count written here goes stale within days:
- Confirms still on `turbo_confirm` (F16 wants `Ui::ConfirmDialogComponent`, see `confirm-dialog.md`):
  `grep -rl turbo_confirm app/views`.
- Hand-written `<th>` (C49): `grep -rln "<th" app/views`. The errors "Trend" column keeps one on
  purpose: it carries a `title` tooltip the header component cannot set yet.
- Seen on 2026-10-01, check the page before relying on it: Ideas and Workload actions with "New" in
  the page header and nothing in the bar; a count in the bar (C63) on the vault variable search.
- Milestones and Documents are project tabs: "New" / "Upload" sit beside the section title (T5), by the
  user's choice of 2026-10-01, since the page header there belongs to the project.
