import { NotificationForm } from "@/components/NotificationForm";

export default function NewNotificationPage() {
  return (
    <main className="app-shell">
      <p className="muted" style={{ marginBottom: "0.35rem" }}>
        New reminder · IST
      </p>
      <h1 style={{ margin: "0 0 1rem", fontSize: "1.8rem" }}>Add notification</h1>
      <NotificationForm />
    </main>
  );
}
