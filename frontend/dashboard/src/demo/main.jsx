import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installFetchInterceptor } from "./fetch-interceptor";
import { installDemoScenarioController } from "./scenarioState";
import App from "../App";

installDemoScenarioController();
installFetchInterceptor();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
