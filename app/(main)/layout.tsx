import { AppHeader } from "@/components/app-header";

export default function MainLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      <AppHeader />
      <main className="h-[calc(100svh-3.5rem)] overflow-hidden">{children}</main>
    </>
  );
}
