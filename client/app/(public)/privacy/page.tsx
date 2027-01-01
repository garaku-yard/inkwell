import type { Metadata } from "next"

import { LegalPage } from "@/components/legal-page"

export const metadata: Metadata = { title: "Privacy — Inkwell" }

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="1 January 2027">
      <p>
        Inkwell is local-first. The short version: your writing stays where you
        put it, and Inkwell does not run any third-party tracking or analytics.
        This policy explains what the hosted service stores when you choose to
        use it.
      </p>

      <h2>Desktop app</h2>
      <p>
        On the desktop build your projects, notes, and vault files are stored on
        your own machine — in a local SQLite database and, for vault notes, as
        plain <code>.md</code> files in a folder you choose. No account is
        required and nothing is sent to a server unless you explicitly connect
        to the hosted service.
      </p>

      <h2>The hosted service</h2>
      <p>
        If you create an account on the hosted service, we store the data needed
        to run it: your email address, username, and any profile details you
        add; the projects, notes, and comments you create or that are shared
        with you; and your workspace, organization and collaboration
        relationships. For each sign-in we also keep the IP address and the
        browser or device it came from, so that you can see and end your active
        sessions. Signing in uses httpOnly cookies, which are only there to keep
        you signed in. We use this data only to
        operate the service for you — to sync your work, enable collaboration,
        and send account and notification emails.
      </p>

      <h2>Payments</h2>
      <p>
        Paid subscriptions are processed by our Merchant of Record,{" "}
        <a href="https://www.paddle.com">Paddle.com</a>. Paddle collects and
        processes your payment details directly;{" "}
        <strong>Inkwell never receives or stores your card or bank details</strong>
        . We store only what we need to apply your plan: your subscription
        status, tier, seat count, and renewal date, plus the Paddle subscription
        and customer identifiers that link your account to your Paddle
        subscription. Paddle&apos;s handling of your payment data is governed by
        the{" "}
        <a href="https://www.paddle.com/legal/privacy">Paddle Privacy Policy</a>.
      </p>

      <h2>AI provider keys</h2>
      <p>
        AI features can use your own provider keys. On the desktop app, keys are
        stored in your operating system&apos;s keychain and chat requests go
        directly from your machine to the provider you chose. On a hosted
        instance, keys are encrypted at rest (AES-256-GCM) and only decrypted
        server-side at the moment a request is dispatched. Inkwell never sends
        your keys anywhere except the provider you configured. When you choose
        managed AI, the writing and instructions needed for your request are sent
        to the provider operated for Inkwell, and token usage is recorded to apply
        your plan allowance.
      </p>

      <h2>Email</h2>
      <p>
        When email notifications are enabled, the hosted service sends mail
        (welcome, collaboration invites, and notifications) through an email
        provider. You can turn notification emails off in Settings. We still
        email you about things you could lose work over, such as an unpaid
        organization that is about to be deleted.
      </p>

      <h2>Keeping and deleting your data</h2>
      <p>
        We keep your account data for as long as your account exists. When you
        delete your account in Settings, you are signed out everywhere and can no
        longer sign in, and your profile photo is removed. Everything else the
        account holds is erased 30 days later: your profile, projects, comments,
        saved AI keys, notifications and our record of your subscription. A
        comment other people replied to stays as &quot;[deleted]&quot;, without
        your name. Notifications and emails already sent to other people are not
        recalled.
      </p>
      <p>
        If your account belongs to an organization, the organization manages it.
        One of its admins has to remove you before you can delete the account,
        and its projects stay with the organization. If that isn&apos;t
        possible, email us.
      </p>
      <p>
        If an organization stays without a Business plan for 6 months, we may
        delete it and its projects, after emailing its owner twice.
      </p>
      <p>
        Billing records held by Paddle are retained by
        Paddle as required for tax and accounting.
      </p>

      <h2>Your rights</h2>
      <p>
        Depending on where you live, you may have rights to access, correct, or
        delete the personal data we hold about you, or to object to its
        processing. To exercise them, use the controls in Settings or email{" "}
        <a href="mailto:support@garakuyard.com">support@garakuyard.com</a>.
      </p>

      <h2>What we don&apos;t do</h2>
      <p>
        No advertising, no selling of data, and no third-party analytics or
        tracking scripts in the app.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about privacy, or to reach the data controller for the hosted
        service, email{" "}
        <a href="mailto:support@garakuyard.com">support@garakuyard.com</a>.
      </p>
    </LegalPage>
  )
}
