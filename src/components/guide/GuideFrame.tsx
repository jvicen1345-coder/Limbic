"use client";

import { useEffect, useRef } from "react";

/**
 * A served guide (content/playbooks, see lib/guides.ts) shown inside Limbic's shell.
 *
 * The guide is a complete HTML document with its own stylesheet, scripts and sticky
 * controls, so it is framed rather than rendered: nothing in it is rewritten, and its CSS
 * cannot reach the app's or the other way round. The frame fills what is left of
 * .app-main and scrolls on its own, which keeps the guide's sticky bar and its fixed
 * "Jump to" sheet anchored to the visible area rather than to a frame as tall as the page.
 *
 * The src is set after mount so a `#section` on this page's URL — library search links
 * straight to a section — reaches the document as its own hash.
 */
export function GuideFrame({ src, title }: { src: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    frame.current?.contentWindow?.location.replace(`${src}${window.location.hash}`);
  }, [src]);

  return (
    <div className="guide-frame">
      <iframe ref={frame} className="guide-frame-doc" title={title} />
    </div>
  );
}
