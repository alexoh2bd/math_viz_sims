import type { Lesson } from "../lesson.ts";
import { waterBowl } from "./bowl.ts";
import { cubicSwirl } from "./cubic-swirl.ts";
import { iceCream } from "./ice-cream.ts";
import { islandHike } from "./island-hike.ts";
import { netFlux } from "./net-flux.ts";
import { risingAir } from "./rising-air.ts";
import { stokesHoop } from "./stokes-hoop.ts";
import { tent } from "./tent.ts";
import { warmBall } from "./warm-ball.ts";

/** Every lesson, by id, in course order. */
export const lessons: Record<string, Lesson> = Object.fromEntries(
  ([islandHike, waterBowl, iceCream, cubicSwirl, risingAir, tent, netFlux, stokesHoop, warmBall] as Lesson[]).map((l) => [l.id, l]),
);
