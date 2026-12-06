/**
 * The examination guides served whole from content/playbooks/.
 *
 * These are complete HTML documents — their own stylesheet, scripts and dark-mode palette —
 * rather than content in lib/playbooks/ rendered by a React page. There are two kinds:
 *
 *  - the examination guides (neurologic, joint mobilization, muscle OINA), where every
 *    clinical value is individually sourced and the page carries the provenance machinery
 *    that says which values are measured, which are convention and which are contested;
 *  - the regional visit-flow playbooks (`layout: "visit-flow"`), the author's eval and
 *    follow-up flows built from their course materials, adapted only in palette and hooks by
 *    docs/visit-flow-playbooks/adapt.py.
 *
 * Re-expressing either in another content model would mean re-typing hundreds of values, and
 * a paraphrase that drifts by one decimal is indistinguishable from the real thing until a
 * student quotes it in an exam. So the bytes are the deliverable.
 *
 * This registry is the single source of truth for which guides exist: the route handler
 * allowlists from it, and the hub and the resources tab build their cards from it. Adding a
 * guide is one entry here plus the file.
 *
 * The counts below are asserted against the rendered document in e2e/playbooks.spec.ts, so a
 * card cannot quietly claim a reference count the page does not have.
 */
export type Guide = {
  /** URL segment under /student/guides, and the basename of the file in content/playbooks. */
  slug: string;
  name: string;
  /** The hub card's blurb — room for what makes this guide worth opening. */
  description: string;
  /** The Boards study-guide card's blurb, which has less room. */
  short: string;
  /** Sections in the document, checklist items that can be ticked, reference entries. */
  sections: number;
  items: number;
  references: number;
  /** How the document is laid out. Omitted for the examination guides, which open on a
   *  tickable competency checklist (`input[data-ck]`) and keep check-off, recall and taught
   *  state in localStorage.
   *
   *  "visit-flow" is the eval/follow-up layout: a visit toggle, a presentation filter and one
   *  card per step (`article.step`) from screen to document, with no checklist to tick. Its
   *  `items` counts those step cards, and its cards say "steps" rather than "exam items". */
  layout?: "visit-flow";
  /** Opens inside Limbic's own shell — sidebar, top bar and bottom nav kept — at
   *  /student/playbooks/<slug>, which frames the document (see GuideFrame) instead of
   *  replacing the whole window with it. The document itself is still served whole at
   *  /student/guides/<slug>, and that is what the frame loads. */
  inShell?: true;
  /** Listed on the hub and the Boards tab, but not yet published: an ordinary reader sees a
   *  "Coming soon" marker instead of a way in, and the route 404s the slug for them.
   *
   *  A site admin can open it anyway — see canReadGuide below. An unpublished guide is
   *  unfinished, not secret, and the person deciding whether it is ready is exactly the
   *  person who has to be able to read it on the real site rather than from the file. The
   *  card keeps its "Coming soon" pill for them too, so its state is never ambiguous.
   *
   *  No guide carries this flag today — every one in the registry is published. It stays
   *  because the next guide will be written before it is ready to read, and because the
   *  admin read-through above is what makes an unfinished guide reviewable on the real site
   *  rather than out of the file. Set it on a new entry; delete it to publish. */
  comingSoon?: true;
};

/** In the order the hub and the Boards tab list them: the two whole-body references first
 *  (muscle OINA and MMT, then joint mobilization), then the regions from the top of the body
 *  down — the neurologic screen, which starts at the cranial nerves, then the upper limb
 *  (shoulder, elbow, wrist and hand), the spine (thoracic, low back) and the lower limb (hip,
 *  knee, ankle). */
/* A regional guide's `name` is the region alone ("Hip", "Low Back"): the hub sits under
 * "Playbooks", so "Hip Examination Playbook" said the same thing three times. The guides
 * that are not a region — the neurologic screen, joint mobilization, muscle OINA — keep
 * names that say what they are. */
