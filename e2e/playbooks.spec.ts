import { test, expect } from "@playwright/test";
import { playbookTaughtCells } from "@/lib/playbook-taught";
import {
  ALL_PLAYBOOKS,
  PLAYBOOKS,
  UNVERIFIED_PLAYBOOKS,
  playbookChecklist,
  playbookChecklistRows,
  type PlaybookBlock,
} from "@/lib/playbook-content";
import { parsePlaybookInline } from "@/lib/playbook-inline";
import { GUIDES, canReadGuide, guideDocumentHref, guideHref, guideItemsLabel, isKnownGuide, type Guide } from "@/lib/guides";
import { grantLimbicStudent, signUpAndEnterApp } from "./helpers";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Limbic Playbooks — the content bank (lib/playbooks/*) and the page that renders it
 * (app/(app)/student/playbooks).
 *
 * The data checks matter because a playbook is a few hundred hand-authored table rows: a
 * row with one cell too few silently renders a short row, a duplicated checklist id
 * silently ties two items to the same saved tick, and a figure block naming an id no
 * component answers to silently drops the drawing. None of those throw, so nothing but a
 * check like this catches them.
 */

function everyBlock(): { playbook: string; section: string; block: PlaybookBlock }[] {
  return ALL_PLAYBOOKS.flatMap((playbook) =>
    playbook.sections.flatMap((section) =>
      section.blocks.map((block) => ({ playbook: playbook.slug, section: section.id, block })),
    ),
  );
}

test.describe("Playbook content", () => {
  test("checklist item ids are unique within a playbook", () => {
    for (const playbook of ALL_PLAYBOOKS) {
      const ids = playbookChecklist(playbook).map((item) => item.id);
      expect(new Set(ids).size, `duplicate checklist id in ${playbook.slug}`).toBe(ids.length);
    }
  });

  test("section ids are unique within a playbook", () => {
    for (const playbook of ALL_PLAYBOOKS) {
      const ids = playbook.sections.map((section) => section.id);
      expect(new Set(ids).size, `duplicate section id in ${playbook.slug}`).toBe(ids.length);
    }
  });

  test("a table that declares column widths declares one per column", () => {
    const problems: string[] = [];
    for (const { playbook, section, block } of everyBlock()) {
      if (block.kind !== "table" || !block.widths) continue;
      if (block.widths.length !== block.columns.length) {
        problems.push(`${playbook}/${section}: ${block.widths.length} widths, ${block.columns.length} columns`);
      }
    }
    expect(problems).toEqual([]);
  });

  test("every table row has exactly as many cells as the table has columns", () => {
    const problems: string[] = [];
    for (const { playbook, section, block } of everyBlock()) {
      if (block.kind !== "table") continue;
      block.rows.forEach((row, i) => {
        if (!Array.isArray(row)) return; // a full-width group heading spans the table
        if (row.length !== block.columns.length) {
          problems.push(`${playbook}/${section} row ${i}: ${row.length} cells, ${block.columns.length} columns`);
        }
      });
    }
    expect(problems).toEqual([]);
  });

  test("inline markup leaves no unclosed delimiters", () => {
    const strings: string[] = [];
    for (const playbook of ALL_PLAYBOOKS) {
      strings.push(playbook.summary, playbook.footer);
      for (const { block } of everyBlock()) {
        if (block.kind === "lede" || block.kind === "footnote") strings.push(block.text);
        if (block.kind === "callout") strings.push(block.body);
        if (block.kind === "figure") strings.push(block.caption);
        if (block.kind === "checklist") block.items.forEach((item) => strings.push(item.how, item.finding));
        if (block.kind === "table") {
          block.rows.forEach((row) => {
            if (Array.isArray(row)) row.forEach((cell) => strings.push(typeof cell === "string" ? cell : cell.text));
          });
        }
      }
    }
    // A stray delimiter survives the parser as literal text, so the rendered page would show
    // the asterisks rather than the emphasis the author meant.
    const leftovers = strings.filter((s) => /\*/.test(parsePlaybookInline(s).filter((n) => n.type === "text").map((n) => ("text" in n ? n.text : "")).join("")));
    expect(leftovers).toEqual([]);
  });

  test("case scenarios and every labelled line are filled in", () => {
    const problems: string[] = [];
    for (const { playbook, block } of everyBlock()) {
      if (block.kind !== "cases") continue;
      block.items.forEach((item) => {
        if (!item.scenario.trim() || !item.lines.length) problems.push(`${playbook}: empty case`);
        item.lines.forEach((line) => {
          if (!line.label.trim() || !line.body.trim()) problems.push(`${playbook}: ${item.scenario.slice(0, 40)}`);
        });
      });
    }
    expect(problems).toEqual([]);
  });

  test("drill questions and answers are both filled in", () => {
    const problems: string[] = [];
    for (const { playbook, block } of everyBlock()) {
      if (block.kind !== "drill") continue;
      block.items.forEach((item) => {
        if (!item.question.trim() || !item.answer.trim()) problems.push(`${playbook}: ${item.question}`);
      });
    }
    expect(problems).toEqual([]);
  });
});

/** Parameterized over PLAYBOOKS rather than written per region: every assertion below is
 *  derived from the playbook's own data — its section count, its figure blocks, the length
 *  of its checklist — so a new file under lib/playbooks/ is covered the moment it is added
 *  to PLAYBOOKS, and nothing here needs editing to keep up. */
test.describe("Playbook page", () => {
  for (const playbook of PLAYBOOKS) {
    const items = playbookChecklist(playbook);
    const figureBlocks = playbook.sections.flatMap((section) => section.blocks).filter((block) => block.kind === "figure");

    test(`renders the ${playbook.slug} playbook and remembers the checklist`, async ({ page }) => {
      // A .edu address rather than helpers' default @example.com — every /student route is
      // gated on hasStudentAccess (lib/session.ts), which is what that domain buys.
      const email = `pw-playbook-${playbook.slug}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
      await signUpAndEnterApp(page, email);
      await grantLimbicStudent(email);

      // Reached through the hub rather than by URL, so the index keeps proving it lists and
      // links every playbook — matched on the card's own heading so one playbook's name
      // being a prefix of another's can't select the wrong card.
      await page.goto("/student/playbooks");
      await page
        .locator(".playbook-hub-card")
        // Matched on where the card leads, not on its heading: the hub also carries guides
        // served as fixed assets, whose names are deliberately close to a playbook's.
        .filter({ has: page.locator(`a[href="/student/playbooks/${playbook.slug}"]`) })
        .getByRole("link", { name: "Open" })
        .click();
      await page.waitForURL(new RegExp(`/student/playbooks/${playbook.slug}$`));
      await expect(page.getByRole("heading", { name: playbook.title })).toBeVisible();

      // Every nav entry points at a section that exists on the page.
      const anchors = await page.locator(".playbook-navrow a").evaluateAll((links) =>
        links.map((a) => (a as HTMLAnchorElement).getAttribute("href") ?? ""),
      );
      expect(anchors.length).toBe(playbook.sections.length);
      for (const href of anchors) {
        await expect(page.locator(href)).toHaveCount(1);
      }

      // Each figure block resolved to a real drawing — an unknown figure id renders the
      // <figure> shell with no <svg> inside it.
      const figures = page.locator("figure.playbook-figure");
      await expect(figures).toHaveCount(figureBlocks.length);
      for (let i = 0; i < figureBlocks.length; i++) {
        await expect(figures.nth(i).locator("svg")).toHaveCount(1);
      }

      // One tick box per item, but an item may span several rows.
      const boxes = page.locator(".playbook-check-table input[type=checkbox]");
      await expect(boxes).toHaveCount(items.length);
      // :not(.playbook-row-group) throughout: a grouped checklist prints a full-width phase
      // heading above the first item of each phase, and those are not rows a reader ticks,
      // recalls or is counted against.
      await expect(page.locator(".playbook-check-table tbody tr:not(.playbook-row-group)")).toHaveCount(
        playbookChecklistRows(items).length,
      );
      await expect(page.locator(".playbook-progress span").first()).toHaveText(`0 / ${items.length}`);

      await boxes.first().check();
      await expect(page.locator(".playbook-progress span").first()).toHaveText(`1 / ${items.length}`);

      await page.reload();
      await expect(boxes.first()).toBeChecked();
      await expect(page.locator(".playbook-progress span").first()).toHaveText(`1 / ${items.length}`);

      // The jump nav wraps above 900px (src/styles) precisely so a playbook with many
      // sections doesn't hide its last entries behind a sideways scroll — the failure the
      // hip playbook's 15 sections hit before that rule existed.
      const nav = await page.locator(".playbook-navrow").evaluate((el) => [el.scrollWidth, el.clientWidth]);
      expect(nav[0]).toBeLessThanOrEqual(nav[1] + 1);

      // Wide content — tables, figures — scrolls inside its own container, never the page.
      await page.setViewportSize({ width: 390, height: 844 });
      const pageOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(pageOverflow).toBeLessThanOrEqual(1);
    });
  }
});

/** Recall mode (components/playbook/PlaybookRecall.tsx). Parameterized for the same reason
 *  the page test is: what is asserted comes from the playbook's own data, so a new region is
 *  covered by being added to PLAYBOOKS. The checklist is the group under test because every
 *  playbook has exactly one and its columns are fixed, so the expected counts are known. */
test.describe("Playbook recall", () => {
  for (const playbook of PLAYBOOKS) {
    const checklistRows = playbookChecklistRows(playbookChecklist(playbook)).length;
    const figures = playbook.sections.flatMap((s) => s.blocks).filter((b) => b.kind === "figure");

    test(`hides, checks and remembers answers on the ${playbook.slug} playbook`, async ({ page }) => {
      const email = `pw-recall-${playbook.slug}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
      await signUpAndEnterApp(page, email);
      await grantLimbicStudent(email);
      await page.goto(`/student/playbooks/${playbook.slug}`);
      await expect(page.getByRole("heading", { name: playbook.title })).toBeVisible();

      // Nothing is hidden until asked, and the controls stay out of the way until then.
      await expect(page.locator(".playbook-mask-on")).toHaveCount(0);
      await expect(page.locator(".playbook-recallbar")).toHaveCount(0);

      // A group's own switch hides its last column — the finding — and nothing else. The
      // first control in the section belongs to the checklist itself; a playbook may put
      // further tables in the same section.
      const checklist = page.locator("#checklist");
      await checklist.locator(".playbook-tbl-recall").first().click();
      await expect(page.locator(".playbook-recallbar")).toBeVisible();
      await expect(checklist.locator(".playbook-mask-on")).toHaveCount(checklistRows);
      const firstRow = checklist.locator("tbody tr:not(.playbook-row-group)").first();
      await expect(firstRow.locator("td").nth(2)).not.toHaveClass(/playbook-mask-on/);

      // Clicking a hidden cell checks it, and only then offers to record it as missed.
      const cell = firstRow.locator("td").last();
      await expect(cell.locator(".playbook-missbtn")).toHaveCount(0);
      await cell.locator("button.playbook-maskwrap").click();
      await expect(cell).not.toHaveClass(/playbook-mask-on/);
      await cell.locator(".playbook-missbtn").click();
      await expect(checklist.locator("tr.playbook-row-missed")).toHaveCount(1);
      await expect(page.locator(".playbook-flagcount")).toHaveText("1 flagged from recall");

      // The hidden column and the flag survive a reload; which cells were peeked at does
      // not, so the column comes back fully blanked for a second pass.
      await page.reload();
      await expect(checklist.locator(".playbook-mask-on")).toHaveCount(checklistRows);
      await expect(page.locator(".playbook-flagcount")).toHaveText("1 flagged from recall");

      // The master switch clears first, then blanks everything — diagram labels included,
      // leaving the column that names each row.
      await page.locator(".playbook-recall-toggle").click();
      await expect(page.locator(".playbook-mask-on")).toHaveCount(0);
      await page.locator(".playbook-recall-toggle").click();
      await expect(page.locator(".playbook-recall-toggle")).toHaveText("Recall all");
      await expect(page.locator("figure.playbook-labels-hidden")).toHaveCount(figures.length);
      await expect(firstRow.locator("td").nth(2)).not.toHaveClass(/playbook-mask-on/);

      // Drilling the misses blanks only what was marked, wherever it is.
      await page.locator(".playbook-recallbar button", { hasText: "Hide missed" }).click();
      await expect(page.locator(".playbook-mask-on")).toHaveCount(1);
      await page.locator(".playbook-recallbar button", { hasText: "Clear missed" }).click();
      await expect(page.locator(".playbook-flagcount")).toHaveCount(0);

      // On a narrow screen every table is a stack of cards that prints its column names.
      await page.setViewportSize({ width: 390, height: 844 });
      const label = await checklist
        .locator("td[data-label]")
        .first()
        .evaluate((el) => getComputedStyle(el, "::before").content);
      expect(label).toContain("Item");
    });
  }
});

/** The taught lane's cell inventory (lib/playbook-taught.ts). Data only — the browser half
 *  needs a published playbook and there are none while every region is being verified — but
 *  it runs over the withheld ones too, so their ids stay sound until they come back. */
test.describe("Playbook taught lane", () => {
  test("every taught cell has a unique id and something to label it with", () => {
    for (const playbook of ALL_PLAYBOOKS) {
      const cells = playbookTaughtCells(playbook);
      expect(cells.length, `no taught cells in ${playbook.slug}`).toBeGreaterThan(0);
      const ids = cells.map((cell) => cell.id);
      expect(new Set(ids).size, `duplicate taught cell id in ${playbook.slug}`).toBe(ids.length);
      for (const cell of cells) {
        expect(cell.row.trim(), `unlabelled taught cell ${cell.id} in ${playbook.slug}`).not.toBe("");
        expect(cell.id, `malformed taught cell id in ${playbook.slug}`).toMatch(/^[^|]+\|c\d+\|r\d+$/);
      }
    }
  });
});

/** The paywall. The hub is free to browse for any .edu sign-in and hands over exactly one
 *  card of the reader's choosing for free (see hasPlaybookAccess in lib/session.ts,
 *  chooseFreePlaybookAction in app/actions/playbooks.ts) — the regression worth a test is
 *  the hub opening for nothing, the free pick unlocking more than one card, or a second
 *  pick being offered once the first is spent. */
test.describe("Playbook access", () => {
  test("a .edu sign-in gets exactly one free pick, not the library", async ({ page }) => {
    const email = `pw-gate-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
    await signUpAndEnterApp(page, email);
    const readableCount = GUIDES.filter((g) => !g.comingSoon).length;

    // The hub is browsable, and every readable card is locked behind a free pick until one
    // is spent — nothing opens for a bare .edu sign-in.
    await page.goto("/student/playbooks");
    await expect(page.getByRole("heading", { name: "Playbooks" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open" })).toHaveCount(0);
    await expect(page.locator(".playbook-hub-locked")).toHaveCount(0);
    const pickButtons = page.getByRole("button", { name: "Get this one free" });
    await expect(pickButtons).toHaveCount(readableCount);

    // Spending the pick on one card unlocks it, and only it — every other readable card
    // switches from an offer to a plain lock, never a second offer.
    page.once("dialog", (dialog) => dialog.accept());
    await pickButtons.first().click();
    await expect(page.getByRole("link", { name: "Open" })).toHaveCount(1);
    await expect(pickButtons).toHaveCount(0);
    await expect(page.locator(".playbook-hub-locked")).toHaveCount(readableCount - 1);

    // The pick is permanent: reloading offers no second free card.
    await page.reload();
    await expect(page.getByRole("link", { name: "Open" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Get this one free" })).toHaveCount(0);

    // And the moment they subscribe, every readable card opens.
    await grantLimbicStudent(email);
    await page.goto("/student/playbooks");
    await expect(page.getByRole("link", { name: "Open" })).toHaveCount(readableCount);
    await expect(page.locator(".playbook-hub-locked")).toHaveCount(0);
  });
});

/** What a guide's `items` count counts in its document: the checklist's tick boxes, or a
 *  visit-flow guide's step cards. */
function itemSelector(guide: Guide): string {
  return guide.layout === "visit-flow" ? "article.step" : "input[data-ck]";
}

/** Every guide's document, checked against the card that describes it — including the ones
 *  still marked coming soon, which the served-guides suite below cannot reach because the
 *  route deliberately 404s them.
 *
 *  This exists because publication state and correctness are independent. A guide is marked
 *  coming soon when its writing is not ready, not when its markup is broken, and the counts
 *  on its card are claimed as real the whole time it sits there. Without this, the moment a
 *  finished guide is flagged coming soon it silently loses every structural assertion it had
 *  — which is exactly backwards, since an unpublished guide is the one still being edited.
 *
 *  The document is loaded into the page directly rather than fetched, so no entitlement,
 *  route or admin allowlist is involved: this asks only whether the bytes are right. */
test.describe("Every guide document, published or not", () => {
  for (const guide of GUIDES) {
    test(`${guide.slug} matches the counts its card claims`, async ({ page }) => {
      const html = await readFile(
        path.join(process.cwd(), "content", "playbooks", `${guide.slug}.html`),
        "utf8",
      );
      await page.setContent(html, { waitUntil: "load" });

      await expect(page.locator("main section[id]"), `${guide.slug} sections`).toHaveCount(guide.sections);
      await expect(page.locator(itemSelector(guide)), `${guide.slug} ${guideItemsLabel(guide)}`).toHaveCount(guide.items);
      await expect(page.locator("#refs li"), `${guide.slug} references`).toHaveCount(guide.references);

      // The citation linker runs on load and records what it could not resolve. This is the
      // assertion the four withheld guides were rebuilt to satisfy, so it is checked on
      // every guide rather than only on the ones currently readable.
      const cites = await page.evaluate(
        () => (window as unknown as { playbookCites?: { linked: number; unlinked: string[] } }).playbookCites,
      );
      expect(cites?.unlinked, `${guide.slug} has citations resolving to nothing`).toEqual([]);

      // Storage keys are per-guide: served from one origin, two guides sharing a key would
      // share check-off state, recall state and the reader's own taught lines. A visit-flow
      // guide has no checklist, recall or taught state, so it carries none of these keys.
      if (guide.layout === "visit-flow") return;
      const keys = html.match(/'[a-z0-9-]+-(?:comp|recall|missed|add)-v\d'/g) ?? [];
      const prefixes = new Set(keys.map((k) => k.replace(/^'/, "").split("-")[0]));
      expect(prefixes.size, `${guide.slug} mixes storage-key prefixes: ${[...prefixes]}`).toBe(1);
      expect([...prefixes][0], `${guide.slug} still carries the template's JOINT- keys`).not.toBe("JOINT");
    });
  }
});

