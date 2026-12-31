import Form from "next/form";
import Link from "next/link";
import { FIRST_WEEK, LAST_WEEK, weekHref, weekName } from "@/lib/games/game";

// The chosen week lives in the URL (?season=&week=), so links, bookmarks and the back button
// work. A plain GET form: it also works before (or without) JavaScript.

const WEEKS = Array.from({ length: LAST_WEEK - FIRST_WEEK + 1 }, (_, index) => FIRST_WEEK + index);
const control = "rounded-md border border-zinc-400 px-3 py-2 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 dark:border-zinc-600 dark:hover:bg-zinc-900";

export function WeekPicker({ season, week }: { season: number; week: number }) {
  return (
    <nav aria-label="Weeks" className="flex flex-wrap items-center gap-2 text-sm">
      {week > FIRST_WEEK && (
        <Link href={weekHref(season, week - 1)} className={control}>
          <span aria-hidden="true">←</span> {weekName(week - 1)}
        </Link>
      )}
      {/* key: a new week resets the select, which otherwise keeps the visitor's last choice. */}
      <Form key={week} action="/" className="flex items-center gap-2">
        <input type="hidden" name="season" value={season} />
        <label htmlFor="week" className="sr-only">Week</label>
        <select id="week" name="week" defaultValue={week} className={`${control} bg-background`}>
          {WEEKS.map((n) => (
            <option key={n} value={n}>{weekName(n)}</option>
          ))}
        </select>
        <button type="submit" className={control}>Show</button>
      </Form>
      {week < LAST_WEEK && (
        <Link href={weekHref(season, week + 1)} className={control}>
          {weekName(week + 1)} <span aria-hidden="true">→</span>
        </Link>
      )}
    </nav>
  );
}
