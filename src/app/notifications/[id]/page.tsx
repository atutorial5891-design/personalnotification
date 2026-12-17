import { EditNotification } from "@/components/EditNotification";

export default async function EditNotificationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <main className="app-shell">
      <p className="muted" style={{ marginBottom: "0.35rem" }}>
        Update reminder
      </p>
      <h1 style={{ margin: "0 0 1rem", fontSize: "1.8rem" }}>Edit notification</h1>
      <EditNotification id={id} />
    </main>
  );
}
