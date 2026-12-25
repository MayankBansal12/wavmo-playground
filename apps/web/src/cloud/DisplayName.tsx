import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { Face, faces } from "./Avatar";

export function DisplayName({
  current = "",
  cancel,
  saved,
}: {
  current?: string;
  cancel: () => void;
  saved: () => void;
}) {
  const { user } = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const update = useMutation(api.users.setName);
  const [name, rename] = useState(current);
  const [choice, pick] = useState<number>();
  const avatar = useQuery(api.users.myAvatar);
  const selected = choice ?? (avatar === undefined ? undefined : avatar % faces.length);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector("input")?.select();
    return () => el.close();
  }, []);
  return (
    <dialog className="cloud-share profile" ref={dialog} aria-labelledby="name-heading" onCancel={cancel}>
      <header>
        <h2 id="name-heading">{current ? "Your profile" : "Set up your profile"}</h2>
        <button aria-label="Close" onClick={cancel}>
          <X size={18} />
        </button>
      </header>
      <section>
        <section role="group" aria-label="Choose your avatar" className="profile-faces">
          {faces.map((face, i) => (
            <button
              key={face}
              type="button"
              aria-label={face + " avatar"}
              aria-pressed={selected === i}
              onClick={() => pick(i)}
            >
              <Face name={face} avatar={i} size={36} />
            </button>
          ))}
        </section>
        <p>{user?.email}</p>
      </section>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || busy) return;
          setBusy(true);
          try {
            await update({ name, avatar: choice });
            saved();
          } catch {
            fail("Couldn’t save your profile. Try again.");
            setBusy(false);
          }
        }}
      >
        <label>
          Name
          <input
            required
            autoFocus
            maxLength={48}
            value={name}
            onChange={(e) => rename(e.target.value)}
            placeholder="Your name"
            autoComplete="nickname"
          />
        </label>
        {!current && <p>Other writers see your name and avatar.</p>}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button className="cloud-primary" disabled={busy || !name.trim()}>
            {current ? "Save changes" : "Continue"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
