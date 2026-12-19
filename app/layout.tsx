import { Setup } from './sign-in'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource-variable/fraunces/index.css'
import './style.css'
import './screens.css'
import './recipe-editor.css'
export const metadata = {
  title: 'Nemt',
  description: 'Familiens madplan, indkøb og opskrifter',
  manifest: '/app.webmanifest',
  icons: { icon: '/mark.svg', apple: '/icon-180.png' },
  appleWebApp: { capable: true, title: 'Nemt', statusBarStyle: 'default' },
}
export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#174d38',
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="da">
      <body>
        <Setup />
        {children}
      </body>
    </html>
  )
}
