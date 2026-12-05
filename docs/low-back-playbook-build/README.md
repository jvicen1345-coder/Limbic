# Low Back Playbook build

`content/playbooks/low-back.html` is the author's Low Back Playbook artifact, served whole like
the other guides (see `src/lib/guides.ts`). `source.html` is the artifact exactly as published
(version `1796439090-010a`, sha256 `b42407b2…2df9f`), and `adapt.py` turns it into the served file:

```sh
python3 docs/low-back-playbook-build/adapt.py docs/low-back-playbook-build/source.html content/playbooks/low-back.html
```

What the script changes, and nothing else:

- **Palette.** The artifact's green palette becomes Limbic's, the same mapping the other served
  guides use (`--color-bg`, `--color-surface`, `--color-accent` and the darkened status hues),
  in light and dark. The how-to line that called the Full detail bar "green" now says "blue".
  The Library section's region tags (cervical, thoracic, lumbar…) keep their own categorical
  colours.
- **Fonts.** Plus Jakarta Sans for headings, the system UI stack for body, the system mono for
  labels. Literata and IBM Plex are no longer loaded.
- **A way back.** `← Limbic` at the start of the sticky bar, linking to `/student/playbooks`.
  Readers normally open the guide inside Limbic's shell at `/student/playbooks/low-back`
  (`inShell` in `src/lib/guides.ts`, framed by `src/components/guide/GuideFrame.tsx`), where the
  app's own breadcrumb and navigation surround it, so the link hides itself when framed.
- **Hooks for the guide checks.** The sections sit inside `<main>`, and a small script sets
  `window.playbookCites` (linked / unlinked `#ref-` citations) like every other guide.
- `noindex` on the page.

The clinical content is not edited. To update the guide, republish the artifact, replace
`source.html` with the new version, re-run the script, and update the counts on the
`low-back` entry in `src/lib/guides.ts` if sections, steps or references changed.

The artifact links out to the author's other claude.ai artifacts (the Lumbar Spine study guide
and the Library section). Those links are kept as authored.
