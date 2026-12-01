import type { ReactNode } from 'react'
import { Footer, Layout, Navbar } from 'nextra-theme-docs'
import { Head } from 'nextra/components'
import { getPageMap } from 'nextra/page-map'
import { TlGlyph } from '../components/Tl.tsx'
import { SOURCE_URL, SourceLink } from '../components/SourceLink.tsx'
import { SiteSearch } from '../components/SiteSearch.tsx'
import { MovedRedirect } from '../components/MovedRedirect.tsx'

import '@fontsource/fira-sans/400.css'
import '@fontsource/fira-sans/400-italic.css'
import '@fontsource/fira-sans/500.css'
import '@fontsource/fira-sans/600.css'
import '@fontsource/fira-sans/700.css'
import '@fontsource/fira-code/400.css'
import '@fontsource/fira-code/500.css'
import '@fontsource/fira-code/600.css'
import 'katex/dist/katex.min.css'
import 'nextra-theme-docs/style.css'
import '../styles/globals.css'
import '../styles/advanced/wire-transfer.css'
import '../styles/advanced/lossy-network.css'
import '../styles/advanced/stuck-transition.css'
import '../styles/advanced/split-brain-restart.css'
import '../styles/advanced/cdc-cache.css'
import '../styles/advanced/orphan-cleanup.css'
import '../styles/advanced/islanders.css'
import '../styles/advanced/agentic-development.css'
import '../styles/spec-files.css'
import '../styles/spec-diff.css'

export const metadata = {
  title: {
    default: 'Think TLA+: an interactive TLA+ tutorial for software engineers in the age of AI agents',
    template: '%s – Think TLA+',
  },
  description:
    'Learn what TLA+ is and how it works by poking at a tiny concurrent program until it breaks.',
  authors: [{ name: 'Heqing Ya' }],
}

function Logo() {
  return (
    <span className="site-logo">
      <span className="site-logo-glyph" aria-hidden>
        <TlGlyph kind="diamond" />
        <TlGlyph kind="box" />
      </span>
      Think TLA+
      <span className="site-logo-tag">An interactive TLA+ tutorial for software engineers in the age of AI agents</span>
    </span>
  )
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <Head
        color={{
          hue: { light: 232, dark: 228 },
          saturation: { light: 52, dark: 70 },
          lightness: { light: 42, dark: 72 },
        }}
        backgroundColor={{ light: '#fcfcfd', dark: '#13161e' }}
        faviconGlyph="◇"
      />
      <body>
        <MovedRedirect />
        <Layout
          navbar={<Navbar logo={<Logo />} projectLink={SOURCE_URL} />}
          search={<SiteSearch />}
          pageMap={await getPageMap()}
          docsRepositoryBase="https://lamport.azurewebsites.net/tla/tla.html"
          editLink={null}
          feedback={{ content: null }}
          footer={
            <Footer>
              <span className="site-footer">
                By <a href="https://www.linkedin.com/in/heqing-ya">Heqing Ya</a>, using <a href="https://www.databricks.com/blog/introducing-omnigent-meta-harness-combine-control-and-share-your-agents">Omnigent</a>{' '}
                and <a href="https://www.databricks.com/product/artificial-intelligence/unity-gateway">Databricks Unity Gateway</a>. <SourceLink />
              </span>
            </Footer>
          }
        >
          {children}
        </Layout>
        {/* Cloudflare Web Analytics */}
        <script
          type="module"
          src="https://static.cloudflareinsights.com/beacon.min.js"
          data-cf-beacon='{"token": "a32ec47d63b943afbec85fa45a5d0dd0"}'
        />
      </body>
    </html>
  )
}
