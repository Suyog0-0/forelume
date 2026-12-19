/** The list of things in the view, shared by the scene that owns them and the page that prints them. */
import { useSyncExternalStore } from "react";
import type { IndexItem } from "./stage";

interface SceneIndexState { items: IndexItem[]; selected: string | null; pick: (id: string | null) => void }
let state: SceneIndexState = { items: [], selected: null, pick: () => {} };
const listeners = new Set<() => void>();
export const sceneIndex = {
  get: () => state,
  set(patch: Partial<SceneIndexState>) { state = { ...state, ...patch }; for (const l of listeners) l(); },
};
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useSceneIndex = () => useSyncExternalStore(subscribe, sceneIndex.get);
