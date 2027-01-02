import { type RefObject, useEffect } from "react";
import type { Autosave } from "../web/autosave.js";
import type { Part } from "../web/Parts.js";

/** Saves everything before the view changes, and answers whether it may. */
export type Guard = RefObject<(() => Promise<boolean>) | null>;

/** Keeps the view open, at the part with the problem, while something in it cannot be saved. */
export function useGuard(guard: Guard, unsaved: RefObject<Map<Part, Autosave | null>>, choose: (part: Part) => void): void {
  useEffect(() => {
    guard.current = async () => {
      for (const [part, autosave] of unsaved.current) {
        if (!autosave || (await autosave.flush())) continue;
        choose(part);
        return false;
      }
      return true;
    };
    return () => void (guard.current = null);
  });
}
