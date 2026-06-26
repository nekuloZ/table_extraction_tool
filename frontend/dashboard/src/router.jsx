import { createBrowserRouter, Navigate } from "react-router-dom";
import { ScheduleView } from "./views/ScheduleView";
import { LiveDataView } from "./views/LiveDataView";
import { StreamersView } from "./views/StreamersView";
import { ComparisonView } from "./views/ComparisonView";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <Navigate to="/live-data" replace />,
  },
  {
    path: "/schedule",
    element: <ScheduleView />,
  },
  {
    path: "/streamers",
    element: <StreamersView />,
  },
  {
    path: "/live-data",
    element: <LiveDataView />,
  },
  {
    path: "/live-comparison",
    element: <ComparisonView />,
  },
]);
