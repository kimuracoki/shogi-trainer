import { useEffect, useState } from "react";
import { Banner, Button, Field, Segmented } from "../../components/ui";
import { bridge, isTauri } from "../../lib/bridge";
import { askCoach } from "../../lib/coach/claude";
import type { CoachSpeed, Theme } from "../../lib/data/types";
import { UsiEngine } from "../../lib/usi/engine";
import { shutdownEngines } from "../play/engines";
import styles from "./SettingsView.module.css";
import { useSettings } from "./settingsStore";

type Check =
  { state: "idle" } | { state: "running" } | { state: "ok"; message: string } | { state: "error"; message: string };

async function pickFile(title: string): Promise<string | null> {
  if (!isTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({ title, multiple: false, directory: false });
  return typeof picked === "string" ? picked : null;
}

export function SettingsView() {
  const { settings, update } = useSettings();
  const [engineCheck, setEngineCheck] = useState<Check>({ state: "idle" });
  const [coachCheck, setCoachCheck] = useState<Check>({ state: "idle" });
  const [dataDir, setDataDir] = useState("");

  useEffect(() => {
    void bridge().dataDir().then(setDataDir);
  }, []);

  async function checkEngine() {
    if (!settings.enginePath) return;
    setEngineCheck({ state: "running" });
    const engine = new UsiEngine("engine-check", settings.enginePath);
    try {
      await engine.start({});
      setEngineCheck({ state: "ok", message: `${engine.name || "エンジン"} が動きました。` });
    } catch (error) {
      setEngineCheck({ state: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      await engine.quit();
    }
  }

  async function checkCoach() {
    if (!settings.claudePath) return;
    setCoachCheck({ state: "running" });
    try {
      await askCoach({
        claudePath: settings.claudePath,
        speed: "fast",
        system: "「はい」とだけ答える。",
        prompt: "聞こえますか",
      });
      setCoachCheck({ state: "ok", message: "Claude Code から返事がありました。" });
    } catch (error) {
      setCoachCheck({ state: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }

  async function changeEngine(path: string | null) {
    await shutdownEngines();
    setEngineCheck({ state: "idle" });
    await update({ enginePath: path });
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>設定</h1>

      <section className={styles.section} aria-labelledby="engine-heading">
        <h2 id="engine-heading" className={styles.heading}>
          将棋エンジン
        </h2>
        <Field
          label="エンジンの実行ファイル"
          help="USI に対応したエンジンなら使えます。評価関数はエンジンと同じフォルダの eval に置きます。"
        >
          <div className={styles.pathRow}>
            <code className={styles.path}>{settings.enginePath ?? "未設定"}</code>
            <Button onClick={() => void pickFile("エンジンを選ぶ").then((p) => (p ? changeEngine(p) : undefined))}>
              選ぶ
            </Button>
          </div>
        </Field>
        <div className={styles.inline}>
          <Field label="スレッド数">
            <Segmented
              label="スレッド数"
              value={String(settings.engineThreads)}
              onChange={(v) => void update({ engineThreads: Number(v) }).then(shutdownEngines)}
              options={["1", "2", "4", "8"].map((v) => ({ value: v, label: v }))}
            />
          </Field>
          <Field label="ハッシュ（MB）">
            <Segmented
              label="ハッシュ"
              value={String(settings.engineHashMb)}
              onChange={(v) => void update({ engineHashMb: Number(v) }).then(shutdownEngines)}
              options={["128", "256", "512", "1024"].map((v) => ({ value: v, label: v }))}
            />
          </Field>
        </div>
        <CheckRow
          check={engineCheck}
          label="動くか確かめる"
          disabled={!settings.enginePath}
          disabledReason="エンジンを選んでください"
          onRun={() => void checkEngine()}
        />
      </section>

      <section className={styles.section} aria-labelledby="coach-heading">
        <h2 id="coach-heading" className={styles.heading}>
          解説（Claude Code）
        </h2>
        <Field
          label="Claude Code の場所"
          help="このMacの Claude Code を裏で呼び、悪い手の解説、頼まれた解説とヒント、終局後の講評を書かせます。Claude のプランの利用上限を消費します。"
        >
          <div className={styles.pathRow}>
            <code className={styles.path}>{settings.claudePath ?? "見つかりません"}</code>
            <Button
              onClick={() => void pickFile("claude を選ぶ").then((p) => (p ? update({ claudePath: p }) : undefined))}
            >
              選ぶ
            </Button>
          </div>
        </Field>
        <Field
          label="解説の速さ"
          help={
            settings.coachSpeed === "fast"
              ? "Haiku で短く速く書きます。"
              : "Sonnet で書きます。少し待ちますが、将棋の説明が正確です。"
          }
        >
          <Segmented<CoachSpeed>
            label="解説の速さ"
            value={settings.coachSpeed}
            onChange={(coachSpeed) => void update({ coachSpeed })}
            options={[
              { value: "balanced", label: "正確さ重視" },
              { value: "fast", label: "速さ重視" },
            ]}
          />
        </Field>
        <CheckRow
          check={coachCheck}
          label="返事があるか確かめる"
          disabled={!settings.claudePath}
          disabledReason="Claude Code の場所を選んでください"
          onRun={() => void checkCoach()}
        />
      </section>

      <section className={styles.section} aria-labelledby="view-heading">
        <h2 id="view-heading" className={styles.heading}>
          表示
        </h2>
        <Field label="外観">
          <Segmented<Theme>
            label="外観"
            value={settings.theme}
            onChange={(theme) => void update({ theme })}
            options={[
              { value: "system", label: "システムに合わせる" },
              { value: "light", label: "ライト" },
              { value: "dark", label: "ダーク" },
            ]}
          />
        </Field>
      </section>

      <section className={styles.section} aria-labelledby="data-heading">
        <h2 id="data-heading" className={styles.heading}>
          データ
        </h2>
        <Field label="保存先" help="対局ごとに KIF と検討結果を保存します。KIF は ShogiHome などでも開けます。">
          <div className={styles.pathRow}>
            <code className={styles.path}>{dataDir}</code>
            {isTauri && (
              <Button
                onClick={async () => {
                  const { openPath } = await import("@tauri-apps/plugin-opener");
                  await openPath(dataDir);
                }}
              >
                Finder で開く
              </Button>
            )}
          </div>
        </Field>
      </section>
    </div>
  );
}

type CheckRowProps = {
  check: Check;
  label: string;
  disabled: boolean;
  disabledReason: string;
  onRun: () => void;
};

function CheckRow({ check, label, disabled, disabledReason, onRun }: CheckRowProps) {
  return (
    <div className={styles.check}>
      <Button
        onClick={onRun}
        busy={check.state === "running"}
        disabled={disabled || check.state === "running"}
        title={disabled ? disabledReason : undefined}
      >
        {label}
      </Button>
      {check.state === "ok" && <span className={styles.ok}>{check.message}</span>}
      {check.state === "error" && (
        <Banner>
          <span>{check.message}</span>
        </Banner>
      )}
    </div>
  );
}
