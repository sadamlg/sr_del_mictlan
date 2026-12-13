import '@fontsource/cinzel-decorative/400.css';
import '@fontsource-variable/open-sans/wght.css';
import '@fontsource-variable/montserrat/wght.css';
import Script from 'next/script';
import './globals.css';
import { AccountSessionProvider } from '../components/account/account-session.js';
import { CartProvider } from '../components/cart/cart-provider.js';
import { resolveAccountRequestUrl } from '../lib/account-api.js';
import CartDrawer from '../components/cart/cart-drawer.js';
import { mediaOrigin } from '../lib/media-url.js';
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from '../lib/site-metadata.js';

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
};

export default function RootLayout({ children }) {
  const mediaBaseOrigin = mediaOrigin(process.env.MEDIA_BASE_URL || '');

  return (
    <html lang="es" className="h-full antialiased" data-scroll-behavior="smooth">
      <head>
        {mediaBaseOrigin && <link rel="preconnect" href={mediaBaseOrigin} />}
        <meta name="mictlan-session-endpoint" content={resolveAccountRequestUrl('auth/session')} />
        <Script src="/account-session-bootstrap.js" strategy="beforeInteractive" />
      </head>
      <body className="min-h-full font-sans">
        <AccountSessionProvider>
          <CartProvider mediaBaseUrl={process.env.MEDIA_BASE_URL || ''}>
            <CartDrawer />
            {children}
          </CartProvider>
        </AccountSessionProvider>
      </body>
    </html>
  );
}
