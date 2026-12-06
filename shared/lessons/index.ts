import type { Lesson } from "../lesson.ts";
import { areaWalk } from "./area-walk.ts";
import { bestCircle } from "./best-circle.ts";
import { cubicSwirl } from "./cubic-swirl.ts";
import { riverShear } from "./river-shear.ts";
import { saddleHill } from "./saddle-hill.ts";
import { whirlpoolCore } from "./whirlpool-core.ts";

/** Every lesson, by id. The first is the one played when none is asked for. */
export const lessons: Record<string, Lesson> = Object.fromEntries(
  [cubicSwirl, areaWalk, riverShear, saddleHill, bestCircle, whirlpoolCore].map((l) => [l.id, l]),
);
