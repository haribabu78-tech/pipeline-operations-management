import { Navigate } from "react-router-dom";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { FeedbackBannerStack } from "../../components/ui/FeedbackBanner";
import { useAuth } from "../auth/auth-context";
import { leadsTitle, leadsSubtitle, subnav } from "./constants";
import type { LeadsView } from "./types";
import { LeadPoolView } from "./views/LeadPoolView";
import { MyLeadsView } from "./views/MyLeadsView";
import { FeedbackView } from "./views/FeedbackView";
import { CallbacksView } from "./views/CallbacksView";
import { AnalyticsView } from "./views/AnalyticsView";
import { SuperfoneView } from "./views/SuperfoneView";

const LeadsModule = ({ view }: { view: LeadsView }) => {
  const { session } = useAuth();
  const role = session?.user.role;

  if (!session) {
    return null;
  }

  const renderView = () => {
    switch (view) {
      case "pool":
        return <LeadPoolView />;
      case "my":
        return <MyLeadsView />;
      case "feedback":
        return <FeedbackView />;
      case "callbacks":
        return <CallbacksView />;
      case "analytics":
        return <AnalyticsView />;
      case "superfone":
        if (role !== "Owner" && role !== "Admin") {
          return <Navigate replace to="/leads/pool" />;
        }
        return <SuperfoneView />;
      default:
        return <Navigate replace to="/leads/pool" />;
    }
  };

  return (
    <ModulePageLayout
      moduleTab="Leads"
      title={leadsTitle[view]}
      subtitle={leadsSubtitle[view]}
      breadcrumbs={["Pipeline", "Leads", leadsTitle[view]]}
      subnav={subnav(role)}
    >
      {renderView()}
    </ModulePageLayout>
  );
};

export default LeadsModule;
export type { LeadsView } from "./types";
