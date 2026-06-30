import { createBrowserRouter, Navigate } from "react-router-dom";
import { ScheduleView } from "./views/ScheduleView";
import { LiveDataView } from "./views/LiveDataView";
import { QianchuanDataView } from "./views/QianchuanDataView";
import { QianchuanMaterialsView } from "./views/QianchuanMaterialsView";
import { CaptureExecutorsView } from "./views/CaptureExecutorsView";
import { CaptureLabView } from "./views/CaptureLabView";
import { StreamersView } from "./views/StreamersView";
import { StreamerDetailView } from "./views/StreamerDetailView";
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
    path: "/streamers/:hostName",
    element: <StreamerDetailView />,
  },
  {
    path: "/live-data",
    element: <LiveDataView />,
  },
  {
    path: "/qianchuan-data",
    element: <QianchuanDataView />,
  },
  {
    path: "/qianchuan-materials",
    element: <QianchuanMaterialsView />,
  },
  {
    path: "/capture-executors",
    element: <CaptureExecutorsView />,
  },
  {
    path: "/capture-lab",
    element: <CaptureLabView />,
  },
  {
    path: "/live-comparison/session/:sheetId",
    element: <ComparisonView />,
  },
  {
    path: "/live-comparison",
    element: <ComparisonView />,
  },
]);
