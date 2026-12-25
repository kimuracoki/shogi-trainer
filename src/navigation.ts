import { create } from "zustand";

export type View = { name: "play" } | { name: "history" } | { name: "review"; gameId: string } | { name: "settings" };

export const useNavigation = create<{ view: View; go(view: View): void }>((set) => ({
  view: { name: "play" },
  go: (view) => set({ view }),
}));
