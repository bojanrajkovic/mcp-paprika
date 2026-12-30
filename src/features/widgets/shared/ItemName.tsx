/** Shows an ingredient, followed by its quantity when it has one. */
export function ItemName({ ingredient, quantity }: { ingredient: string; quantity: string | null }) {
  return (
    <span className="block wrap-anywhere">
      {ingredient}
      {quantity && <span className="text-sm text-muted-foreground tabular-nums"> · {quantity}</span>}
    </span>
  );
}
