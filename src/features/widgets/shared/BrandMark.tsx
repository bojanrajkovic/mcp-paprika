/** Shows a widget's title next to the paprika "P" tile. */
export function BrandMark({ title }: { title: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className="grid size-[22px] flex-none place-items-center rounded-sm bg-brand text-base font-extrabold text-brand-foreground"
      >
        P
      </span>
      <h1 className="min-w-0 truncate text-lg font-[650] tracking-[-0.01em]">{title}</h1>
    </div>
  );
}
