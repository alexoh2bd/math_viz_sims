import type { Lesson } from "../lesson.ts";
import { cubicSwirl } from "./cubic-swirl.ts";

/** Every lesson, by id. */
export const lessons: Record<string, Lesson> = Object.fromEntries([cubicSwirl].map((l) => [l.id, l]));
