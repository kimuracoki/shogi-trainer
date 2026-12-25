import { create } from "zustand";
import { listGames, loadProfile } from "../../lib/data/repository";
import type { GameListItem, PlayerProfile } from "../../lib/data/types";
import { setCoachProfile } from "../play/playStore";

type LibraryState = {
  games: GameListItem[];
  profile: PlayerProfile | null;
  state: "loading" | "ready" | "error";
  error: string | null;
  load(): Promise<void>;
};

export const useLibrary = create<LibraryState>((set) => ({
  games: [],
  profile: null,
  state: "loading",
  error: null,
  async load() {
    set({ state: "loading", error: null });
    try {
      const [games, profile] = await Promise.all([listGames(), loadProfile()]);
      setCoachProfile(profile);
      set({ games, profile, state: "ready" });
    } catch (error) {
      set({ state: "error", error: error instanceof Error ? error.message : String(error) });
    }
  },
}));
