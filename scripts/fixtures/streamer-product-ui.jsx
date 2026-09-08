import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import StreamerComparisonPage from "../../frontend/dashboard/src/streamer-comparison/StreamerComparisonPage";
import "../../frontend/dashboard/src/styles.css";
createRoot(document.getElementById("root")).render(<BrowserRouter><main style={{padding:16,minWidth:0}}><StreamerComparisonPage /></main></BrowserRouter>);
