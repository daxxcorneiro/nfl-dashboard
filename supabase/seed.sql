-- Local development seed. `supabase db reset` runs this after the migrations.
-- Teams are real reference data; the players and games below are sample data for dev only.

insert into public.teams (id, city, name, conference, division, primary_color, secondary_color) values
  ('BUF', 'Buffalo',       'Bills',      'AFC', 'East',  '#00338D', '#C60C30'),
  ('MIA', 'Miami',         'Dolphins',   'AFC', 'East',  '#008E97', '#FC4C02'),
  ('NE',  'New England',   'Patriots',   'AFC', 'East',  '#002244', '#C60C30'),
  ('NYJ', 'New York',      'Jets',       'AFC', 'East',  '#125740', '#FFFFFF'),
  ('BAL', 'Baltimore',     'Ravens',     'AFC', 'North', '#241773', '#9E7C0C'),
  ('CIN', 'Cincinnati',    'Bengals',    'AFC', 'North', '#FB4F14', '#000000'),
  ('CLE', 'Cleveland',     'Browns',     'AFC', 'North', '#311D00', '#FF3C00'),
  ('PIT', 'Pittsburgh',    'Steelers',   'AFC', 'North', '#FFB612', '#101820'),
  ('HOU', 'Houston',       'Texans',     'AFC', 'South', '#03202F', '#A71930'),
  ('IND', 'Indianapolis',  'Colts',      'AFC', 'South', '#002C5F', '#A2AAAD'),
  ('JAX', 'Jacksonville',  'Jaguars',    'AFC', 'South', '#006778', '#D7A22A'),
  ('TEN', 'Tennessee',     'Titans',     'AFC', 'South', '#0C2340', '#4B92DB'),
  ('DEN', 'Denver',        'Broncos',    'AFC', 'West',  '#FB4F14', '#002244'),
  ('KC',  'Kansas City',   'Chiefs',     'AFC', 'West',  '#E31837', '#FFB81C'),
  ('LV',  'Las Vegas',     'Raiders',    'AFC', 'West',  '#000000', '#A5ACAF'),
  ('LAC', 'Los Angeles',   'Chargers',   'AFC', 'West',  '#0080C6', '#FFC20E'),
  ('DAL', 'Dallas',        'Cowboys',    'NFC', 'East',  '#003594', '#869397'),
  ('NYG', 'New York',      'Giants',     'NFC', 'East',  '#0B2265', '#A71930'),
  ('PHI', 'Philadelphia',  'Eagles',     'NFC', 'East',  '#004C54', '#A5ACAF'),
  ('WAS', 'Washington',    'Commanders', 'NFC', 'East',  '#5A1414', '#FFB612'),
  ('CHI', 'Chicago',       'Bears',      'NFC', 'North', '#0B162A', '#C83803'),
  ('DET', 'Detroit',       'Lions',      'NFC', 'North', '#0076B6', '#B0B7BC'),
  ('GB',  'Green Bay',     'Packers',    'NFC', 'North', '#203731', '#FFB612'),
  ('MIN', 'Minnesota',     'Vikings',    'NFC', 'North', '#4F2683', '#FFC62F'),
  ('ATL', 'Atlanta',       'Falcons',    'NFC', 'South', '#A71930', '#000000'),
  ('CAR', 'Carolina',      'Panthers',   'NFC', 'South', '#0085CA', '#101820'),
  ('NO',  'New Orleans',   'Saints',     'NFC', 'South', '#D3BC8D', '#101820'),
  ('TB',  'Tampa Bay',     'Buccaneers', 'NFC', 'South', '#D50A0A', '#34302B'),
  ('ARI', 'Arizona',       'Cardinals',  'NFC', 'West',  '#97233F', '#000000'),
  ('LAR', 'Los Angeles',   'Rams',       'NFC', 'West',  '#003594', '#FFA300'),
  ('SF',  'San Francisco', '49ers',      'NFC', 'West',  '#AA0000', '#B3995D'),
  ('SEA', 'Seattle',       'Seahawks',   'NFC', 'West',  '#002244', '#69BE28');

-- Sample players (provider ids prefixed 'dev-' so they never collide with real ones).
insert into public.players (provider_id, team_id, first_name, last_name, position, jersey) values
  ('dev-1', 'KC',  'Sample', 'Quarterback', 'QB', 15),
  ('dev-2', 'KC',  'Sample', 'Receiver',    'WR', 10),
  ('dev-3', 'BUF', 'Sample', 'Quarterback', 'QB', 17),
  ('dev-4', 'BUF', 'Sample', 'Runner',      'RB', 26);

-- Sample games relative to "now", so every status shows up whenever you reset.
insert into public.games (provider_id, season, week, season_type, kickoff_at, status,
                          home_team_id, away_team_id, home_score, away_score, period, clock, venue) values
  ('dev-g1', 2026, 15, 'regular', now() - interval '3 days',   'final',       'KC',  'BUF', 27, 24, null, null,    'Sample Stadium A'),
  ('dev-g2', 2026, 16, 'regular', now() - interval '90 minutes','in_progress', 'PHI', 'DAL', 14, 10, 3,    '08:12', 'Sample Stadium B'),
  ('dev-g3', 2026, 16, 'regular', now() + interval '2 days',   'scheduled',   'SF',  'SEA', null, null, null, null,   'Sample Stadium C');
