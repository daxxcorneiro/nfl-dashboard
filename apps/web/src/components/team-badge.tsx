import { readableTextColor } from "@/lib/color";

/** The team's letters on its color. Decorative: the team's name is always next to it as text. */
export function TeamBadge({ id, color }: { id: string; color: string }) {
  return (
    <span
      className="inline-flex h-9 w-12 shrink-0 items-center justify-center rounded-md text-sm font-bold"
      style={{ backgroundColor: color, color: readableTextColor(color) }}
      aria-hidden="true"
    >
      {id}
    </span>
  );
}
