import { useEffect, type ReactNode } from 'react'

export type LegalPageKind = 'tos' | 'pp'

const EFFECTIVE_DATE = 'January 1, 2027'
const SITE_HOST = 'webprojecthosting.com'
const SITE_URL = `https://${SITE_HOST}`

/** `/tos`, `/pp`, and the same paths with a trailing slash. */
export function legalPageFromPath(pathname: string): LegalPageKind | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/tos') return 'tos'
  if (path === '/pp') return 'pp'
  return null
}

function LegalLayout(props: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${props.title} · Adventures of the Almighty`
    document.documentElement.dataset.theme = 'dark'
  }, [props.title])

  return (
    <div className="mb-legal-page">
      <header className="mb-legal-top">
        <a className="mb-legal-home" href="/">
          Adventures of the Almighty
        </a>
        <nav className="mb-legal-nav" aria-label="Legal">
          <a href="/tos">Terms of Service</a>
          <a href="/pp">Privacy Policy</a>
        </nav>
      </header>
      <article className="fb-dialog mb-legal-card">
        <h1>{props.title}</h1>
        <p className="mb-legal-meta">Effective {EFFECTIVE_DATE}</p>
        {props.children}
      </article>
    </div>
  )
}

function TermsOfService() {
  return (
    <LegalLayout title="Terms of Service">
      <p>
        These Terms of Service govern your use of Adventures of the Almighty (the “Game”),
        including the website at <a href={SITE_URL}>{SITE_HOST}</a> and the Discord Activity.
        By playing or using the Game, you agree to these terms and to the{' '}
        <a href="/pp">Privacy Policy</a>.
      </p>

      <h2>The Game</h2>
      <p>
        Adventures of the Almighty is a survival crafting game. You can play as a guest or
        sign in with Discord. Progress, shared worlds, chat, and leaderboards are provided
        so you can play alone or with others.
      </p>

      <h2>Accounts and names</h2>
      <p>
        Guests choose a display name. Discord players use the name from their Discord
        account. You are responsible for activity under your session. Do not impersonate
        another person or use a name that is unlawful or abusive.
      </p>

      <h2>Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>cheat, exploit bugs, or interfere with shared worlds or the game servers</li>
        <li>harass, threaten, or abuse other players, including in chat or display names</li>
        <li>attempt to access another player’s saves, session, or account</li>
        <li>disrupt the service, scrape it aggressively, or probe it for vulnerabilities</li>
        <li>use the Game for unlawful purposes</li>
      </ul>
      <p>
        We may refuse service, reset progress, or block access if these terms are broken
        or if we need to protect the Game or other players.
      </p>

      <h2>Your content</h2>
      <p>
        Display names, chat messages, and feedback you submit remain yours. You give us
        permission to host, display, and store that content as needed to run the Game.
        Other players in the same world can see your display name and chat. Leaderboards
        show display names and scores publicly.
      </p>

      <h2>Game data</h2>
      <p>
        Worlds, inventories, scores, and related progress are part of the Game. We may
        change, reset, or remove game data when we update the Game, fix problems, or
        retire a feature. Shared public realms are shared with other players.
      </p>

      <h2>Intellectual property</h2>
      <p>
        The Game, including its code, art, audio, and branding, belongs to its operator
        or its licensors. You may play the Game. You may not copy, sell, or redistribute
        it except as allowed by law.
      </p>

      <h2>Disclaimer</h2>
      <p>
        The Game is provided “as is” and “as available.” We do not promise that it will
        be uninterrupted, error-free, or that progress will never be lost. Multiplayer
        depends on the network and on other players.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the fullest extent allowed by law, the operator is not liable for indirect,
        incidental, or consequential damages, or for lost progress, lost data, or lost
        play time, arising from your use of the Game.
      </p>

      <h2>Changes</h2>
      <p>
        We may update the Game and these terms. The effective date at the top of this
        page will change when the terms change. Continued use after an update means you
        accept the revised terms.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about these terms can be sent through the Game website at{' '}
        <a href={SITE_URL}>{SITE_HOST}</a>.
      </p>
    </LegalLayout>
  )
}

function PrivacyPolicy() {
  return (
    <LegalLayout title="Privacy Policy">
      <p>
        This Privacy Policy explains what Adventures of the Almighty (the “Game”) collects,
        how it is used, and the choices you have. It covers the website at{' '}
        <a href={SITE_URL}>{SITE_HOST}</a> and the Discord Activity. See also the{' '}
        <a href="/tos">Terms of Service</a>.
      </p>

      <h2>Information we collect</h2>
      <p>Depending on how you play, we collect:</p>
      <ul>
        <li>
          <strong>Guest play:</strong> a guest identifier, the display name you choose, and
          a session token stored in your browser.
        </li>
        <li>
          <strong>Discord sign-in or Activity:</strong> Discord user ID, username, display
          name, server nickname when Discord provides one, and avatar URL. Discord sign-in
          asks for identity and server-membership details needed to install and launch the
          Activity.
        </li>
        <li>
          <strong>Game progress:</strong> saves, inventory, position, scores, bosses
          defeated, settings, and summaries of worlds you have played.
        </li>
        <li>
          <strong>Multiplayer:</strong> your display name, position, and actions in a shared
          world, plus chat messages you send. Other players in that world can see this.
        </li>
        <li>
          <strong>Leaderboards:</strong> display name, handle, and best scores for score,
          bosses, depth, and days survived. These boards are public.
        </li>
        <li>
          <strong>Feedback:</strong> thumbs up or down, optional tags, and an optional note.
        </li>
        <li>
          <strong>Gameplay telemetry:</strong> events such as starting a session, copying or
          joining an invite, and play-style counts such as tiles mined or planes reached.
        </li>
        <li>
          <strong>Technical data:</strong> request origin, session expiry, and similar
          server logs needed to run and secure the Game.
        </li>
      </ul>

      <h2>Cookies, storage, and similar tools</h2>
      <ul>
        <li>
          The browser stores your session, guest identity, profile, saves, and tutorial
          flag in local storage.
        </li>
        <li>
          Discord website sign-in uses short-lived cookies to complete the login safely.
        </li>
        <li>
          The site loads Simple Analytics, a privacy-first analytics service that counts
          page visits.
        </li>
        <li>
          The title page may load a font from Google Fonts, which can receive your IP
          address and browser details.
        </li>
      </ul>

      <h2>How we use information</h2>
      <p>We use this information to:</p>
      <ul>
        <li>run the Game, save progress, and restore sessions</li>
        <li>show you in shared worlds and on leaderboards</li>
        <li>carry guest progress over when you sign in with Discord</li>
        <li>understand play, fix problems, and review feedback</li>
        <li>protect the service against abuse</li>
      </ul>
      <p>We do not sell your personal information.</p>

      <h2>Who can see information</h2>
      <p>
        Other players can see your display name, avatar when shown, and in-world actions
        and chat. Leaderboard names and scores are public. Discord receives the sign-in
        and Activity data needed to authenticate you. Hosting, analytics, and font
        providers process technical data as part of delivering the site. We may disclose
        information if required by law.
      </p>

      <h2>How long we keep information</h2>
      <p>
        Session tokens expire after 7 days. Profiles, saves, scores, feedback, and
        telemetry stay on the game server while needed to operate the Game, unless we
        delete them sooner. Chat in a shared world is kept in the live world history for
        that session, up to the most recent lines. Browser storage stays until you clear
        it.
      </p>

      <h2>Children</h2>
      <p>
        The Game is not directed at children under 13. We do not knowingly collect
        personal information from children under 13. If you believe a child has provided
        personal information, contact us so we can delete it.
      </p>

      <h2>Your choices</h2>
      <p>
        You can play as a guest without Discord. You can clear site data in your browser
        to remove local saves and the local session. You can ask us to delete server-side
        progress tied to your guest or Discord identity by contacting us through the Game
        website. Discord’s own privacy policy covers data Discord collects.
      </p>

      <h2>Changes</h2>
      <p>
        We may update this policy. The effective date at the top of this page will change
        when the policy changes.
      </p>

      <h2>Contact</h2>
      <p>
        Privacy questions can be sent through the Game website at{' '}
        <a href={SITE_URL}>{SITE_HOST}</a>.
      </p>
    </LegalLayout>
  )
}

export function LegalPage(props: { kind: LegalPageKind }) {
  return props.kind === 'tos' ? <TermsOfService /> : <PrivacyPolicy />
}
