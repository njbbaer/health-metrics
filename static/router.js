// Single-page routing on the Navigation API: link taps, back, and forward switch screens in place.

// Each screen and the paths that show it. The server answers every path with the app page.
const ROUTES = [
  ["feed", /^\/$/],
  ["add", /^\/new$/],
  ["entry", /^\/entries\/(new|\d+)$/],
  ["cardio", /^\/cardio\/(new|\d+)$/],
  ["weighIn", /^\/weigh-ins\/(new|\d+)$/],
  ["chat", /^\/chat$/],
];

export function matchRoute(href) {
  const url = new URL(href, location.origin);
  if (url.origin !== location.origin) return null;
  for (const [name, pattern] of ROUTES) {
    const match = url.pathname.match(pattern);
    if (match)
      return {
        name,
        id: Number(match[1]) || null,
        query: Object.fromEntries(url.searchParams),
        url: url.pathname + url.search,
      };
  }
  return null;
}

// Goes back to the feed already in this tab's history, so saved forms sit ahead of it
// instead of piling up behind it.
export function returnToFeed() {
  const feed = navigation
    .entries()
    .findLast((e) => e.index < navigation.currentEntry.index && matchRoute(e.url)?.name === "feed");
  if (feed) navigation.traverseTo(feed.key);
  else navigation.navigate("/", { history: "replace" });
}

// A form with unsaved edits can stop it, which rejects its promises.
export function goBack() {
  const { committed, finished } = navigation.canGoBack
    ? navigation.back()
    : navigation.navigate("/", { history: "replace" });
  committed.catch(() => {});
  finished.catch(() => {});
}

// Each screen scrolls in its own <main>, so its position is saved per history entry and
// restored on back, forward, or reload.
function visibleMain() {
  return [...document.querySelectorAll("main")].find((main) => main.offsetParent);
}

export function saveScroll() {
  const main = visibleMain();
  if (main) sessionStorage.setItem(`scroll:${navigation.currentEntry.key}`, main.scrollTop);
}

export function restoreScroll() {
  const top = sessionStorage.getItem(`scroll:${navigation.currentEntry.key}`);
  const main = visibleMain();
  if (top !== null && main) main.scrollTop = Number(top);
}

window.addEventListener("pagehide", saveScroll);

document.addEventListener("alpine:initialized", () => {
  if (["traverse", "reload"].includes(navigation.activation.navigationType))
    requestAnimationFrame(restoreScroll);
});

// The form on screen. Its unsaved edits are kept with its history entry when you leave it,
// and the form restores them when you come back with back, forward, or a reload.
let activeForm = null;

export function registerForm(form) {
  activeForm = form;
}

export function keptForm() {
  return navigation.currentEntry.getState()?.form ?? null;
}

const FORM_ROUTES = ["entry", "cardio", "weighIn"];

export function keepForm(routeName) {
  if (activeForm && FORM_ROUTES.includes(routeName))
    navigation.updateCurrentEntry({ state: { form: activeForm.formState() } });
}

// Whether the form on screen has unsaved edits and stays on this try at leaving it.
export function holdForm(routeName) {
  return activeForm !== null && FORM_ROUTES.includes(routeName) && activeForm.hold();
}

export const FEED = matchRoute("/");
