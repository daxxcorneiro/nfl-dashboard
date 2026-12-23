import { cacheLife } from "next/cache";
import { getPublicSupabase } from "@/lib/supabase/public-client";

// Data functions: one typed query per question, shared by pages and (from M2) the REST API.

// Display order; the same values the teams table's check constraints allow.
export const CONFERENCES = ["AFC", "NFC"] as const;
export const DIVISIONS = ["East", "North", "South", "West"] as const;

export type Team = {
  id: string;
  city: string;
  name: string;
  conference: (typeof CONFERENCES)[number];
  division: (typeof DIVISIONS)[number];
  primary_color: string;
};

// Teams almost never change, so the result is cached for hours instead of hitting the DB per visit.
export async function getTeams(): Promise<Team[]> {
  "use cache";
  cacheLife("hours");

  const { data, error } = await getPublicSupabase()
    .from("teams")
    .select("id, city, name, conference, division, primary_color")
    .order("conference")
    .order("division")
    .order("city");

  if (error) throw new Error(`Loading teams failed: ${error.message}`, { cause: error });
  // The CHECK constraints guarantee these two columns hold only the listed values; the generated
  // types can't express that, so the cast states it once here.
  return data as Team[];
}
