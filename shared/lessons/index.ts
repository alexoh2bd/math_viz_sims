import type { Lesson } from "../lesson.ts";
import { waterBowl } from "./bowl.ts";
import { cubicSwirl } from "./cubic-swirl.ts";
import { iceCream } from "./ice-cream.ts";
import { islandHike } from "./island-hike.ts";

/** Every lesson, by id, in course order. */
export const lessons: Record<string, Lesson> = Object.fromEntries(
  ([islandHike, waterBowl, iceCream, cubicSwirl] as Lesson[]).map((l) => [l.id, l]),
);
