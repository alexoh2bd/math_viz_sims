import type { Lesson, SceneKind } from "../lesson.ts";
import { fieldSpec } from "./field.ts";
import { flowSpec } from "./flow.ts";
import type { KindSpec } from "./spec.ts";
import { solidSpec } from "./solid.ts";
import { surfaceSpec } from "./surface.ts";

const SPECS: { [K in SceneKind]: KindSpec<K> } = { field: fieldSpec, surface: surfaceSpec, solid: solidSpec, flow: flowSpec };

/**
 * The spec of a lesson's scene kind. Its functions take that lesson; the
 * union of kinds is erased here, once, so callers needn't narrow.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function specFor(lesson: Lesson): KindSpec<any> {
  return SPECS[lesson.scene.kind];
}
