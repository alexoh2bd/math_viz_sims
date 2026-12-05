import { learnerId } from "./log.ts";
import { setTex } from "./tex.ts";

type Draft = { id: string; topic: string; brief: string; date: string };
type History = { sessions: { id: string; date: string }[]; drafts: Draft[] };

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

if (new URLSearchParams(location.search).get("lesson") === "cubic-swirl") {
  element("lesson-app").hidden = false;
  void import("./main.ts");
} else {
  element("home").hidden = false;
  openHome();
}

function openHome() {
  const form = element<HTMLFormElement>("home-compose");
  const input = element<HTMLInputElement>("topic-input");
  const submit = element<HTMLButtonElement>("topic-submit");
  const thread = element("home-thread");
  const status = element("home-status");
  const historyList = element("lesson-history");
  const headers = { "x-learner-id": learnerId() };
  const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
  let history: History = { sessions: [], drafts: [] };
  let saving = false;

  function addTopic(topic: string) {
    const message = document.createElement("div");
    message.className = "msg learner";
    message.textContent = topic;
    thread.append(message);
    message.scrollIntoView({ block: "nearest" });
    return message;
  }

  function showBrief(draft: Draft) {
    const message = document.createElement("article");
    message.className = "lesson-brief";
    message.setAttribute("aria-label", "Lesson brief");
    for (const line of draft.brief.split("\n")) {
      if (!line.trim()) continue;
      const heading = /^#{1,6}\s+(.+)$/.exec(line);
      const part = document.createElement(heading ? "h2" : "p");
      setTex(part, heading?.[1] ?? line);
      message.append(part);
    }
    thread.append(message);
  }

  function card(title: string, detail: string, date: string | undefined, href?: string) {
    const item = href ? document.createElement("a") : document.createElement("button");
    if (item instanceof HTMLAnchorElement) item.href = href ?? "./";
    else item.type = "button";
    item.className = "lesson-card";
    const name = document.createElement("strong");
    name.textContent = title;
    const description = document.createElement("span");
    description.textContent = date ? `${detail} · ${formatDate.format(new Date(date))}` : detail;
    item.append(name, description);
    return item;
  }

  function renderHistory() {
    const swirl = history.sessions.find((session) => session.id === "cubic-swirl");
    const cards = [{
      date: swirl?.date ?? "",
      item: card(
        "Green’s theorem",
        swirl ? "Last opened" : "Explore circulation with the cubic swirl",
        swirl?.date,
        "?lesson=cubic-swirl",
      ),
    }];
    for (const draft of history.drafts) {
      const item = card(draft.topic, "Saved draft", draft.date);
      item.addEventListener("click", () => {
        if (saving) return;
        thread.replaceChildren();
        status.textContent = "";
        addTopic(draft.topic);
        showBrief(draft);
        input.focus();
      });
      cards.push({ date: draft.date, item });
    }
    cards.sort((a, b) => b.date.localeCompare(a.date));
    historyList.replaceChildren(...cards.map(({ item }) => item));
  }

  async function refreshHistory() {
    try {
      const response = await fetch("/api/lessons", { headers });
      if (!response.ok) throw new Error();
      const stored = await response.json() as History;
      const added = history.drafts.filter((draft) => !stored.drafts.some((item) => item.id === draft.id));
      history = { sessions: stored.sessions, drafts: [...added, ...stored.drafts] };
      renderHistory();
    } catch {
      if (!history.sessions.length && !history.drafts.length) {
        renderHistory();
        historyList.append("Lesson history is unavailable right now.");
      }
    }
  }
  renderHistory();
  void refreshHistory();
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) void refreshHistory();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const topic = input.value.trim();
    if (!topic || saving) return;
    saving = true;
    submit.disabled = true;
    input.readOnly = true;
    const message = addTopic(topic);
    status.textContent = "Drafting your lesson…";
    try {
      const response = await fetch("/api/lessons", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ topic }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(error?.error || "The lesson draft could not be created.");
      }
      const draft = await response.json() as Draft;
      history.drafts = [draft, ...history.drafts.filter((previous) => previous.id !== draft.id)];
      renderHistory();
      showBrief(draft);
      input.value = "";
      status.textContent = "Lesson draft saved.";
    } catch (error) {
      message.remove();
      status.textContent = error instanceof Error ? error.message : "The lesson draft could not be created.";
    } finally {
      saving = false;
      input.readOnly = false;
      submit.disabled = false;
      input.focus();
    }
  });
}
