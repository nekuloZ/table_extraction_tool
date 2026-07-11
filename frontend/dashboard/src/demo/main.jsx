import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installFetchInterceptor } from "./fetch-interceptor";
import App from "../App";

installFetchInterceptor();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
