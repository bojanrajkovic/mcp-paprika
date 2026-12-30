import { cn } from "cn";

/**
 * Shows a colored label behind a row. The label becomes visible as the row slides away, and screen
 * readers ignore it.
 */
export function SwipeReveal({ label, armed, className }: { label: string; armed: boolean; className: string }) {
  return (
    <span aria-hidden className={cn("absolute inset-0 flex items-center px-5 text-sm font-bold", className)}>
      <span className={cn("transition duration-120", armed ? "scale-108" : "opacity-85")}>{label}</span>
    </span>
  );
}
