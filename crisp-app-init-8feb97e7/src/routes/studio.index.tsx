import { createFileRoute } from "@tanstack/react-router";
import { DashboardOverview } from "@/components/studio/DashboardOverview";

export const Route = createFileRoute("/studio/")({
  head: () => ({
    meta: [
      { title: "Dashboard — Pixmagic Studio" },
      { name: "description", content: "Your studio overview, events, and revenue." },
    ],
  }),
  component: DashboardOverview,
});
