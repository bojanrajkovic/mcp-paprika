import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";

interface StatusScreenProps {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description?: string | null;
  /** An action, shown below the description. */
  readonly children?: ReactNode;
}

/**
 * Shows an empty or error screen. The screen is a live region, so screen readers announce it when
 * it appears.
 */
export function StatusScreen({ icon: Icon, title, description, children }: StatusScreenProps) {
  return (
    <Empty role="status" className="px-6 py-10">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon aria-hidden />
        </EmptyMedia>
        <EmptyTitle className="text-base">{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  );
}

export function LoadingScreen({ label }: { label: string }) {
  return (
    <Empty role="status">
      <EmptyDescription className="flex items-center gap-2">
        <Spinner role="presentation" aria-hidden aria-label={undefined} />
        {label}
      </EmptyDescription>
    </Empty>
  );
}
