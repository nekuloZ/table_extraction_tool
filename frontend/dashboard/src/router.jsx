import {
  createBrowserRouter,
  createHashRouter,
  Navigate,
} from "react-router-dom";
import { ScheduleView } from "./views/ScheduleView";
import { LiveDataView } from "./views/LiveDataView";
import { QianchuanDataView } from "./views/QianchuanDataView";
import {
  QianchuanMaterialDetailView,
  QianchuanMaterialsView,
} from "./views/QianchuanMaterialsView";
import { StreamersView } from "./views/StreamersView";
import { StreamerDetailView } from "./views/StreamerDetailView";
import { StreamerComparisonView } from "./views/StreamerComparisonView";
import { ComparisonView } from "./views/ComparisonView";
import { AccountBenchmarkView } from "./views/AccountBenchmarkView";
import { CompetitorsView } from "./views/CompetitorsView";
import { BrowserSessionsView } from "./views/BrowserSessionsView";
import { QianchuanPlansView } from "./views/QianchuanPlansView";
import { CommentAnalysisView } from "./views/CommentAnalysisView";
import { LoginView } from "./views/LoginView";

const isDemo = import.meta.env.VITE_DEMO_MODE;
const createRouter = isDemo ? createHashRouter : createBrowserRouter;

const routes = [
  { path: "/account-benchmark", element: <AccountBenchmarkView /> },
  { path: "/login", element: <LoginView /> },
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
    path: "/streamers/:streamerId",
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
    path: "/qianchuan-plans",
    element: <QianchuanPlansView />,
  },
  {
    path: "/qianchuan-materials",
    element: <QianchuanMaterialsView />,
  },
  {
    path: "/qianchuan-materials/live-room",
    element: <QianchuanMaterialDetailView />,
  },
  {
    path: "/qianchuan-materials/material",
    element: <QianchuanMaterialDetailView />,
  },
  {
    path: "/live-comparison",
    element: <ComparisonView />,
  },
  {
    path: "/streamer-comparison",
    element: <StreamerComparisonView />,
  },
  {
    path: "/competitors",
    element: <CompetitorsView />,
  },
  {
    path: "/browser-sessions",
    element: <BrowserSessionsView />,
  },
  {
    path: "/comment-analysis",
    element: <CommentAnalysisView />,
  },
];

export const router = createRouter(routes);
