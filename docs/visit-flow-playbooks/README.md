# Visit-flow playbooks

The author's eval/follow-up playbooks, built as claude.ai artifacts and served whole like the
other guides (see `src/lib/guides.ts`, where each carries `layout: "visit-flow"` and opens
inside Limbic's shell with `inShell`). `sources/` holds each artifact exactly as published, and
`adapt.py` turns a source into the served file in `content/playbooks/`:

```sh
python3 docs/visit-flow-playbooks/adapt.py
```

With no arguments it rebuilds every source; give a source and a destination to build one.
Shoulder, hip, knee and ankle keep the `-examination` slugs of the guides they replaced, so
readers' free picks and shared links still resolve.

| Slug | Artifact | Version | sha256 of source |
| --- | --- | --- | --- |
| `shoulder-examination` | Shoulder · Playbook, claude.ai/artifact/7DEo6u5Rmg8ja6N9osg88m | `1796516779-b8ce` | `523fa8fe…84f1a` |
| `elbow` | Elbow · Playbook, claude.ai/artifact/KHrNcU9qm9uKZ3MnZNzfGG | `1796449957-fe8f` | `9d1d44cc…1e586` |
| `wrist-hand` | Wrist & Hand · Playbook, claude.ai/artifact/SDPLXvdYNa3FtEAvPuYYMD | `1796449959-6580` | `43bc15be…851a1` |
| `thoracic-spine` | Thoracic Spine · Playbook, claude.ai/artifact/QevcvEHgHJYgHXCQYYsS7Q | `1796446249-5537` | `61156254…8f13f` |
| `low-back` | Low Back · Playbook, claude.ai/artifact/3upK8wyK5ix2X6awWWmJiL | `1796439090-010a` | `b42407b2…2df9f` |
| `hip-examination` | Hip · Playbook, claude.ai/artifact/Ls5kDzbKVEmZCd8aGnrjhw | `1796516756-21ea` | `311972dc…9c912b` |
| `knee-examination` | Knee · Playbook, claude.ai/artifact/NMHuBVsBW5DdXpwFkUZ9wj | `1796516757-e4a1` | `0b79b2c4…dce8f` |
| `ankle-examination` | Ankle & Foot · Playbook, claude.ai/artifact/9nPmzdD2E6QZbga9qrmqVw | `1796516759-fc71` | `08b04043…c388` |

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
- **No study-guide links.** The study-guide card under the masthead (or its "Study guide
  coming" placeholder), the "STUDY GUIDE ·" chips on each step and the "Study guides" list in
  the Library section are removed: they pointed at the author's claude.ai artifacts.
- `noindex` on the page.
- **Markup repair only where needed.** The Thoracic Spine and Shoulder artifacts were saved
  wrapped in a second, empty document; the script keeps the inner page.

The clinical content is not edited. Each playbook keeps its own localStorage prefix (`shpb2:`,
`elpb:`, `whpb:`, `tspb2:`, `lbpb:`, `hppb:`, `knpb:`, `afpb:`), so their saved state never collides.

To update one, republish the artifact, replace its file in `sources/`, re-run the script, and
update the counts on its entry in `src/lib/guides.ts` if sections, steps (`article.step`) or
references changed. To add one, do the same with a new slug and a new `GUIDES` entry, and add a
passage floor for it in `src/lib/library-passages.test.ts`.

The Library section's other lists (playbooks, practical reviews, references and tools, cheat
sheets) still link to the author's claude.ai artifacts, as authored.
