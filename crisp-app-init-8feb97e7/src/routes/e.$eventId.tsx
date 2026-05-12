import { createFileRoute, Outlet } from "@tanstack/react-router";
import { GuestSessionProvider } from "@/lib/guest-session";

export const Route = createFileRoute("/e/$eventId")({
  component: GuestLayout,
});

function GuestLayout() {
  const { eventId } = Route.useParams();
  return (
    <GuestSessionProvider eventId={eventId}>
      <Outlet />
    </GuestSessionProvider>
  );
}
