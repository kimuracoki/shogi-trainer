import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initBridge } from "./lib/bridge";
import "./styles/tokens.css";
import "./styles/global.css";

await initBridge();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
