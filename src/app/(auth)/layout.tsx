import { LANDING_ART } from "@/lib/landing/landing";
import { loadActiveSystem } from "@/systems/load";

/** The sign-in pages, over the active system's hero art when its theme has one. */
export default async function AuthLayout({ children }: { children: React.ReactNode }): Promise<React.JSX.Element> {
  const { theme } = await loadActiveSystem();
  const art = theme.hero?.image ? `${LANDING_ART}/${theme.hero.image}` : null;
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-bg-base px-4">
      {art && (
        <img
          src={art}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[center_58%]"
          style={{ filter: "brightness(.5) saturate(.85)" }}
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(85% 85% at 50% 50%, rgba(10,10,15,.35), var(--color-bg-base) 84%)",
        }}
      />
      <div className="relative z-10 w-full max-w-md">{children}</div>
    </div>
  );
}
