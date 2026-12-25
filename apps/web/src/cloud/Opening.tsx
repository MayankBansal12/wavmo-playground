import { Ink } from "@/components/Ink";

// Keep a single status, animation and retry timer across auth, code and data loading.
// Each pending branch renders this marker next to the persistent Opening screen.
export function Pending() {
  return <span hidden className="cloud-pending" />;
}

export function Opening({ documentId }: { documentId?: string }) {
  return (
    <main className="cloud-center cloud-opening">
      <div role="status">
        <Ink size={44} />
        <span>
          {documentId ? "Opening your document" : "Opening your library"}
          <span className="opening-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </span>
      </div>
      {/* A native link to the current URL works even before React starts. */}
      <div className="cloud-slow-start">
        <p>This is taking longer than usual.</p>
        <a className="cloud-button" href="">
          Try again
        </a>
      </div>
    </main>
  );
}
