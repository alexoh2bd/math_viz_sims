import type { Lesson } from "../lesson.ts";
import { areaWalk } from "./area-walk.ts";
import { bestCircle } from "./best-circle.ts";
import { waterBowl } from "./bowl.ts";
import { cubicSwirl } from "./cubic-swirl.ts";
import { iceCream } from "./ice-cream.ts";
import { islandHike } from "./island-hike.ts";
import { netFlux } from "./net-flux.ts";
import { riverShear } from "./river-shear.ts";
import { risingAir } from "./rising-air.ts";
import { saddleHill } from "./saddle-hill.ts";
import { stokesHoop } from "./stokes-hoop.ts";
import { tent } from "./tent.ts";
import { warmBall } from "./warm-ball.ts";
import { whirlpoolCore } from "./whirlpool-core.ts";

/** Every lesson, by id, in course order. */
export const lessons: Record<string, Lesson> = Object.fromEntries(
  (
    [
      islandHike, waterBowl, iceCream, saddleHill, cubicSwirl, areaWalk, bestCircle, whirlpoolCore,
      riverShear, risingAir, tent, netFlux, stokesHoop, warmBall,
    ] as Lesson[]
  ).map((l) => [l.id, l]),
);
