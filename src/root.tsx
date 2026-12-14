import { Links, Meta, Outlet, Scripts, ScrollRestoration } from 'react-router';
import { Provider } from 'react-redux';
import { store } from './state/store';
import { PWAUpdater } from './components/PWAUpdater/PWAUpdater';
import ErrorBoundaryPage from './pages/ErrorBoundary/ErrorBoundary';
import './fonts.css';
import './index.css';
import { SITE_NAME, gameUrl } from './siteConfig';

export function Layout({ children }: { children: React.ReactNode }) {
  const schemaData = {
    '@context': 'https://schema.org',
    '@type': ['VideoGame', 'WebApplication'],
    name: SITE_NAME,
    url: gameUrl(),
    description:
      'Play Ludo in your browser against bot opponents or with friends on the same device. No downloads needed.',
    playMode: ['MultiPlayer', 'SinglePlayer'],
    genre: ['Board Game', 'Local Multiplayer', 'Casual Game'],
    applicationCategory: 'Game',
    inLanguage: 'en',
    operatingSystem: 'Any',
    license: 'https://www.gnu.org/licenses/agpl-3.0.html',
    isBasedOn: 'https://github.com/priyanshurav/ludo.tn',
  };

  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />

        <meta
          name="description"
          content="Play Ludo in your browser against bot opponents or with friends on the same device. No downloads needed."
        />

        <meta name="theme-color" content="#7C5FFF" />
        <meta name="apple-mobile-web-app-title" content={SITE_NAME} />
        <meta property="og:site_name" content={SITE_NAME} />

        <link rel="icon" type="image/png" href="/icons/favicon-96x96.png" sizes="96x96" />
        <link rel="icon" type="image/svg+xml" href="/icons/favicon.svg" />
        <link rel="shortcut icon" href="/icons/favicon.ico" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />

        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schemaData) }}
        />

        <Meta />
        <Links />
      </head>
      <body>
        <Provider store={store}>
          <PWAUpdater />
          {children}
        </Provider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  return <Outlet />;
}

export function ErrorBoundary() {
  return <ErrorBoundaryPage />;
}
