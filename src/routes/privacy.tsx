import { createFileRoute, Link } from "@tanstack/react-router";
import { IAN_NAME, IAN_PHONE_DISPLAY, waLink } from "@/lib/contact";

export const Route = createFileRoute("/privacy")({ component: PrivacyPage });

function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 text-ink">
      <p className="eyebrow">IAN TECH Schemes</p>
      <h1 className="font-display text-4xl">Privacy Policy</h1>
      <p className="mt-4">
        IAN TECH Schemes helps teachers prepare schemes of work, lesson plans and related school
        documents.
      </p>
      <h2 className="mt-8 font-display text-2xl">What we use</h2>
      <p className="mt-2">
        When you sign in with Google, we receive your name, email address and profile picture from
        Google to create and secure your teacher account. We also store the documents and teaching
        details you save in your workspace so you can return to them.
      </p>
      <p className="mt-2">
        Document content you generate may be sent to the AI provider you or the site owner has
        configured, only to produce the document you requested.
      </p>
      <h2 className="mt-8 font-display text-2xl">Learner data</h2>
      <p className="mt-2">
        We do not sell learner data. Do not enter learner personal details that are not needed for
        your teaching documents.
      </p>
      <h2 className="mt-8 font-display text-2xl">Contact</h2>
      <p className="mt-2">
        Questions about privacy: WhatsApp{" "}
        <a
          className="font-semibold underline"
          href={waLink("254723278526")}
          target="_blank"
          rel="noreferrer"
        >
          {IAN_NAME} {IAN_PHONE_DISPLAY}
        </a>
        .
      </p>
      <p className="mt-6">
        <Link to="/terms" className="underline">
          Terms of Service
        </Link>
      </p>
    </main>
  );
}
