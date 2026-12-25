import type { Settings } from "../../lib/data/types";
import { UsiEngine } from "../../lib/usi/engine";

/**
 * エンジンは 2 つ動かす。相手として指す方（強さを落とす）と、指南のために読む方（常に全力）。
 * 1 つで兼ねると、相手の手番の読みと生徒の手の判定が順番待ちになり、指南が遅れるため。
 */
let engines: { path: string; opponent: UsiEngine; analyst: UsiEngine } | null = null;

export async function ensureEngines(settings: Settings): Promise<{ opponent: UsiEngine; analyst: UsiEngine }> {
  const path = settings.enginePath;
  if (!path) throw new Error("将棋エンジンが設定されていません。設定でエンジンを選んでください。");
  if (engines?.path === path) return engines;
  await shutdownEngines();
  const opponent = new UsiEngine("opponent", path);
  const analyst = new UsiEngine("analyst", path);
  const threads = Math.max(1, settings.engineThreads);
  try {
    await Promise.all([
      opponent.start({ Threads: 1, USI_Hash: 64, USI_OwnBook: "false" }),
      analyst.start({ Threads: threads, USI_Hash: settings.engineHashMb, USI_OwnBook: "false" }),
    ]);
  } catch (error) {
    await Promise.all([opponent.quit(), analyst.quit()]);
    throw error;
  }
  engines = { path, opponent, analyst };
  return engines;
}

export async function shutdownEngines(): Promise<void> {
  if (!engines) return;
  const { opponent, analyst } = engines;
  engines = null;
  await Promise.all([opponent.quit(), analyst.quit()]);
}