/** The shoulder guide is served as a fixed asset (content/playbooks/shoulder-examination.html,
 *  see app/(app)/student/guides/shoulder-examination/route.ts). Two regressions are worth
 *  catching: the file falling out of the serverless bundle, which would 500 in production and
 *  never locally; and the gate coming off, which would publish a paid asset. */
test.describe("Shoulder guide asset", () => {
  const URL = "/student/guides/shoulder-examination";

  test("is served whole to a subscriber and hidden from everyone else", async ({ page }) => {
    const email = `pw-guide-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
    await signUpAndEnterApp(page, email);

    // A .edu sign-in alone is not enough, and the miss is a 404 rather than a redirect —
    // there is nothing here to upsell, the hub does that.
    const locked = await page.request.get(URL);
    expect(locked.status()).toBe(404);

    await grantLimbicStudent(email);
    const open = await page.request.get(URL);
    expect(open.status()).toBe(200);
    expect(open.headers()["content-type"]).toContain("text/html");
    // Entitlement is per-request, so no shared cache may hold a copy.
    expect(open.headers()["cache-control"]).toContain("no-store");

    // The document arrives whole, not truncated or re-rendered.
    const html = await open.text();
    expect(html).toContain("<title>Shoulder Examination Playbook</title>");
    expect(html).toContain('<section id="refs">');
    expect(html.length).toBeGreaterThan(300_000);

    // And it runs: the scripts that build recall, the citation links and the taught lanes
    // all key off markup in that file, so if it were altered these counts move.
    await page.goto(URL);
    await expect(page.locator("#refs li")).toHaveCount(83);
    await expect(page.locator("input[data-ck]")).toHaveCount(32);
    const cites = await page.evaluate(() => (window as unknown as { playbookCites?: { linked: number; unlinked: string[] } }).playbookCites);
    expect(cites?.unlinked, "every citation resolves to a reference").toEqual([]);
    expect(cites?.linked).toBeGreaterThan(150);
  });

  /** Recall mode has to hide the answer wherever the answer is written, and a figure writes
   *  it twice: once as labels inside the drawing, once as the legend beside it. Blurring only
   *  the drawing left the legend sitting underneath in plain text, and the figure whose SVG
   *  carries fewer than three labels was skipped by the recall wiring altogether — its legend
   *  held the whole answer and was never hidden at all. Neither is visible in a screenshot of
   *  the unblurred page, and neither moves a count, so it is asserted on the computed style. */
  test("recall hides a figure's legend, not just the labels inside it", async ({ page }) => {
    const email = `pw-recall-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
    await signUpAndEnterApp(page, email);
    await grantLimbicStudent(email);
    await page.goto(URL);

    const legends = page.locator("figure:has(.figgrid > div)");
    const count = await legends.count();
    expect(count, "the guide still has figures carrying a legend").toBeGreaterThan(0);

    await page.getByRole("button", { name: "Recall all" }).click();

    for (let i = 0; i < count; i++) {
      const fig = legends.nth(i);
      const title = (await fig.locator(".figtitle").textContent())?.trim() ?? `figure ${i}`;
      // Every figure with a legend takes part, whatever its label count.
      await expect(fig, `${title} was skipped by recall`).toHaveClass(/labels-hidden/);
      // The answer is hidden, and the label naming the question is not — the same split the
      // tables use, where the first column stays readable.
      const answer = fig.locator(".figgrid .t1, .figgrid .t2").first();
      await expect(answer, `${title} leaks its answer`).toHaveCSS("filter", "blur(5px)");
      await expect(fig.locator(".figgrid .lbl").first(), `${title} hides its own prompt`).toHaveCSS(
        "filter",
        "none",
      );
    }

    // One entry lifts on click without giving away the ones beside it.
    const grid = legends.last().locator(".figgrid > div");
    await grid.first().click();
    await expect(grid.first().locator(".t1")).toHaveCSS("filter", "none");
    await expect(grid.nth(1).locator(".t1"), "lifting one entry revealed its neighbour").toHaveCSS(
      "filter",
      "blur(5px)",
    );
  });
});

