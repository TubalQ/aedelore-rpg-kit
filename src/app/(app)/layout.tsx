import { AppShell } from "@/components/layout/app-shell";
import { AppSystemProvider } from "@/components/system/AppSystemProvider";
import { loadActiveSystem } from "@/systems/load";
import { appKinds } from "@/systems/runtime";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // The kinds the app reads in the browser; the root layout sent only the
  // public part. The same cached system the root layout loaded.
  const system = await loadActiveSystem();
  return (
    <AppSystemProvider kinds={appKinds(system)}>
      <AppShell>{children}</AppShell>
    </AppSystemProvider>
  );
}
