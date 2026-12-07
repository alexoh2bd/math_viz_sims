import type { Lesson } from "../../../shared/lesson.ts";
import type { LessonScene } from "./base.ts";
import { FieldScene3D } from "./field.ts";
import { FlowScene3D } from "./flow.ts";
import { SolidScene3D } from "./solid.ts";
import { SurfaceScene3D } from "./surface.ts";

/** The 3D scene for a lesson, by its kind. */
export function createScene(host: HTMLElement, lesson: Lesson): LessonScene {
  switch (lesson.scene.kind) {
    case "field":
      return new FieldScene3D(host, lesson as Extract<Lesson, { scene: { kind: "field" } }>);
    case "surface":
      return new SurfaceScene3D(host, lesson as Extract<Lesson, { scene: { kind: "surface" } }>);
    case "solid":
      return new SolidScene3D(host, lesson as Extract<Lesson, { scene: { kind: "solid" } }>);
    case "flow":
      return new FlowScene3D(host, lesson as Extract<Lesson, { scene: { kind: "flow" } }>);
  }
}
