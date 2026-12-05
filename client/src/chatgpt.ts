import "./chatgpt.css";
import logoUrl from "./chatgpt-logo.svg";

// Sign in with ChatGPT, following https://developers.openai.com/siwc/ui-ux-guidelines:
// the approved "Continue with ChatGPT" button, "Using ChatGPT plan" with a
// "Manage usage" link while signed in, and a one-time confirmation after first sign-in.

const USAGE_URL = "https://chatgpt.com/settings/usage";
const WELCOMED = "cgpt-welcomed";

interface Status {
  /** The tutor's model; sign-in only matters when it is "chatgpt". */
  provider?: "chatgpt" | "openrouter";
  signedIn: boolean;
  email?: string;
  planUsage: boolean;
}

export function mountChatGpt(parent: HTMLElement): void {
  const root = document.createElement("div");
  root.className = "cgpt";
  parent.append(root);

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
    const node = document.createElement(tag);
    node.className = cls;
    node.textContent = text;
    return node;
  };
  const link = (cls: string, text: string, href: string, external = false) => {
    const a = el("a", cls, text);
    a.href = href;
    if (external) a.target = "_blank";
    return a;
  };

  async function render(note?: string) {
    const status = (await fetch("/api/chatgpt/status")
      .then((r) => r.json())
      .catch(() => ({ signedIn: false, planUsage: false }))) as Status;
    root.replaceChildren();
    if (status.provider !== "chatgpt") return;

    if (!status.signedIn) {
      const button = link("cgpt-continue", "", "/api/chatgpt/login");
      const logo = document.createElement("img");
      logo.src = logoUrl;
      logo.alt = "";
      button.append(logo, document.createTextNode("Continue with ChatGPT"));
      root.append(button);
      if (note) root.append(el("p", "cgpt-note", note));
      return;
    }

    const signOut = el("button", "cgpt-link", "Sign out");
    signOut.type = "button";
    signOut.onclick = async () => {
      const { revoked } = (await fetch("/api/chatgpt/logout", { method: "POST" }).then((r) => r.json())) as { revoked: boolean };
      void render(revoked ? undefined : "Signed out here, but OpenAI didn't confirm it. You can disconnect the app in ChatGPT settings.");
    };

    const row = el("div", "cgpt-row");
    if (status.planUsage) {
      row.append(el("span", "cgpt-state", "Using ChatGPT plan"), link("cgpt-link", "Manage usage", USAGE_URL, true), signOut);
    } else {
      row.append(el("span", "cgpt-state off", "ChatGPT plan use isn't enabled"), link("cgpt-link", "Enable", "/api/chatgpt/login?consent=1"), signOut);
    }
    row.title = status.email ?? "";
    root.append(row);

    if (status.planUsage && !localStorage.getItem(WELCOMED)) {
      const welcome = el("div", "cgpt-welcome");
      const ok = el("button", "cgpt-link", "Got it");
      ok.type = "button";
      ok.onclick = () => {
        localStorage.setItem(WELCOMED, "1");
        welcome.remove();
      };
      welcome.append(
        el("b", "", "You're using your ChatGPT plan"),
        el("span", "", "Eligible usage in this app uses your ChatGPT plan. Manage usage in your ChatGPT settings."),
        ok,
      );
      root.append(welcome);
    }
  }

  void render();
}