export const GUIDES: Guide[] = [
  {
    // Not a region or a technique but the whole muscular system, so its "exam items" are the
    // groups to know cold rather than steps of an examination. Built by
    // docs/oina-guide-build/build.py and published. The adversarial row check is
    // docs/oina-guide-build/verification.md.
    slug: "muscle-oina",
    name: "Muscle OINA & Manual Muscle Testing",
    description:
      "Origin, insertion, nerve and action for 177 muscles and muscle groups, head to foot, each with the manual muscle test that grades it and the substitution that fakes it. Then the same muscles the way they are actually discussed: named groups and force couples, every joint movement with its prime movers and antagonists, and every motor nerve with the picture its loss produces. Recall mode turns every table into an OINA quiz.",
    short:
      "Origin, insertion, nerve, action and the manual muscle test for 177 muscles, plus the groups, force couples and movements they work in.",
    sections: 21,
    items: 34,
    references: 101,
  },
  {
    slug: "joint-mobilization",
    name: "Joint Mobilization",
    description:
      "Not a region but a decision: whether to mobilise, where, how hard, and how you’d know it worked. Three of the conventions that decide how a mobilization is performed — the grading systems, packed positions, and the concave-convex rule — could not be traced to any reachable source. The one dose vocabulary that is defined has different outcomes at each level.",
    short:
      "Not a region but a decision. Three of the conventions behind how a mobilization is performed could not be traced to any reachable source.",
    sections: 12,
    items: 10,
    references: 18,
  },
  {
    slug: "neuro-examination",
    name: "Neurologic Examination",
    description:
      "The adult neurologic screen in the order it is performed \u2014 an order set by dependency, since each phase decides whether the next one can be believed. Carries the sensory and motor scoring the international standards actually define, the reflex scale and the Babinski\u2019s real accuracy, and 18 values flagged as untraceable rather than filled in, because much of this examination is taught everywhere and measured nowhere.",
    short:
      "The adult neurologic screen in dependency order, with 18 values flagged as untraceable rather than filled in.",
    sections: 15,
    items: 39,
    references: 12,
  },
  {
    // Slug kept from the examination guide this replaced, so readers who spent their free pick
    // on it, and links already shared, still lead here.
    slug: "shoulder-examination",
    name: "Shoulder",
    description:
      "The shoulder visit as you run it: an initial eval and a follow-up, filtered by presentation \u2014 pain overhead or a painful arc, weakness or night pain in an older adult, a stiff shoulder losing ER, instability or a thrower, or a possible serious cause. It watches the scapula, finds the critical event, tests the cuff and labrum, then routes into eight patterns treated by irritability.",
    short:
      "The shoulder eval and follow-up, filtered by presentation: scapula, critical event, cuff and labrum, then eight patterns treated by irritability.",
    sections: 10,
    items: 15,
    references: 9,
    layout: "visit-flow",
    inShell: true,
  },
  {
    slug: "elbow",
    name: "Elbow",
    description:
      "The elbow visit as you run it: an initial eval and a follow-up, filtered by presentation \u2014 stiffness after injury or surgery, lateral pain with grip, medial pain, numbness or forearm ache, a thrower or giving way, or a possible serious cause. Each step says what to do, what to say, what gets missed and when to stop and refer, then routes into eight patterns from epicondylosis to the three nerve entrapments and PLRI.",
    short:
      "The elbow eval and follow-up, filtered by presentation, from stiffness and epicondylosis to nerve entrapment and instability.",
    sections: 10,
    items: 14,
    references: 12,
    layout: "visit-flow",
    inShell: true,
  },
  {
    slug: "wrist-hand",
    name: "Wrist & Hand",
    description:
      "The wrist and hand visit as you run it: an initial eval and a follow-up, filtered by presentation \u2014 radial-side pain, numbness from thumb to ring finger, ulnar-side pain or tingling, after a fracture or cast, or an acute injury with a suspected fracture. Each step sorts trauma from overuse, neural from local and radial from ulnar, then routes into eight patterns from De Quervain\u2019s and carpal tunnel to the TFCC.",
    short:
      "The wrist and hand eval and follow-up, sorting trauma from overuse, neural from local and radial from ulnar.",
    sections: 10,
    items: 14,
    references: 8,
    layout: "visit-flow",
    inShell: true,
  },
  {
    slug: "thoracic-spine",
    name: "Thoracic Spine",
    description:
      "The mid-back visit as you run it: an initial eval and a follow-up, filtered by presentation \u2014 a stiff mid-back, rib or breathing pain, arm symptoms with elevation, postural or movement pain, or a possible visceral or serious cause. It screens the viscera first, then routes into seven patterns from mobility deficits and rib dysfunction to the movement syndromes and neurogenic thoracic outlet syndrome.",
    short:
      "The mid-back, rib and thoracic outlet eval and follow-up, with the visceral screen first and seven treatment patterns.",
    sections: 10,
    items: 13,
    references: 9,
    layout: "visit-flow",
    inShell: true,
  },
  {
    // The visit-flow playbooks (elbow, wrist-hand, thoracic-spine, low-back) are eval and
    // follow-up flows rather than examination checklists, so they carry the visit-flow layout
    // above. Each is served as authored except for Limbic's palette, fonts, a link back to the
    // hub and the citation check every guide exposes — the build script, the source artifacts
    // and their notes are in docs/visit-flow-playbooks/.
    slug: "low-back",
    name: "Low Back",
    description:
      "The low back visit as you run it: an initial eval and a follow-up, filtered by presentation \u2014 acute LBP, leg pain past the gluteal fold, recurring movement faults, buttock and PSIS pain, or a possible serious cause. Each step says what to do, what to say, what gets missed and when to stop and refer, then routes into six treatment patterns with their progression ladders, home-program handouts and a note skeleton.",
    short:
      "The low back eval and follow-up, filtered by presentation, with stop-and-refer lines and six treatment patterns.",
    sections: 10,
    items: 17,
    references: 18,
    layout: "visit-flow",
    inShell: true,
  },
  {
    // Slug kept from the examination guide this replaced, so readers who spent their free pick
    // on it, and links already shared, still lead here.
    slug: "hip-examination",
    name: "Hip",
    description:
      "The hip visit as you run it: an initial eval and a follow-up, filtered by presentation \u2014 anterior hip or groin pain, lateral trochanteric pain, buttock pain, a stiff hip in an older adult, or trauma and a possible serious cause. Each step localizes the pain and grades irritability, then routes into five patterns from OA and FAI to gluteal tendinopathy.",
    short:
      "The hip eval and follow-up, filtered by presentation, from groin and lateral pain to the stiff older hip.",
    sections: 10,
    items: 15,
    references: 11,
    layout: "visit-flow",
    inShell: true,
  },
  {
    // Slug kept from the examination guide this replaced, so readers who spent their free pick
    // on it, and links already shared, still lead here.
    slug: "knee-examination",
    name: "Knee",
    description:
      "The knee visit as you run it: an initial eval and a follow-up, filtered by presentation \u2014 anterior, medial, lateral or posterior knee pain, or acute trauma and a possible serious cause. Each step locates the pain, screens red flags and tests the ligaments and menisci, then routes into eight patterns from patellofemoral pain to the tibiofemoral rotation syndromes.",
    short:
      "The knee eval and follow-up, filtered by where it hurts: red flags, ligaments and menisci, then eight treatment patterns.",
    sections: 10,
    items: 15,
    references: 9,
    layout: "visit-flow",
    inShell: true,
  },
  {
    // Slug kept from the examination guide this replaced, so readers who spent their free pick
    // on it, and links already shared, still lead here.
    slug: "ankle-examination",
    name: "Ankle & Foot",
    description:
      "The ankle and foot visit as you run it: an initial eval and a follow-up, filtered by presentation \u2014 an acute sprain, plantar heel pain, posterior heel or Achilles pain, arch or foot-posture pain, or a possible fracture, rupture or vascular cause. It routes into seven patterns from lateral ankle sprain and plantar fasciitis to the foot-posture syndromes.",
    short:
      "The ankle and foot eval and follow-up: sprains, heel pain, tendinopathy and foot-posture syndromes.",
    sections: 10,
    items: 15,
    references: 14,
    layout: "visit-flow",
    inShell: true,
  },
];

