import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'VoxNexus — Sovereign Watch & Voice Mesh',
  description: 'Multi-user WatchTalk, Headscale mesh, Axonwall OpenLDAP & Eluvix Switchyard pairing portal.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased selection:bg-cyan-500/30 selection:text-cyan-200">{children}</body>
    </html>
  );
}
