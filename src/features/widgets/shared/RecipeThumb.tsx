import { cn } from "cn";
import { CookingPot } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { Host } from "./use-host-connection.js";

import { usePhoto } from "./queries.js";
import { nameTile } from "./tile.js";

/** The largest thumbnail size in any widget, in CSS pixels. */
const SIZE_PX = 72;

interface RecipeThumbProps {
  readonly host: Host;
  readonly photoResourceUri: string | null;
  readonly name: string;
  readonly className?: string;
}

/**
 * Shows a square recipe photo. Each photo is a request to the server, so it loads only when the
 * thumbnail scrolls near the viewport. Until the photo loads, or when the recipe doesn't have one,
 * the thumbnail shows a cooking pot on a color generated from the recipe's name.
 */
export function RecipeThumb({ host, photoResourceUri, name, className }: RecipeThumbProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  // The server scales a photo by its width, so a wide photo comes back shorter than the square. Three
  // times the size keeps a 3:2 photo sharp on a 2x screen.
  const src = usePhoto(host.app, near ? photoResourceUri : null, SIZE_PX * 3);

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
      className={cn("relative grid size-12 flex-none place-items-center overflow-hidden rounded-lg", className)}
      style={{ background: nameTile(name, host.dark) }}
    >
      <CookingPot className="size-5 text-white/60" />
      {src !== null && (
        <img
          src={src}
          alt=""
          decoding="async"
          className="absolute inset-0 size-full animate-in object-cover duration-200 fade-in"
        />
      )}
    </span>
  );
}