/** The shoulder playbook was retired in favour of the guide served whole from content/
 *  (see the asset test above). Its slug still has to lead somewhere: students bookmark a
 *  playbook URL and a dead one looks like the product lost a region. */
test.describe("Retired shoulder playbook", () => {
  test("its old URL leads to the served guide, and it is gone from the data", () => {
    expect(PLAYBOOKS.map((p) => p.slug)).not.toContain("shoulder");
  });

  test("a subscriber following the old link lands on the guide", async ({ page }) => {
    const email = `pw-retired-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
    await signUpAndEnterApp(page, email);
    await grantLimbicStudent(email);

    await page.goto("/student/playbooks/shoulder");
    await page.waitForURL(/\/student\/guides\/shoulder-examination$/);
    await expect(page.locator("#refs li")).toHaveCount(83);
  });
});

/** The guide is reached by ordinary navigation, so it has to offer a way back — it is a
 *  standalone document and carries none of Limbic's own chrome. */
test("the served guide links back into Limbic", async ({ page }) => {
  const email = `pw-guideback-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
  await signUpAndEnterApp(page, email);
  await grantLimbicStudent(email);

  await page.goto("/student/playbooks");
  // Picked by its card rather than by position: the hub's order is editorial (see GUIDES).
  await page
    .locator(".playbook-hub-card", { has: page.locator(".playbook-hub-card-name", { hasText: /^Shoulder$/ }) })
    .getByRole("link", { name: "Open" })
    .click();
  await page.waitForURL(/\/student\/guides\/shoulder-examination$/);

  await page.getByRole("link", { name: /Limbic/ }).first().click();
  await page.waitForURL(/\/student\/playbooks$/);
  await expect(page.getByRole("heading", { name: "Playbooks" })).toBeVisible();
});


/** The four regions that were withheld for citing nothing are now served HTML guides built
 *  from traced sources (lib/guides.ts). Three regressions are worth catching: the files
 *  falling out of the serverless bundle, which would 500 in production and never locally;
 *  the gate coming off, which would publish a paid asset; and a hub card claiming a count
 *  the document does not have.
 *
 *  Parameterized over GUIDES, so a new guide is covered by being added to the registry. The
 *  shoulder is in that registry too and is served by its own handler next door — a static
 *  segment wins over the dynamic one — so this exercises both routes. */
test.describe("Served guides", () => {
  test("coming soon is a publication state, not a secret — admins read through it", () => {
    const soon = GUIDES.filter((g) => g.comingSoon);
    const published = GUIDES.filter((g) => !g.comingSoon);
    // No lower bound on `soon`: every guide is published today, and requiring one to be
    // unfinished so this rule stayed covered made shipping the last one fail the build. The
    // rule itself is unit-tested against a synthetic guide in lib/guides.test.ts, so it stays
    // covered whether or not the registry currently holds an unpublished entry.
    expect(published.length, "the registry serves no guide at all").toBeGreaterThan(0);

    for (const guide of published) {
      expect(canReadGuide(guide.slug, { admin: false }), `${guide.slug} is published`).toBe(true);
      expect(canReadGuide(guide.slug, { admin: true })).toBe(true);
    }
    for (const guide of soon) {
      expect(canReadGuide(guide.slug, { admin: false }), `${guide.slug} leaks before release`).toBe(false);
      expect(canReadGuide(guide.slug, { admin: true }), `${guide.slug} is closed to an admin`).toBe(true);
    }

    // An unknown slug is a 404 for everyone, admin included: that check guards the
    // filesystem read in the route handler, and it is not a publication state to override.
    for (const slug of ["elbow-examination", "../../package.json", ""]) {
      expect(isKnownGuide(slug)).toBe(false);
      expect(canReadGuide(slug, { admin: true }), `${slug} reaches the filesystem`).toBe(false);
      expect(canReadGuide(slug, { admin: false })).toBe(false);
    }
  });

  test("the unsourced originals are gone from the data", () => {
    expect(UNVERIFIED_PLAYBOOKS, "withheld playbooks were deleted, not re-published").toEqual([]);
    expect(PLAYBOOKS, "no data playbook is published; the guides are served from content/").toEqual([]);
  });

  test("every guide is gated, served whole, and matches the counts its card claims", async ({ page }) => {
    const email = `pw-guides-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
    await signUpAndEnterApp(page, email);

    // A .edu sign-in alone is not enough, and the miss is a 404 rather than a redirect —
    // there is nothing here to upsell, the hub does that.
    for (const guide of GUIDES) {
      const locked = await page.request.get(guideDocumentHref(guide));
      expect(locked.status(), `${guide.slug} is readable without a subscription`).toBe(404);
    }

    // An unknown slug stays a 404 even for a subscriber, so the allowlist cannot be walked.
    await grantLimbicStudent(email);
    const bogus = await page.request.get("/student/guides/elbow-examination");
    expect(bogus.status()).toBe(404);
    const traversal = await page.request.get("/student/guides/..%2F..%2Fpackage.json");
    expect(traversal.status(), "the slug reaches the filesystem").not.toBe(200);

    // A guide still marked comingSoon is a known slug that must not be readable yet — the
    // hub shows its card without a way in, and the route has to agree.
    for (const guide of GUIDES.filter((g) => g.comingSoon)) {
      const soon = await page.request.get(guideDocumentHref(guide));
      expect(soon.status(), `${guide.slug} is marked coming soon but is readable`).toBe(404);
    }

    for (const guide of GUIDES.filter((g) => !g.comingSoon)) {
      const open = await page.request.get(guideDocumentHref(guide));
      expect(open.status(), `${guide.slug} does not open for a subscriber`).toBe(200);
      expect(open.headers()["content-type"]).toContain("text/html");
      // Entitlement is per-request, so no shared cache may hold a copy.
      expect(open.headers()["cache-control"]).toContain("no-store");

      await page.goto(guideDocumentHref(guide));
      // The card's numbers are the document's numbers, or the card is lying.
      await expect(page.locator("main section[id]"), `${guide.slug} sections`).toHaveCount(guide.sections);
      await expect(page.locator(itemSelector(guide)), `${guide.slug} ${guideItemsLabel(guide)}`).toHaveCount(guide.items);
      await expect(page.locator("#refs li"), `${guide.slug} references`).toHaveCount(guide.references);

      // Every citation resolves to a reference entry. This is the whole reason these four
      // were withheld and rebuilt, so it is the one assertion that must not be softened.
      const cites = await page.evaluate(
        () => (window as unknown as { playbookCites?: { linked: number; unlinked: string[] } }).playbookCites,
      );
      expect(cites?.unlinked, `${guide.slug} has citations resolving to nothing`).toEqual([]);
      expect(cites?.linked, `${guide.slug} linked citations`).toBeGreaterThan(100);

      // A visit-flow guide has no checklist to tick; its steps were counted above.
      if (guide.layout === "visit-flow") continue;

      // The checklist ticks and the progress bar counts them — it reads "0 / 0" and sets a
      // NaN width if the checkbox column is ever dropped from the markup again.
      await page.locator("input[data-ck]").first().check();
      await expect(page.locator("#ckcount")).toHaveText(`1 / ${guide.items}`);
    }
  });

  test("the hub lists every guide, and no withdrawal note", async ({ page }) => {
    const email = `pw-hub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
    await signUpAndEnterApp(page, email);
    await grantLimbicStudent(email);

    await page.goto("/student/playbooks");
    await expect(page.locator(".playbook-hub-card")).toHaveCount(GUIDES.length);
    await expect(page.locator(".playbook-hub-note")).toHaveCount(0);
    for (const guide of GUIDES) {
      await expect(page.locator(".playbook-hub-card-name", { hasText: guide.name })).toBeVisible();
    }

    // A guide that is not ready keeps its card and its counts, but offers no way in — the
    // marker and the missing link have to move together, or the card is a dead end with no
    // explanation, or a live link to a 404.
    const soon = GUIDES.filter((g) => g.comingSoon);
    await expect(page.locator(".playbook-hub-soon")).toHaveCount(soon.length);
    await expect(page.getByRole("link", { name: "Open" })).toHaveCount(GUIDES.length - soon.length);
  });
});

/** A guide marked `inShell` opens inside Limbic's own shell, framing its document, rather
 *  than replacing the window with it. The regressions worth catching: the hub sending the
 *  reader to the bare document instead, the frame loading nothing (or a 404 page), and the
 *  page framing a paid guide for a reader who has not unlocked it. */
test.describe("In-shell guides", () => {
  const inShell = GUIDES.filter((g) => g.inShell && !g.comingSoon);

  test("open inside the shell, framing the whole document", async ({ page }) => {
    expect(inShell.length, "no guide opens in the shell").toBeGreaterThan(0);
    const email = `pw-inshell-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@school.edu`;
    await signUpAndEnterApp(page, email);

    // Locked: the page offers the free pick instead of a frame.
    for (const guide of inShell) {
      await page.goto(guideHref(guide));
      await expect(page.getByRole("button", { name: "Get this one free" })).toBeVisible();
      await expect(page.locator("iframe.guide-frame-doc")).toHaveCount(0);
    }

    await grantLimbicStudent(email);
    for (const guide of inShell) {
      expect(guideHref(guide)).toBe(`/student/playbooks/${guide.slug}`);
      await page.goto("/student/playbooks");
      const card = page.locator(".playbook-hub-card", { hasText: guide.name });
      await expect(card.getByRole("link", { name: "Open" })).toHaveAttribute("href", guideHref(guide));

      await page.goto(guideHref(guide));
      // The shell is still there around it, with the way back.
      await expect(page.locator(".guide-frame-bar").getByRole("link", { name: "Playbooks" })).toBeVisible();
      const frame = page.frameLocator("iframe.guide-frame-doc");
      await expect(frame.locator("main section[id]")).toHaveCount(guide.sections);
      await expect(frame.locator(itemSelector(guide))).toHaveCount(guide.items);
      // The document's own back link is redundant inside the shell, and hidden there.
      await expect(frame.locator(".limbic-back")).toBeHidden();
    }
  });
});

