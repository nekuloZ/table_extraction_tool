import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { getTheme, setTheme } from "./lib/theme";

setTheme(getTheme(), { persist: false });

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
