"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider } from "next-auth/react";
import { useState, type ReactNode } from "react";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { GlobalErrorHandler } from "@/components/layout/global-error-handler";
import { LocaleHydrator } from "@/components/layout/locale-hydrator";
import { AccountPreferencesSync } from "@/components/layout/account-preferences-sync";
import { ToastContainer } from "@/components/ui/toast-container";
import { useToastStore } from "@/stores/toast-store";
import { errorMessage } from "@/lib/api/error-message";
import { ApiError } from "@/lib/api/client";
import { RequestLocaleProvider } from "@/lib/i18n/locale-context";
import { registerDictionary, type ServedDictionary } from "@/lib/i18n/dictionary-holder";
import type { Locale } from "@/lib/schemas/preferences";

/**
 * `locale` is the language the server rendered this request in (the cookie),
 * and `dictionary` its texts (client-dictionary.ts): the browser bundles no
 * dictionary. Registered during render, before any child renders (the toasts
 * and the error boundary here too), so the first browser render reads the
 * texts the server rendered with. Idempotent, as I18nOverridesProvider.
 */
export function Providers({ children, locale, dictionary }: { children: ReactNode; locale: Locale; dictionary: ServedDictionary }) {
  registerDictionary(dictionary);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        // Every failed mutation is shown to the user (rule 4), in the user's
        // language, unless the component handles the error itself.
        mutationCache: new MutationCache({
          onError: (error, _variables, _context, mutation) => {
            if (mutation.meta?.handlesErrors) return;
            useToastStore.getState().addToast(errorMessage(error), "error");
          },
        }),
        defaultOptions: {
          queries: {
            staleTime: 30 * 1000,
            // One more try for a hiccup. A 401, 403 or 404 is an answer (signed
            // out, no access, gone), and asking again only put a second error
            // in the console, as when a campaign was handed over or deleted.
            retry: (failures, error) => failures < 1 && !(error instanceof ApiError && [401, 403, 404].includes(error.status)),
          },
        },
      })
  );

  return (
    <SessionProvider>
      <RequestLocaleProvider locale={locale}>
        <QueryClientProvider client={queryClient}>
          <ErrorBoundary>
            <GlobalErrorHandler />
            <LocaleHydrator initial={locale} />
            <AccountPreferencesSync />
            {children}
          </ErrorBoundary>
          <ToastContainer />
        </QueryClientProvider>
      </RequestLocaleProvider>
    </SessionProvider>
  );
}
