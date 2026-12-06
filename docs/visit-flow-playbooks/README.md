# Visit-flow playbooks

The author's eval/follow-up playbooks, built as claude.ai artifacts and served whole like the
other guides (see `src/lib/guides.ts`, where each carries `layout: "visit-flow"` and opens
inside Limbic's shell with `inShell`). `sources/` holds each artifact exactly as published, and
`adapt.py` turns a source into the served file in `content/playbooks/`:

```sh
python3 docs/visit-flow-playbooks/adapt.py
```

With no arguments it rebuilds every source; give a source and a destination to build one.

| Slug | Artifact | Version | sha256 of source |
| --- | --- | --- | --- |
| `elbow` | Elbow · Playbook, claude.ai/artifact/KHrNcU9qm9uKZ3MnZNzfGG | `1796449957-fe8f` | `9d1d44cc…1e586` |
| `wrist-hand` | Wrist & Hand · Playbook, claude.ai/artifact/SDPLXvdYNa3FtEAvPuYYMD | `1796449959-6580` | `43bc15be…851a1` |
| `thoracic-spine` | Thoracic Spine · Playbook, claude.ai/artifact/QevcvEHgHJYgHXCQYYsS7Q | `1796446249-5537` | `61156254…8f13f` |
| `low-back` | Low Back · Playbook, claude.ai/artifact/3upK8wyK5ix2X6awWWmJiL | `1796439090-010a` | `b42407b2…2df9f` |

What the script changes, and nothing else:

- **Palette.** The artifact's green palette becomes Limbic's, the same mapping the other served
  guides use (`--color-bg`, `--color-surface`, `--color-accent` and the darkened status hues),
  in light and dark. The how-to line that called the Full detail bar "green" now says "blue".
  The Library section's region tags (cervical, thoracic, lumbar…) keep their own categorical
  colours.
- **Fonts.** Plus Jakarta Sans for headings, the system UI stack for body, the system mono for
  labels. Literata and IBM Plex are no longer loaded.
- **A way back.** `← Limbic` at the start of the sticky bar, linking to `/student/playbooks`.
  Readers normally open these inside Limbic's shell at `/student/playbooks/<slug>` (framed by
  `src/components/guide/GuideFrame.tsx`), where the app's own breadcrumb and navigation
  surround them, so the link hides itself when framed.
- **Hooks for the guide checks.** The sections sit inside `<main>`, and a small script sets
  `window.playbookCites` (linked / unlinked `#ref-` citations) like every other guide.
- `noindex` on the page.
- **Markup repair only where needed.** The Thoracic Spine artifact was saved wrapped in a second,
  empty document; the script keeps the inner page.

The clinical content is not edited. Each playbook keeps its own localStorage prefix (`lbpb:`,
`elpb:`, `whpb:`, `tspb2:`), so their saved state never collides.

To update one, republish the artifact, replace its file in `sources/`, re-run the script, and
update the counts on its entry in `src/lib/guides.ts` if sections, steps (`article.step`) or
references changed. To add one, do the same with a new slug and a new `GUIDES` entry, and add a
passage floor for it in `src/lib/library-passages.test.ts`.

The artifacts link out to the author's other claude.ai artifacts (each region's study guide and
the Library section). Those links are kept as authored.
