import { z } from "zod";

const id = z.string().min(1).max(64);
const name = z
  .string()
  .trim()
  .min(1, "Name is required.")
  .max(60, "Keep names under 60 characters.");
const side = z.enum(["home", "away"]);

export const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #1f6f4a.");

export const createTournamentSchema = z.strictObject({
  name: name,
  season: z.string().trim().max(40).optional(),
  venue: z.string().trim().max(80).optional(),
});

export const createTeamSchema = z.strictObject({
  name: name,
  shortName: z.string().trim().min(1).max(4, "Short names are at most 4 letters.").optional(),
  color: hexColor.optional(),
  players: z.array(name).max(25).optional(),
});

export const addPlayerSchema = z.strictObject({ name });
export const addMatchPlayerSchema = z.strictObject({ side, name });

export const rulesSchema = z.strictObject({
  oversPerInnings: z.number().int().min(1).max(50),
  playersPerSide: z.number().int().min(2).max(15),
  ballsPerOver: z.number().int().min(1).max(10),
  wideRuns: z.number().int().min(0).max(5),
  noBallRuns: z.number().int().min(0).max(5),
  freeHit: z.boolean(),
  maxOversPerBowler: z.number().int().min(1).max(50).nullable(),
});

export const createMatchSchema = z
  .strictObject({
    homeTeamId: id,
    awayTeamId: id,
    title: z.string().trim().max(60).optional(),
    rules: rulesSchema,
    toss: z.strictObject({
      winner: side,
      decision: z.enum(["bat", "bowl"]),
      call: z.enum(["heads", "tails"]).optional(),
    }),
  })
  .refine((m) => m.homeTeamId !== m.awayTeamId, {
    message: "A team cannot play itself.",
    path: ["awayTeamId"],
  });

const wicketSchema = z.strictObject({
  kind: z.enum(["bowled", "caught", "lbw", "stumped", "hitwicket", "runout", "obstructing"]),
  batter: id,
  fielder: id.nullish(),
});

export const eventSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("innings.start"), striker: id, nonStriker: id, bowler: id }),
  z.strictObject({
    type: z.literal("delivery"),
    runs: z.number().int().min(0).max(12),
    extra: z.enum(["wide", "noball", "bye", "legbye"]).nullish(),
    boundary: z.boolean().optional(),
    wicket: wicketSchema.nullish(),
  }),
  z.strictObject({ type: z.literal("batter.in"), player: id }),
  z.strictObject({ type: z.literal("bowler.set"), player: id }),
  z.strictObject({ type: z.literal("strike.swap") }),
  z.strictObject({ type: z.literal("batter.retire"), batter: id, out: z.boolean() }),
  z.strictObject({ type: z.literal("innings.end") }),
  z.strictObject({
    type: z.literal("match.abandon"),
    reason: z.string().trim().max(80).optional(),
  }),
]);

export const appendEventSchema = z.strictObject({
  expectedVersion: z.number().int().min(0),
  event: eventSchema,
});

export const undoSchema = z.strictObject({
  expectedVersion: z.number().int().min(1),
});
