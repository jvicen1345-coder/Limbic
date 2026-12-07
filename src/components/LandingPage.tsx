import Link from "next/link";
import { LogoIcon } from "@/components/icons";

const AUDIENCE_CARDS = [
  {
    title: "For DPT students",
    body: "From orientation through boards prep and your first rotation.",
    label: "Limbic Student",
  },
  {
    title: "LimbicPRO",
    body: "Free calculators, decision rules, special tests and guidelines for every PT. Upgrade for AI decision support, Force Lab and a patient dashboard.",
    label: "LimbicPRO",
  },
  {
    title: "Health guidance in plain English",
    body: "Built on the same research your physical therapist reads.",
    label: "Limbic Wellness+",
  },
];

const FEATURES = [
  {
    name: "Limbic Agent",
    body: "Clinical decision support based on current evidence. A starting point, not a diagnosis.",
  },
  {
    name: "Limbic Boards",
    body: "A board question, a term and a case every day for NPTE prep.",
  },
  {
    name: "Limbic Threads",
    body: "Every article linked to the studies behind it.",
  },
  {
    name: "Limbic Games",
    body: "Short daily games, so keeping up feels less like studying.",
  },
];

const FOOTER_LINKS = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/dmca", label: "Copyright" },
  { href: "/sign-in", label: "Sign In" },
  { href: "/founding-funders", label: "Founding Funders" },
  // A crawlable internal link from the homepage to the public program directory (see
  // app/programs/page.tsx) — both are already allow-listed in robots.ts, but Google still
  // needs a real link to actually find and follow, not just a permission to crawl it.
  { href: "/programs", label: "DPT Programs" },
];

/** Native tour player shared by the landscape and portrait cuts. A function, not a client
 *  component: the markup is static, and putting `"use client"` here would pull JS onto `/`
 *  for something the browser already knows how to do. */
function TourPlayer({
  frameClass,
  poster,
  webm,
  mp4,
}: {
  frameClass: string;
  poster: string;
  webm: string;
  mp4: string;
}) {
  return (
    <div className={frameClass}>
      {/* WebM first so Chrome, Firefox and Android take the VP9 file, which is a third
          smaller than the H.264 one at the same visible quality; Safari and anything
          without a VP9 decoder falls through to the MP4. */}
      <video
        className="landing-demo-video-player"
        poster={poster}
        controls
        playsInline
        preload="none"
        aria-label="A 55-second tour of Limbic"
      >
        <source src={webm} type="video/webm" />
        <source src={mp4} type="video/mp4" />
      </video>
    </div>
  );
}

/** The public marketing page at "/" — see app/page.tsx, which only renders this for a
 *  signed-out visitor. Deliberately outside the (app) route group: no AppShell, no
 *  sidebar, no session-dependent data, every color routes through the same tokens the
 *  rest of the app already uses (see src/styles's "Landing page" section) so this reads
 *  as the front door of the same product instead of a bolted-on template. */
export function LandingPage() {
  return (
    <div className="landing-page">
      <nav className="landing-nav">
        <div className="landing-nav-brand">
          <LogoIcon size={26} />
          <span className="landing-nav-wordmark">Limbic</span>
        </div>
        <div className="landing-nav-actions">
          <Link href="/sign-in" className="landing-btn landing-btn-outline">
            Sign In
          </Link>
          <Link href="/founding-funders" className="landing-btn landing-btn-gold">
            Founding Funders
          </Link>
        </div>
      </nav>

      <section className="landing-hero">
        <h1 className="landing-hero-headline">Physical therapy research, for the people who practice it and the people it helps.</h1>
        <p className="landing-hero-subheadline">
          Limbic keeps PTs and students current, and explains the same studies to patients in plain language.
        </p>
        <div className="landing-hero-ctas">
          <Link href="/sign-in" className="landing-btn landing-btn-primary landing-btn-lg">
            Get Started
          </Link>
          <Link href="/founding-funders" className="landing-btn landing-btn-gold landing-btn-lg">
            Founding Funders
          </Link>
          {/* The one thing on this page a visitor can use without an account — the public,
              condition-organized evidence library (app/evidence). */}
          <Link href="/evidence" className="landing-btn landing-btn-outline landing-btn-lg">
            Browse the research free
          </Link>
        </div>
      </section>

      <section className="landing-audience">
        <div className="landing-audience-grid">
          {AUDIENCE_CARDS.map((c) => (
            <div className="landing-audience-card" key={c.title}>
              <div className="landing-audience-card-label">{c.label}</div>
              <h3 className="landing-audience-card-title">{c.title}</h3>
              <p className="landing-audience-card-body">{c.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-features">
        <h2 className="landing-section-heading">What&rsquo;s inside</h2>
        <div className="landing-features-grid">
          {FEATURES.map((f) => (
            <div className="landing-feature-card" key={f.name}>
              <h3 className="landing-feature-card-name">{f.name}</h3>
              <p className="landing-feature-card-body">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-demo">
        <p className="landing-demo-eyebrow">Tour</p>
        <h2 className="landing-section-heading">Watch the 55-second tour</h2>
        {/* Two native <video> elements, swapped with CSS (not <source media>, which browsers
            dropped for video). Desktop keeps the 16:9 two-up cut filling the section; below
            640px the page serves the existing 9:16 stacked cut in a phone-width frame so the
            on-screen type stays readable. Native controls, no autoplay, and no client JS —
            this section stays a Server Component. preload="none", not "metadata": Chrome
            pulls a small WebM in full on a metadata preload (measured: the whole file on
            page load), so the visible poster is all the page pays for until someone presses
            play. The trade is that the controls read 0:00 until playback starts, which is
            why the heading carries the runtime instead. display:none on the off-viewport
            player keeps it out of the a11y tree. */}
        <TourPlayer
          frameClass="landing-demo-video landing-demo-video--landscape"
          poster="/limbic-tour-poster.jpg"
          webm="/limbic-tour.webm"
          mp4="/limbic-tour.mp4"
        />
        <TourPlayer
          frameClass="landing-demo-video landing-demo-video--portrait"
          poster="/limbic-tour-9x16-poster.jpg"
          webm="/limbic-tour-9x16.webm"
          mp4="/limbic-tour-9x16.mp4"
        />
        <p className="landing-demo-note">No sound needed.</p>
      </section>

      <section className="landing-founding">
        <h2 className="landing-founding-heading">The people who believed first</h2>
        <p className="landing-founding-body">
          Twenty-five founding spots, each with lifetime access, for the people who back Limbic early. It&rsquo;s
          recognition, not equity.
        </p>
        <Link href="/founding-funders" className="landing-btn landing-btn-gold landing-btn-lg">
          See Founding Funders
        </Link>
        <p className="landing-founding-legal">
          Founding Funder membership is not equity or ownership in Limbic. See Terms of Service for full details.
        </p>
      </section>

      <footer className="landing-footer">
        <div className="landing-footer-copyright">© 2026 Limbic Center, limbic.center</div>
        <div className="landing-footer-links">
          {FOOTER_LINKS.map((l, i) => (
            <span key={l.href}>
              {i > 0 && <span className="landing-footer-dot">·</span>}
              <Link href={l.href} className="landing-footer-link">
                {l.label}
              </Link>
            </span>
          ))}
        </div>
        <p className="landing-footer-disclaimer">
          Limbic provides clinical decision support, not medical advice. Always consult a licensed physician or
          physical therapist.
        </p>
      </footer>
    </div>
  );
}
