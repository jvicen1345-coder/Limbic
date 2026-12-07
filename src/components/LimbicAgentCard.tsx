import Link from "next/link";
import { NetworkIcon, ChevronRightIcon, LockIcon } from "@/components/icons";
import { slugifyTopic } from "@/lib/topic-slug";
import type { LimbicAgentInsights } from "@/lib/limbic-agent-insights";

export interface ContinueReadingData {
  articleId: string;
  title: string;
  /** 0-1 fraction scrolled, from ReadArticle.scrollProgress. */
  progress: number;
  /** Precomputed on the server — e.g. "62% read" — so this component stays purely
   *  presentational. */
  progressLabel: string;
}

/** "Sports · 118 days" / "· today" / "· 1 day" — 0 and 1 need their own phrasing. */
function gapLabel(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "1 day";
  return `${days} days`;
}

/** Home's top-left card — a personalized nudge back toward whatever the reader's been
 *  neglecting, built from ReadArticle history rather than anything generic. See
 *  lib/limbic-agent-insights.ts for how recent topics, neglected topics and their
 *  recommended articles get computed; this component is pure presentation.
 *
 *  The footer holds "Ask Limbic Agent" (the real /agent chat, isPro-gated at the page and
 *  Server Action level too — free users get a working link to /pro instead) and, when the
 *  reader has an unfinished read, a "Continue:" button straight back into it. */
export function LimbicAgentCard({
  insights,
  isPro,
  continueReading,
}: {
  insights: LimbicAgentInsights;
  isPro: boolean;
  /** null when there is no unfinished read, or the reader has hidden Continue Reading. */
  continueReading: ContinueReadingData | null;
}) {
  const hasHistory = insights.recentTopics.length > 0 || insights.neglectedTopics.length > 0;

  return (
    <div className="card elev-sm home-agent-card">
      <div className="home-agent-head">
        <NetworkIcon size={18} style={{ color: "var(--color-accent)" }} />
        <div className="card-title" style={{ fontSize: 15 }}>
          Limbic Agent
        </div>
      </div>

      {!hasHistory ? (
        <p className="home-agent-text">Read a few articles and this card will start tracking what you cover.</p>
      ) : (
        <>
          <div className="home-agent-week">
            <p className="home-agent-text">Based on your reading history this week:</p>
            {insights.recentTopics.length > 0 ? (
              <div className="home-agent-tags">
                {insights.recentTopics.map((t) => (
                  <span key={t} className="tag tag-accent-2">
                    {t}
                  </span>
                ))}
              </div>
            ) : (
              <p className="home-agent-week-empty">No articles read in the past 7 days.</p>
            )}
          </div>

          {insights.neglectedTopics.length > 0 && (
            <div className="home-agent-gaps">
              <div className="home-agent-gaps-label">Topics you haven&rsquo;t touched</div>
              <div className="home-agent-topics">
                {insights.neglectedTopics.map((n) => {
                  const content = (
                    <>
                      <strong>{n.topic}</strong>
                      <span className="home-agent-topic-meta"> · {gapLabel(n.gapDays)}</span>
                    </>
                  );
                  return n.recommendedArticle ? (
                    <Link key={n.topic} href={`/home?topic=${slugifyTopic(n.topic)}`} className="home-agent-topic">
                      {content}
                    </Link>
                  ) : (
                    <span key={n.topic} className="home-agent-topic">
                      {content}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      <div className="home-agent-footer">
        <Link href={isPro ? "/agent" : "/pro"} className="btn btn-primary home-agent-ask">
          Ask Limbic Agent
          {!isPro && (
            <span className="tag tag-accent" style={{ background: "var(--color-bg)", display: "inline-flex", alignItems: "center", gap: 3 }}>
              <LockIcon size={10} />
              PRO
            </span>
          )}
        </Link>
        {continueReading && (
          <Link
            href={`/article/${continueReading.articleId}`}
            className="btn btn-secondary home-agent-continue"
            title={`${continueReading.title} (${continueReading.progressLabel})`}
          >
            <span className="home-agent-continue-title">Continue: {continueReading.title}</span>
            <span className="home-agent-continue-progress">{continueReading.progressLabel}</span>
            <ChevronRightIcon size={14} />
          </Link>
        )}
      </div>
    </div>
  );
}
