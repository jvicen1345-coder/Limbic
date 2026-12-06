import Link from "next/link";
import { type HomeQuestionData } from "@/components/HomeQuestionCard";
import { HomeFeedInteractive, type HomeFeedPanel, type HomeGuidelineChip } from "./HomeFeedInteractive";
import { HomeTimeZoneCookie } from "./HomeTimeZoneCookie";
import { HomeQuestionCard } from "@/components/HomeQuestionCard";
import { LimbicAgentCard, type ContinueReadingData } from "@/components/LimbicAgentCard";
import { BackupSigninBanner } from "@/components/BackupSigninBanner";
import { MigrationReminderBanner } from "@/components/MigrationReminderBanner";
import { GraduationTransitionCard } from "@/components/GraduationTransitionCard";
import { FoundingFunderBadge } from "@/components/FoundingFunderBadge";
import type { DecoratedArticle } from "@/lib/feed";
import type { LicenseView } from "@/lib/license";
import type { LimbicAgentInsights } from "@/lib/limbic-agent-insights";
import { practiceLinksFor } from "@/lib/practice-links";
import {
  TYPE_TABS,
  selectHomeFeed,
  topicDisplayLabelFor,
  type HomeFeedFilter,
} from "@/lib/home-feed-selection";
import { titleFingerprint } from "@/lib/home-grid-rotation";

/** The clinical practice guideline a card links to ("Guideline: Low back pain 2021"), when
 *  the study is about a condition one covers — worked out here so the CPG table never
 *  ships to the client. Guidelines themselves get no chip. */
function guidelineChipFor(article: DecoratedArticle): HomeGuidelineChip | null {
  if (article.type === "guideline") return null;
  const links = practiceLinksFor(article);
  const guideline = links?.guidelines[0];
  const topic = links?.topics[0];
  if (!guideline || !topic) return null;
  const year = guideline.hint.match(/\d{4}$/)?.[0];
  return { label: `Guideline: ${topic.name}${year ? ` ${year}` : ""}`, href: guideline.href };
}

/**
 * Signed-in Home — Server Component. Greeting, the Limbic Agent / Question of the Day row,
 * and banners are rendered to HTML here. Each tab's hero pool and grid *articles* are
 * selected here too (selectHomeFeed already dedupes a tab's own hero+grid pair against each
 * other), but handed to HomeFeedInteractive as data rather than pre-rendered cards: Refresh
 * pins the old hero in place client-side while swapping in a freshly selected grid, and only
 * the client knows which hero is actually still on screen at that moment — so the final card
 * markup has to be built there, where that check can happen. HomeFeedInteractive is still a
 * Server Component's worth of markup on first load ("use client" doesn't opt a component out
 * of SSR), so this doesn't cost LCP.
 */
export function HomeFeed({
  articles,
  license,
  continueReading,
  homeQuestion,
  greeting,
  dateLabel,
  foundingFunderNumber,
  hiddenWidgets,
  limbicAgentInsights,
  isPro,
  gridSeenFingerprints,
  showBackupSigninBanner,
  showMigrationReminderBanner,
  showGraduationTransitionCard,
  getTheAppDismissed,
  topicParam = null,
}: {
  articles: DecoratedArticle[];
  license: LicenseView | null;
  /** null when there's no unfinished read to go back to. */
  continueReading: ContinueReadingData | null;
  homeQuestion: HomeQuestionData;
  greeting: string;
  dateLabel: string;
  /** null when the reader isn't a confirmed Founding Funder, or has turned their badge off. */
  foundingFunderNumber: number | null;
  /** Home widget ids the reader has hidden — see lib/home-widgets.ts. */
  hiddenWidgets: string[];
  limbicAgentInsights: LimbicAgentInsights;
  isPro: boolean;
  /** Title fingerprints of articles the grid has already shown since last Refresh. */
  gridSeenFingerprints: string[];
  showBackupSigninBanner: boolean;
  showMigrationReminderBanner: boolean;
  showGraduationTransitionCard: boolean;
  getTheAppDismissed: boolean;
  /** From /home?topic=<slug> (Limbic Agent gap-topic links) — read on the server so this
   *  tree never calls useSearchParams (which would CSR-bailout the whole page). */
  topicParam?: string | null;
}) {
  const showWidget = (id: string) => !hiddenWidgets.includes(id);
  const topicDisplayLabel = topicDisplayLabelFor(articles, topicParam);

  const guidelineChips: Record<string, HomeGuidelineChip> = {};
  const panels = Object.fromEntries(
    TYPE_TABS.map((tab) => {
      const selection = selectHomeFeed({
        articles,
        filter: tab.id,
        topicParam,
        gridSeenFingerprints,
      });
      for (const a of [...selection.gridArticles, ...selection.gridBackfill]) {
        if (a.id in guidelineChips) continue;
        const chip = guidelineChipFor(a);
        if (chip) guidelineChips[a.id] = chip;
      }
      const emptyMessage =
        selection.heroPool.length === 0 && selection.gridArticles.length === 0
          ? selection.filtered.length === 0
            ? "No stories in this category yet."
            : "Nothing with a picture in this category yet, try refreshing."
          : null;
      const panel: HomeFeedPanel = {
        heroPool: selection.heroPool,
        gridArticles: selection.gridArticles,
        gridBackfill: selection.gridBackfill,
        gridFingerprints: selection.gridArticles.map((a) => titleFingerprint(a.title)),
        emptyMessage,
      };
      return [tab.id, panel] as const;
    }),
  ) as Record<HomeFeedFilter, HomeFeedPanel>;

  return (
    <>
      <HomeTimeZoneCookie />
      <HomeFeedInteractive
        topicParam={topicParam}
        topicDisplayLabel={topicDisplayLabel}
        panels={panels}
        guidelineChips={guidelineChips}
        getTheAppDismissed={getTheAppDismissed}
        header={
          <>
            <div className="home-greeting-row">
              <h1 className="home-greeting">{greeting}</h1>
              {foundingFunderNumber != null && (
                <Link href="/founding-funders" style={{ textDecoration: "none" }}>
                  <FoundingFunderBadge number={foundingFunderNumber} numberOnly />
                </Link>
              )}
            </div>
            <div className="home-date">{dateLabel}</div>
            {license && license.cePercent < 100 && (
              <Link
                href="/profile"
                className={license.statusClass}
                style={{ display: "inline-flex", marginTop: 8, textDecoration: "none" }}
              >
                {license.daysLeftLabel} · {license.ceRequiredTotal - license.ceCompletedTotal} hrs CE left
              </Link>
            )}
          </>
        }
        banners={
          <>
            {showBackupSigninBanner && <BackupSigninBanner />}
            {showGraduationTransitionCard && <GraduationTransitionCard />}
            {showMigrationReminderBanner && <MigrationReminderBanner />}
          </>
        }
        agent={
          <LimbicAgentCard
            insights={limbicAgentInsights}
            isPro={isPro}
            continueReading={showWidget("continueReading") ? continueReading : null}
          />
        }
        // Keyed: HomeFeedInteractive (a client component) places it beside the agent card,
        // and React's dev check flags a keyless server-passed element in that child list.
        question={showWidget("homeQuestion") ? <HomeQuestionCard key="home-question" data={homeQuestion} /> : null}
      />
    </>
  );
}
