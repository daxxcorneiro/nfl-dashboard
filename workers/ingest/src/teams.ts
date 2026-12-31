// Our 32 team ids (public.teams.id, seeded in M0). Providers use their own abbreviations; this
// maps them onto ours. An abbreviation we don't know makes the worker skip that game and log
// `provider.unknown_team`, instead of guessing or failing the whole run.

export const TEAM_IDS = [
  "ARI", "ATL", "BAL", "BUF", "CAR", "CHI", "CIN", "CLE", "DAL", "DEN", "DET", "GB", "HOU", "IND", "JAX", "KC",
  "LAC", "LAR", "LV", "MIA", "MIN", "NE", "NO", "NYG", "NYJ", "PHI", "PIT", "SEA", "SF", "TB", "TEN", "WAS",
] as const;
export type TeamId = (typeof TEAM_IDS)[number];

// Spellings other sources use for the same teams (current and relocated franchises).
const ALIASES: Record<string, TeamId> = {
  WSH: "WAS",
  JAC: "JAX",
  LA: "LAR",
  STL: "LAR",
  SD: "LAC",
  OAK: "LV",
  LVR: "LV",
  KAN: "KC",
  GNB: "GB",
  NWE: "NE",
  NOR: "NO",
  SFO: "SF",
  TAM: "TB",
};

const KNOWN = new Set<string>(TEAM_IDS);

export function toTeamId(abbreviation: string): TeamId | null {
  const upper = abbreviation.trim().toUpperCase();
  if (KNOWN.has(upper)) return upper as TeamId;
  return ALIASES[upper] ?? null;
}
