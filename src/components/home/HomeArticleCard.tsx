"use client";

import Link from "next/link";
import { SaveButton } from "@/components/SaveButton";
import { ArticleImage } from "@/components/ArticleImage";
import { CheckIcon, FileTextIcon } from "@/components/icons";
import type { ArticleCardModel } from "@/components/ArticleCard";
import { EVIDENCE_LEVEL_META } from "@/lib/evidence";
import type { HomeGuidelineChip } from "./HomeFeedInteractive";

/** "Orthopedic · RCT" for a graded study, the type label ("New guideline", "Research")
 *  otherwise — the one line above the title that says what kind of thing this is. */
function kickerFor(article: ArticleCardModel): string {
  if (article.type === "guideline") return article.isNew ? "New guideline" : "Guideline";
  if (article.type === "research" && article.evidenceLevel) {
    return `${article.specialtyLabel} · ${EVIDENCE_LEVEL_META[article.evidenceLevel].shortLabel}`;
  }
  return article.typeLabel;
}

/**
 * Home's grid card: photo on top, then a kicker/date row, the title, the source, and (when
 * the study is about a condition with a clinical practice guideline) a chip linking to it.
 * Same stretched-title-link pattern as ArticleCard — a click anywhere opens the article,
 * while Save and the guideline chip sit above the stretch. Search keeps ArticleCard.
 */
export function HomeArticleCard({
  article,
  guideline,
}: {
  article: ArticleCardModel;
  guideline: HomeGuidelineChip | null;
}) {
  const href = `/article/${article.id}`;
  return (
    <div className="card elev-sm card-hoverable article-card home-grid-card">
      <div className="home-grid-card-media">
        {article.image && (
          <ArticleImage key={article.id} src={article.image} height={150} sizes="(max-width: 799px) 100vw, 420px" />
        )}
        <span className="home-grid-card-save article-card__interactive">
          <SaveButton articleId={article.id} saved={article.saved} size="sm" article={article} />
        </span>
      </div>
      <div className="home-grid-card-body">
        <div className="home-grid-card-meta">
          <span className="home-grid-card-kicker">{kickerFor(article)}</span>
          <span className="home-grid-card-date">
            {article.isRead && (
              <span className="home-grid-card-read" aria-label="Already read" title="You've already read this">
                <CheckIcon size={11} />
                Read
              </span>
            )}
            {article.isNew && article.type !== "guideline" && <span className="home-grid-card-new">New</span>}
            {article.dateLabel}
          </span>
        </div>
        <Link href={href} className="home-grid-card-title article-card__title">
          {article.title}
        </Link>
        <div className="home-grid-card-source">{article.source}</div>
        {guideline && (
          <Link href={guideline.href} className="home-guideline-chip article-card__interactive" title={guideline.label}>
            <FileTextIcon size={11} />
            <span>{guideline.label}</span>
          </Link>
        )}
      </div>
    </div>
  );
}
