import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: 'PropertySphere', template: '%s · PropertySphere' },
  description: 'Property listings, rental lifecycle and facility management platform',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#1d5ef1' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
