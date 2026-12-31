// One generated file, two copies: the web app and the ingest worker each need the database
// types, and workspaces can't import each other's src. CI checks both against the migrations.
import { copyFileSync } from "node:fs";

copyFileSync("apps/web/src/lib/supabase/database.types.ts", "workers/ingest/src/database.types.ts");
console.log("database types copied to workers/ingest/src/database.types.ts");
