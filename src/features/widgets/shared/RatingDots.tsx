/** Shows a recipe's rating as five dots, with one dot filled for each point. Returns null for an unrated recipe. */
export function RatingDots({ rating }: { rating: number }) {
  // The rating comes from the host unchecked, so keep it in range.
  const lit = Math.max(0, Math.min(5, Math.round(rating)));
  if (lit === 0) return null;

  return (
    <span className="ml-auto flex flex-none gap-0.5" role="img" aria-label={`Rated ${lit} of 5`}>
      {[1, 2, 3, 4, 5].map((dot) => (
        <span key={dot} className={`size-[5px] rounded-full bg-primary ${dot <= lit ? "" : "opacity-20"}`} />
      ))}
    </span>
  );
}
