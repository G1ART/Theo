import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import { AuthBootstrap } from "@/components/AuthBootstrap";
import { ExistingUserCompletionBanner } from "@/components/auth/ExistingUserCompletionBanner";
import { Header } from "@/components/Header";
import { HtmlLangSync } from "@/components/HtmlLangSync";
import { MigrationGuard } from "@/components/MigrationGuard";
import { ProfileBootstrap } from "@/components/ProfileBootstrap";
import { RandomIdBanner } from "@/components/RandomIdBanner";
import { BackToTopFab } from "@/components/ui/BackToTopFab";
import { ActingAsProvider } from "@/context/ActingAsContext";
import { RoleModeProvider } from "@/context/RoleModeContext";
import { TourProvider } from "@/components/tour";
import { IrDemoBanner } from "@/components/irDemo/IrDemoBanner";
import { ListScrollRestorer } from "@/components/list/ListScrollRestorer";
import { EntryTrailTracker } from "@/components/nav/EntryTrailTracker";
import { FEED_RELOAD_BOOT_SCRIPT } from "@/lib/feed/feedSessionKeys";
import { feedWalkBootScript } from "@/lib/feed/walk/boot";
import { LIST_RELOAD_BOOT_SCRIPT } from "@/lib/list/scrollRestore";
import { VIEWER_PENDING_BOOT_SCRIPT } from "@/lib/artworks/viewerFields";
import { LocaleProvider } from "@/lib/i18n/LocaleContext";
import Script from "next/script";
import {
  LOCALE_COOKIE,
  defaultLocaleFromRequest,
  normalizeLocale,
  type Locale,
} from "@/lib/i18n/locale";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  adjustFontFallback: true,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// SUIT — the Theo brand UI typeface. Covers both Hangul and Latin, so it is
// the primary font for every locale. Self-hosted (next/font/local) with a
// subset of weights (300–800) that the design system actually uses.
const suit = localFont({
  variable: "--font-suit",
  display: "swap",
  src: [
    { path: "./fonts/SUIT-Light.otf", weight: "300", style: "normal" },
    { path: "./fonts/SUIT-Regular.otf", weight: "400", style: "normal" },
    { path: "./fonts/SUIT-Medium.otf", weight: "500", style: "normal" },
    { path: "./fonts/SUIT-SemiBold.otf", weight: "600", style: "normal" },
    { path: "./fonts/SUIT-Bold.otf", weight: "700", style: "normal" },
    { path: "./fonts/SUIT-ExtraBold.otf", weight: "800", style: "normal" },
  ],
});

export const metadata: Metadata = {
  title: "Theo — Artist-centric community",
  description: "Share works, connect with artists and collectors.",
  ...(process.env.NEXT_PUBLIC_IR_DEMO === "true"
    ? { robots: { index: false, follow: false } }
    : {}),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#101010" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Resolve the SSR locale from the request so that server- and
  // client-rendered translations agree during hydration.
  //
  // 1) Explicit user pick lives in the `ab_locale` cookie — trust it.
  // 2) First-visit fallback: Vercel geo + Accept-Language via
  //    `defaultLocaleFromRequest`.
  //
  // Without this seed, `useT()` used to start with `"en"` on the server
  // and jump to `"ko"` on the client (from `document.cookie`), producing
  // React #418 text mismatches that in turn made React 19 regenerate the
  // tree client-side (which reset the TheoLogo reveal timer).
  const cookieStore = await cookies();
  const hdrs = await headers();
  const cookieLocale = cookieStore.get(LOCALE_COOKIE)?.value ?? null;
  const initialLocale: Locale = cookieLocale
    ? normalizeLocale(cookieLocale)
    : defaultLocaleFromRequest(hdrs);

  return (
    <html lang={initialLocale}>
      <body
        className={`${suit.variable} ${geistSans.variable} ${geistMono.variable} antialiased`}
        translate="no"
      >
        <script id="feed-walk-boot" dangerouslySetInnerHTML={{ __html: feedWalkBootScript(initialLocale) }} />
        <Script id="feed-reload-scroll" strategy="beforeInteractive">
          {FEED_RELOAD_BOOT_SCRIPT}
        </Script>
        <Script id="list-reload-scroll" strategy="beforeInteractive">
          {LIST_RELOAD_BOOT_SCRIPT}
        </Script>
        <Script id="viewer-pending" strategy="beforeInteractive">
          {VIEWER_PENDING_BOOT_SCRIPT}
        </Script>
        <LocaleProvider initialLocale={initialLocale}>
          <HtmlLangSync />
          <AuthBootstrap />
          <EntryTrailTracker />
          <MigrationGuard />
          <ProfileBootstrap />
          <ActingAsProvider>
            <RoleModeProvider>
            <TourProvider>
              <IrDemoBanner />
              <Header />
              <ListScrollRestorer />
              <RandomIdBanner />
              <ExistingUserCompletionBanner />
              {children}
              {/* Global "back to top" FAB. Mounted once at the root so
                  every tall page (feed, artwork detail, artist portfolio,
                  exhibition detail, search) gets the affordance without
                  per-page wiring. It sits on the sticky-bar layer, under
                  menus and modal scrims. */}
              <BackToTopFab />
            </TourProvider>
            </RoleModeProvider>
          </ActingAsProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
