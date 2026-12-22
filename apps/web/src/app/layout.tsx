import type { Metadata } from "next";
import { Anek_Bangla, Anek_Devanagari, Anek_Kannada, Anek_Latin, Anek_Tamil, JetBrains_Mono } from "next/font/google";
import { SpotlightTracker } from "@/components/ui/motion";
import "./globals.css";

// Anek, by Ek Type in Mumbai: one family drawn for every script the shops write in, so Kannada and
// Hindi names sit beside English ones without changing voice. Only the scripts on a page download.
const latin = Anek_Latin({ variable: "--anek-latin", subsets: ["latin", "latin-ext"], axes: ["wdth"] });
const devanagari = Anek_Devanagari({ variable: "--anek-devanagari", subsets: ["devanagari"], axes: ["wdth"], preload: false });
const kannada = Anek_Kannada({ variable: "--anek-kannada", subsets: ["kannada"], axes: ["wdth"], preload: false });
const tamil = Anek_Tamil({ variable: "--anek-tamil", subsets: ["tamil"], axes: ["wdth"], preload: false });
const bangla = Anek_Bangla({ variable: "--anek-bangla", subsets: ["bengali"], axes: ["wdth"], preload: false });
const mono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Munshi",
  description: "A voice-first AI bookkeeper for Indian shops.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${latin.variable} ${devanagari.variable} ${kannada.variable} ${tamil.variable} ${bangla.variable} ${mono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <SpotlightTracker />
        {children}
      </body>
    </html>
  );
}
