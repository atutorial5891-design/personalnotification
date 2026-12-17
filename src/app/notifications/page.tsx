import { NotificationList } from "@/components/NotificationList";

export default function NotificationsPage() {
  return (
    <main className="app-shell">
      <p className="muted" style={{ marginBottom: "0.35rem" }}>
        Saved reminders
      </p>
      <h1 style={{ margin: "0 0 1rem", fontSize: "1.8rem" }}>Notifications</h1>
      <NotificationList />
    </main>
  );
}
