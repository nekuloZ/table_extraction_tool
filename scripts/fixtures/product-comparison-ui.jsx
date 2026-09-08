import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import ComparisonApp from "../../frontend/dashboard/src/comparison/App";
import "../../frontend/dashboard/src/styles.css";
createRoot(document.getElementById("root")).render(
  <BrowserRouter><main style={{padding:16,minWidth:0}}><ComparisonApp /></main></BrowserRouter>
);
