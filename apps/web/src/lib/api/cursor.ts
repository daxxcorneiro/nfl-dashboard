import { z } from "zod";

// A cursor marks the last row of a page: "continue after this kickoff and id". Unlike page
// numbers, it can't skip or repeat a game when the list changes between two requests. It's
// base64url so clients treat it as opaque, but anyone can write their own, so decoding checks it.

export type GameCursor = { kickoffAt: string; id: number };

const Position = z.tuple([z.iso.datetime({ offset: true }), z.number().int().positive()]);

export const encodeCursor = ({ kickoffAt, id }: GameCursor): string => Buffer.from(JSON.stringify([kickoffAt, id])).toString("base64url");

export const CursorParam = z
  .string()
  .max(200, "is not a valid cursor")
  .transform((raw, ctx): GameCursor => {
    try {
      const [kickoffAt, id] = Position.parse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
      return { kickoffAt, id };
    } catch {
      ctx.addIssue({ code: "custom", message: "is not a valid cursor" });
      return z.NEVER;
    }
  });
