import { AppNav } from "@/components/AppNav";

export default function NotificationsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {children}
      <AppNav />
    </>
  );
}
