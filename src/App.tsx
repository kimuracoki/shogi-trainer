import { useEffect } from "react";
import styles from "./App.module.css";
import { Banner } from "./components/ui";
import { HistoryView } from "./features/history/HistoryView";
import { useLibrary } from "./features/history/libraryStore";
import { PlayView } from "./features/play/PlayView";
import { ReviewView } from "./features/review/ReviewView";
import { SettingsView } from "./features/settings/SettingsView";
import { useSettings } from "./features/settings/settingsStore";
import { useNavigation, type View } from "./navigation";

const NAV: { name: View["name"]; label: string }[] = [
  { name: "play", label: "対局" },
  { name: "history", label: "記録" },
  { name: "settings", label: "設定" },
];

export default function App() {
  const { view, go } = useNavigation();
  const { loaded, loadError, settings, load } = useSettings();
  const loadLibrary = useLibrary((s) => s.load);

  useEffect(() => {
    void load();
    void loadLibrary();
  }, [load, loadLibrary]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === "system") delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
  }, [settings.theme]);

  const current = view.name === "review" ? "history" : view.name;

  return (
    <div className={styles.app}>
      <nav className={styles.sidebar} aria-label="画面">
        <div className={styles.titlebar} data-tauri-drag-region />
        <ul className={styles.nav}>
          {NAV.map((item) => (
            <li key={item.name}>
              <button
                type="button"
                className={styles.navItem}
                aria-current={current === item.name ? "page" : undefined}
                onClick={() => go({ name: item.name } as View)}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <main className={styles.main}>
        <div className={styles.titlebar} data-tauri-drag-region />
        {loadError && (
          <div className={styles.mainBanner}>
            <Banner>{loadError}</Banner>
          </div>
        )}
        {loaded && (
          <div className={styles.content}>
            {view.name === "play" && <PlayView />}
            {view.name === "history" && <HistoryView />}
            {view.name === "review" && <ReviewView gameId={view.gameId} />}
            {view.name === "settings" && <SettingsView />}
          </div>
        )}
      </main>
    </div>
  );
}
