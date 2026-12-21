import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import AnimatedFavicon from "../components/AnimatedFavicon";
import SoundEffects from "../components/SoundEffects";
import TrackSwitch from "../components/TrackSwitch";
import "./globals.css";

const bodyFont = Inter({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

const displayFont = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: "JobHunt India — Find your next move",
  description:
    "A cinematic job-discovery experience for GenAI, Data Engineering, UI/UX, Business Analyst and Software Engineering roles across India. Real listings, real links, updated daily.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#08090D",
  width: "device-width",
  initialScale: 1,
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${bodyFont.variable} ${displayFont.variable}`}>
      <head>
        <link rel="icon" href="/favicon.ico?v=7" sizes="any" />
        <link rel="shortcut icon" href="/favicon.ico?v=7" />
        <link rel="icon" href="/favicon.svg?v=7" type="image/svg+xml" sizes="any" />
        <link rel="icon" href="/favicon-32.png?v=7" type="image/png" sizes="32x32" />
        <link rel="icon" href="/favicon-16.png?v=7" type="image/png" sizes="16x16" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=7" />
        <link rel="mask-icon" href="/favicon.svg?v=7" color="#FF304F" />
        <link rel="manifest" href="/manifest.json?v=7" />
      </head>
      <body>
        <AnimatedFavicon />
        <SoundEffects />
        {children}
        {/* The owner's hidden role-track switch (Alt+Shift+T); renders nothing until opened. */}
        <TrackSwitch />
      </body>
    </html>
  );
}
