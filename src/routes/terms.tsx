import { createFileRoute, Link } from "@tanstack/react-router";
import { IAN_NAME, IAN_PHONE_DISPLAY, waLink } from "@/lib/contact";

export const Route = createFileRoute("/terms")({ component: TermsPage });

function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 text-ink">
      <p className="eyebrow">IAN TECH Schemes</p>
      <h1 className="font-display text-4xl">Terms of Service</h1>
      <p className="mt-4">
        IAN TECH Schemes is a teaching-document tool for teachers. By using it, you agree to these
        terms.
      </p>
      <h2 className="mt-8 font-display text-2xl">Your documents</h2>
      <p className="mt-2">
        Review every generated document before classroom use. AI and site-generated drafts can
        contain errors, and you remain responsible for the final teaching content.
      </p>
      <p className="mt-2">
        Do not upload content you do not have the right to use, and do not enter unnecessary learner
        personal details.
      </p>
      <h2 className="mt-8 font-display text-2xl">Accounts and availability</h2>
      <p className="mt-2">
        Keep your Google account secure. The service may change or be unavailable during
        maintenance, and generated documents should be downloaded for your own records.
      </p>
      <h2 className="mt-8 font-display text-2xl">Contact</h2>
      <p className="mt-2">
        Questions about these terms: WhatsApp{" "}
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
        <Link to="/privacy" className="underline">
          Privacy Policy
        </Link>
      </p>
    </main>
  );
}
