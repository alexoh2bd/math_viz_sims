import "./chatgpt.css";

interface Status {
  signedIn: boolean;
  email?: string;
  plan?: string;
}

/** A small "Sign in with ChatGPT" control; shows the account once signed in. */
export function mountChatGpt(parent: HTMLElement): void {
  const root = document.createElement("div");
  root.className = "cgpt";
  parent.append(root);

  async function render() {
    const status = (await fetch("/api/chatgpt/status")
      .then((r) => r.json())
      .catch(() => ({ signedIn: false }))) as Status;
    root.replaceChildren();
    if (!status.signedIn) {
      const link = document.createElement("a");
      link.className = "cgpt-btn";
      link.href = "/api/chatgpt/login";
      link.textContent = "Sign in with ChatGPT";
      root.append(link);
      return;
    }
    const who = document.createElement("span");
    who.className = "cgpt-who";
    who.textContent = [status.email ?? "ChatGPT", status.plan].filter(Boolean).join(" · ");
    const out = document.createElement("button");
    out.type = "button";
    out.className = "cgpt-out";
    out.textContent = "Sign out";
    out.onclick = async () => {
      await fetch("/api/chatgpt/logout", { method: "POST" });
      void render();
    };
    root.append(who, out);
  }

  void render();
}
