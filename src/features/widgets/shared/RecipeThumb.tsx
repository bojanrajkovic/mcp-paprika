import { useEffect, useRef, useState } from "react";

import type { Host } from "./use-host-connection.js";

import { usePhoto } from "./queries.js";
import { nameTile } from "./tile.js";

const SIZE_PX = 48;

interface RecipeThumbProps {
  readonly host: Host;
  readonly photoResourceUri: string | null;
  readonly name: string;
}

/**
 * Shows a square recipe photo. Each photo is a request to the server, so it loads only when the
 * thumbnail scrolls near the viewport. Until the photo loads, or when the recipe doesn't have one,
 * the thumbnail shows a color generated from the recipe's name.
 */
export function RecipeThumb({ host, photoResourceUri, name }: RecipeThumbProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  // Twice the displayed size, for high-density screens.
  const src = usePhoto(host.app, near ? photoResourceUri : null, SIZE_PX * 2);

  useEffect(() => {
    if (ref.current === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setNear(true);
        observer.disconnect();
      },
      { rootMargin: "100px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return (
    <span
      ref={ref}
      aria-hidden
      className="size-12 flex-none overflow-hidden rounded-lg"
      style={{ background: nameTile(name, host.dark) }}
    >
      {src !== null && (
        <img src={src} alt="" decoding="async" className="size-full animate-in object-cover duration-200 fade-in" />
      )}
    </span>
  );
}
