import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from '@/components/Shell';

export const metadata: Metadata = {
  title: { default: 'CricCampus — Bangladesh’s National Campus Cricket Ecosystem', template: '%s · CricCampus' },
  description: 'Live ball-by-ball scoring, digital cricket IDs, national campus rankings and Hall Fest / inter-university tournament management for Bangladesh.',
  applicationName: 'CricCampus',
};
export const viewport: Viewport = { themeColor: '#0b1530', width: 'device-width', initialScale: 1 };

const themeScript = `try{var t=localStorage.getItem('cc_theme');if(t!=='light')document.documentElement.classList.add('dark')}catch(e){document.documentElement.classList.add('dark')}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