/** What a guide's `items` count is called on its card. */
export function guideItemsLabel(guide: Pick<Guide, "layout">): string {
  return guide.layout === "visit-flow" ? "steps" : "exam items";
}

/** Where a reader opens this guide: inside the shell for an `inShell` guide, otherwise the
 *  document itself. Library search appends a `#section` to this, which the in-shell page
 *  passes through to the frame. */
export function guideHref(guide: Pick<Guide, "slug" | "inShell">): string {
  return guide.inShell ? `/student/playbooks/${guide.slug}` : guideDocumentHref(guide);
}

/** The document's own bytes, served whole by the guide route — what an in-shell guide's frame
 *  loads, and where every other guide opens. */
export function guideDocumentHref(guide: Pick<Guide, "slug">): string {
  return `/student/guides/${guide.slug}`;
}

/** The guide an in-shell page at /student/playbooks/<slug> should frame, if any. */
export function inShellGuide(slug: string): Guide | undefined {
  return GUIDES.find((guide) => guide.slug === slug && guide.inShell);
}

/** Whether this slug is in the registry at all. Separate from canReadGuide below because an
 *  unknown slug must stay a 404 for everyone, admins included — the route reaches the
 *  filesystem with it, so "is this a real guide" and "may this reader have it" are different
 *  questions and only the second one has an admin exception. */
export function isKnownGuide(slug: string): boolean {
  return GUIDES.some((guide) => guide.slug === slug);
}

/** Whether this slug may actually be served to this reader.
 *
 *  A guide marked comingSoon is a known slug that is deliberately not published yet, so for
 *  an ordinary reader it fails this the same way an unknown one does — the route gives both
 *  the same 404 rather than confirming which is which. A site admin gets through, because
 *  the flag marks work in progress rather than anything private, and judging whether a guide
 *  is ready means reading it as it will actually be served.
 *
 *  Entitlement is a separate check the route still makes on top of this one; an admin
 *  already satisfies it through the access overlay in lib/session.ts getCurrentUser(). */
export function canReadGuide(slug: string, { admin }: { admin: boolean }): boolean {
  const guide = GUIDES.find((entry) => entry.slug === slug);
  if (!guide) return false;
  return guideIsReadable(guide, admin);
}

/** The publication rule on its own, lifted clear of the registry lookup so it stays covered
 *  when — as now — every guide in the registry is published. The e2e suite used to assert
 *  that some guide was still unpublished, on the reasoning that the rule would otherwise go
 *  untested; that made finishing the last guide fail the build, which is the wrong way round.
 *  Shipping everything should not break a test. See guides.test.ts. */
export function guideIsReadable(guide: Pick<Guide, "comingSoon">, admin: boolean): boolean {
  return !guide.comingSoon || admin;
}
