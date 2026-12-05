import "./chatgpt.css";
import logoUrl from "./chatgpt-logo.svg";

// The tutor's model, picked in the chat header: DeepSeek (OpenRouter) or the
// signed-in ChatGPT plan. Picking ChatGPT before signing in goes through
// Sign in with ChatGPT and comes back with it picked. The last pick sticks.

export type Provider = "openrouter" | "chatgpt";
const PICK = "tutor-model";

/** Puts the switch in `slot`; returns a function that says which model the next turn should use. */
export function mountModelSwitch(slot: HTMLElement): () => Provider {
  let pick: Provider = localStorage.getItem(PICK) === "chatgpt" ? "chatgpt" : "openrouter";
  let ready = false; // signed in, with plan use allowed

  const root = document.createElement("div");
  root.className = "model";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "Tutor model");
  const option = (provider: Provider, label: string) => {
    const b = document.createElement("button");
    b.type = "button";
    if (provider === "chatgpt") {
      const logo = document.createElement("img");
      logo.src = logoUrl;
      logo.alt = "";
      b.append(logo);
    }
    b.append(label);
    b.addEventListener("click", () => choose(provider));
    root.append(b);
    return b;
  };
  const buttons: Record<Provider, HTMLButtonElement> = { openrouter: option("openrouter", "DeepSeek"), chatgpt: option("chatgpt", "ChatGPT") };
  slot.prepend(root);

  function set(p: Provider) {
    pick = p;
    localStorage.setItem(PICK, p);
    for (const [k, b] of Object.entries(buttons)) b.setAttribute("aria-pressed", String(k === p));
  }

  async function choose(p: Provider) {
    if (p === "chatgpt" && !ready) {
      // Remember the pick so it holds when the sign-in comes back here.
      localStorage.setItem(PICK, "chatgpt");
      const status = await chatgptStatus();
      location.href = status.signedIn ? "/api/chatgpt/login?consent=1" : "/api/chatgpt/login";
      return;
    }
    set(p);
  }

  set(pick);
  void chatgptStatus().then((s) => {
    ready = s.signedIn && s.planUsage;
    // Back from a sign-in that didn't go through: DeepSeek again.
    if (pick === "chatgpt" && !ready) set("openrouter");
  });
  return () => pick;
}

async function chatgptStatus(): Promise<{ signedIn: boolean; planUsage: boolean }> {
  return fetch("/api/chatgpt/status")
    .then((r) => r.json() as Promise<{ signedIn: boolean; planUsage: boolean }>)
    .catch(() => ({ signedIn: false, planUsage: false }));
}
